import { App, Editor, ItemView, MarkdownView, Menu, Modal, Notice, Plugin, PluginSettingTab, Setting, WorkspaceLeaf, setIcon } from "obsidian";
import { Extension, RangeSetBuilder } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { Analysis, CheckKey, CheckOptions, DEFAULT_CHECKS, Issue, IssueType, LABELS, MAX_REWRITE_CHARS, analyze, changeCount, gradeLabel, paragraphAt, wordDiff } from "./core";
import { Auth, ProError, RewriteMode, TRIAL_RUNS, activateLicense, buyUrl, deactivateLicense, newTrialId, rewriteText, utcDay } from "./pro";

const VIEW_TYPE = "tighten-panel";
const MAX_DOC = 300_000;
const TYPES: IssueType[] = ["veryLong", "long", "passive", "adverb", "filler", "complex", "repeat"];
const MODES: { mode: RewriteMode; name: string; icon: string }[] = [
	{ mode: "grammar", name: "Fix grammar and spelling", icon: "spell-check" },
	{ mode: "clarity", name: "Make it clearer", icon: "sparkles" },
	{ mode: "shorter", name: "Make it shorter", icon: "scissors" },
	{ mode: "formal", name: "Make it more formal", icon: "briefcase" },
	{ mode: "friendly", name: "Make it friendlier", icon: "smile" },
];

interface TightenSettings {
	marks: boolean;
	statusBar: boolean;
	long: number;
	veryLong: number;
	checks: Record<CheckKey, boolean>;
	ignore: string;
	licenseKey: string;
	instanceId: string;
	licenseEmail: string;
	licensePlan: string;
	trialId: string;
	trialDay: string;
	trialLeft: number;
}

const DEFAULT_SETTINGS: TightenSettings = {
	marks: true,
	statusBar: true,
	long: DEFAULT_CHECKS.long,
	veryLong: DEFAULT_CHECKS.veryLong,
	checks: { ...DEFAULT_CHECKS.checks },
	ignore: "",
	licenseKey: "",
	instanceId: "",
	licenseEmail: "",
	licensePlan: "",
	trialId: "",
	trialDay: "",
	trialLeft: TRIAL_RUNS,
};

const MARKS: Record<IssueType, Decoration> = Object.fromEntries(TYPES.map((t) => [t, Decoration.mark({ class: `tighten-mark tighten-${t}` })])) as Record<IssueType, Decoration>;

export default class TightenPlugin extends Plugin {
	settings: TightenSettings = { ...DEFAULT_SETTINGS, checks: { ...DEFAULT_SETTINGS.checks } };
	extensions: Extension[] = [];
	statusEl!: HTMLElement;
	lastView: MarkdownView | null = null;
	analysis: Analysis | null = null;
	private timer = 0;

	async onload() {
		await this.loadSettings();
		if (!this.settings.trialId) {
			this.settings.trialId = newTrialId();
			await this.saveData(this.settings);
		}
		this.registerView(VIEW_TYPE, (leaf) => new TightenView(leaf, this));
		this.registerEditorExtension(this.extensions);
		this.refreshExtensions();

		this.statusEl = this.addStatusBarItem();
		this.statusEl.addClass("tighten-status", "mod-clickable");
		this.registerDomEvent(this.statusEl, "click", () => void this.openPanel());

		this.addRibbonIcon("pencil-line", "Open Tighten", () => void this.openPanel());
		this.addCommand({ id: "open-panel", name: "Open writing panel", callback: () => void this.openPanel() });
		this.addCommand({
			id: "toggle-marks",
			name: "Toggle style marks in the editor",
			callback: () => {
				this.settings.marks = !this.settings.marks;
				void this.saveSettings();
				new Notice(this.settings.marks ? "Tighten marks on" : "Tighten marks off");
			},
		});
		this.addCommand({ id: "next-issue", name: "Go to next issue", editorCallback: (editor) => this.jumpNext(editor) });
		for (const m of MODES) {
			this.addCommand({ id: `rewrite-${m.mode}`, name: `${m.name} (Pro)`, editorCallback: (editor) => void this.rewrite(m.mode, editor) });
		}

		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu: Menu, editor: Editor) => {
				const fix = this.issueAtCursor(editor);
				if (fix && fix.replacement !== undefined) {
					const label = fix.replacement ? `Replace with "${fix.replacement}"` : `Remove repeated word`;
					menu.addItem((i) => i.setTitle(label).setIcon("check").setSection("tighten").onClick(() => this.applyFix(editor, fix)));
				}
				if (editor.getSelection().trim()) {
					for (const m of MODES.slice(0, 3)) menu.addItem((i) => i.setTitle(`${m.name}${this.isPro ? "" : " (Pro)"}`).setIcon(m.icon).setSection("tighten").onClick(() => void this.rewrite(m.mode, editor)));
				}
			}),
		);
		this.registerEvent(
			this.app.workspace.on("active-leaf-change", (leaf) => {
				if (leaf?.view instanceof MarkdownView) {
					this.lastView = leaf.view;
					this.schedule(0);
				}
			}),
		);
		this.registerEvent(this.app.workspace.on("editor-change", () => this.schedule(400)));
		this.addSettingTab(new TightenSettingTab(this.app, this));
		this.app.workspace.onLayoutReady(() => {
			this.lastView = this.app.workspace.getActiveViewOfType(MarkdownView);
			this.schedule(0);
		});
	}

	onunload() {
		window.clearTimeout(this.timer);
	}

	get isPro() {
		return !!(this.settings.licenseKey && this.settings.instanceId);
	}

	/** Free trial runs left today (UTC), as last reported by the server. */
	get trialLeft(): number {
		return this.settings.trialDay === utcDay() ? this.settings.trialLeft : TRIAL_RUNS;
	}

	trialText(): string {
		const n = this.trialLeft;
		return n > 0 ? `Free trial: ${n} AI rewrite${n === 1 ? "" : "s"} left today` : "Free trial used up for today";
	}

	auth(): Auth {
		const s = this.settings;
		return this.isPro ? { key: s.licenseKey, instanceId: s.instanceId } : { trialId: s.trialId };
	}

	async setTrialLeft(n: number) {
		this.settings.trialDay = utcDay();
		this.settings.trialLeft = Math.max(0, n);
		await this.saveData(this.settings);
		this.app.workspace.getLeavesOfType(VIEW_TYPE).forEach((l) => (l.view as TightenView).render());
	}

	checkOptions(): CheckOptions {
		const s = this.settings;
		return { long: s.long, veryLong: s.veryLong, checks: s.checks, ignore: s.ignore.split(/[,\n]/) };
	}

	refreshExtensions() {
		this.extensions.length = 0;
		if (this.settings.marks) this.extensions.push(marksPlugin(this));
		this.app.workspace.updateOptions();
	}

	editor(): Editor | null {
		const v = this.app.workspace.getActiveViewOfType(MarkdownView) ?? this.lastView;
		return v?.editor ?? null;
	}

	schedule(ms: number) {
		window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => this.update(), ms);
	}

	update() {
		const ed = this.editor();
		const text = ed?.getValue() ?? "";
		this.analysis = ed && text.length <= MAX_DOC ? analyze(text, this.checkOptions()) : null;
		this.renderStatus();
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) if (leaf.view instanceof TightenView) leaf.view.render();
	}

	renderStatus() {
		const a = this.analysis;
		this.statusEl.toggleClass("tighten-hidden", !this.settings.statusBar || !a || !a.stats.words);
		if (!a) return;
		const hard = a.counts.long + a.counts.veryLong;
		this.statusEl.setText(`Grade ${Math.round(a.stats.grade)}${hard ? ` · ${hard} long` : ""}`);
		this.statusEl.setAttr("aria-label", `${gradeLabel(a.stats.grade)} readability. Click to open Tighten.`);
	}

	async openPanel() {
		let leaf: WorkspaceLeaf | null = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0] ?? null;
		if (!leaf) {
			leaf = this.app.workspace.getRightLeaf(false);
			if (!leaf) return;
			await leaf.setViewState({ type: VIEW_TYPE, active: true });
		}
		await this.app.workspace.revealLeaf(leaf);
		this.update();
	}

	// ---------- issues ----------
	issueAtCursor(editor: Editor): Issue | null {
		const text = editor.getValue();
		if (text.length > MAX_DOC) return null;
		const off = editor.posToOffset(editor.getCursor());
		return analyze(text, this.checkOptions()).issues.find((i) => i.replacement !== undefined && i.from <= off && off <= i.to) ?? null;
	}

	applyFix(editor: Editor, i: Issue) {
		if (i.replacement === undefined) return;
		editor.replaceRange(i.replacement, editor.offsetToPos(i.from), editor.offsetToPos(i.to));
	}

	select(i: Issue) {
		const ed = this.editor();
		if (!ed) return;
		const from = ed.offsetToPos(i.from);
		const to = ed.offsetToPos(i.to);
		ed.setSelection(from, to);
		ed.scrollIntoView({ from, to }, true);
		ed.focus();
	}

	jumpNext(editor: Editor, type?: IssueType) {
		const a = analyze(editor.getValue(), this.checkOptions());
		const off = editor.posToOffset(editor.getCursor("to"));
		const list = a.issues.filter((i) => !type || i.type === type);
		const next = list.find((i) => i.from >= off) ?? list[0];
		if (next) this.select(next);
		else new Notice("Tighten: nothing to flag here.");
	}

	// ---------- Pro ----------
	async rewrite(mode: RewriteMode, editor?: Editor | null) {
		const ed = editor ?? this.editor();
		if (!ed) {
			new Notice("Open a note first.");
			return;
		}
		if (!this.isPro && this.trialLeft <= 0) {
			this.upgrade(`You have used today's free trial (${TRIAL_RUNS} AI rewrites). It comes back tomorrow (midnight UTC). E:LAB Pro gives you up to 150 AI requests a day. The style checks and readability score stay free.`, "limit");
			return;
		}
		const text = ed.getValue();
		let from = ed.posToOffset(ed.getCursor("from"));
		let to = ed.posToOffset(ed.getCursor("to"));
		if (from === to) ({ from, to } = paragraphAt(text, from));
		const original = text.slice(from, to);
		if (!original.trim()) {
			new Notice("Tighten: select some text or put the cursor in a paragraph.");
			return;
		}
		if (original.length > MAX_REWRITE_CHARS) {
			new InfoModal(this.app, "That is a lot of text", `AI rewrites work on up to ${MAX_REWRITE_CHARS.toLocaleString()} characters at a time. Select a shorter part (you selected ${original.length.toLocaleString()}).`).open();
			return;
		}
		const busy = new Notice("Tighten: rewriting…", 0);
		try {
			const r = await rewriteText(this.auth(), original, mode);
			busy.hide();
			if (r.trial) await this.setTrialLeft(r.trial.remaining);
			const left = r.trial ? `Free trial: ${r.trial.remaining} AI rewrite${r.trial.remaining === 1 ? "" : "s"} left today.` : r.remaining !== undefined ? `${r.remaining} AI requests left today.` : undefined;
			new RewriteModal(this.app, MODES.find((m) => m.mode === mode)!.name, original, r.text, left, !!r.trial, this, (out) => {
				if (ed.getValue().slice(from, to) !== original) {
					new Notice("The note changed while the AI was working. Nothing was replaced.");
					return;
				}
				ed.replaceRange(out, ed.offsetToPos(from), ed.offsetToPos(to));
			}).open();
		} catch (e) {
			busy.hide();
			this.handleProError(e);
		}
	}

	upgrade(reason: string, from = "button") {
		new UpgradeModal(this.app, this, reason, from).open();
	}

	handleProError(e: unknown) {
		if (e instanceof ProError && e.status === 429 && (e.limit === "trial" || e.limit === "trial_busy")) {
			if (e.limit === "trial") void this.setTrialLeft(e.trial?.remaining ?? 0);
			this.upgrade(e.message + " The style checks and readability score stay free.", "limit");
		} else if (e instanceof ProError && e.status === 429) new InfoModal(this.app, "Daily limit reached", e.message + " The free style checks keep working.").open();
		else if (e instanceof ProError && e.status === 401) new InfoModal(this.app, "E:LAB Pro needs attention", e.message, () => this.openSettings()).open();
		else new Notice(`Tighten: ${(e as Error).message}`);
	}

	openSettings() {
		const s = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
		s?.open();
		s?.openTabById(this.manifest.id);
	}

	async loadSettings() {
		const d = ((await this.loadData()) ?? {}) as Partial<TightenSettings>;
		this.settings = { ...DEFAULT_SETTINGS, ...d, checks: { ...DEFAULT_SETTINGS.checks, ...(d.checks ?? {}) } };
	}

	async saveSettings() {
		await this.saveData(this.settings);
		this.refreshExtensions();
		this.update();
	}
}

function marksPlugin(plugin: TightenPlugin): Extension {
	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			constructor(view: EditorView) {
				this.decorations = this.build(view);
			}
			update(u: ViewUpdate) {
				if (u.docChanged) this.decorations = this.build(u.view);
			}
			build(view: EditorView): DecorationSet {
				const text = view.state.doc.toString();
				if (text.length > MAX_DOC) return Decoration.none;
				const b = new RangeSetBuilder<Decoration>();
				for (const i of analyze(text, plugin.checkOptions()).issues) if (i.to > i.from) b.add(i.from, i.to, MARKS[i.type]);
				return b.finish();
			}
		},
		{ decorations: (v) => v.decorations },
	);
}

class TightenView extends ItemView {
	constructor(leaf: WorkspaceLeaf, private plugin: TightenPlugin) {
		super(leaf);
	}
	getViewType() {
		return VIEW_TYPE;
	}
	getDisplayText() {
		return "Tighten";
	}
	getIcon() {
		return "pencil-line";
	}
	async onOpen() {
		this.render();
	}

	render() {
		const c = this.contentEl;
		c.empty();
		c.addClass("tighten-panel");
		const a = this.plugin.analysis;
		if (!a || !a.stats.words) {
			c.createDiv({ cls: "tighten-empty", text: a ? "Start writing and Tighten will grade it." : "Open a note to see its readability." });
			if (!a) return;
		} else {
			const top = c.createDiv({ cls: "tighten-score" });
			const g = top.createDiv({ cls: "tighten-grade" });
			g.createDiv({ cls: "tighten-grade-num", text: String(Math.round(a.stats.grade)) });
			g.createDiv({ cls: "tighten-grade-cap", text: "Grade" });
			const side = top.createDiv({ cls: "tighten-score-side" });
			side.createDiv({ cls: `tighten-verdict tighten-v-${gradeLabel(a.stats.grade).replace(/\s/g, "").toLowerCase()}`, text: gradeLabel(a.stats.grade) });
			side.createDiv({ cls: "tighten-muted", text: `Reading ease ${a.stats.ease}` });
			side.createDiv({ cls: "tighten-muted", text: `${a.stats.words.toLocaleString()} words · ${a.stats.sentences} sentences · ${a.stats.readingMinutes} min read` });

			const list = c.createDiv({ cls: "tighten-counts" });
			for (const t of TYPES) {
				if (t === "veryLong" || t === "long") {
					if (!this.plugin.settings.checks.long) continue;
				} else if (!this.plugin.settings.checks[t]) continue;
				const row = list.createDiv({ cls: "tighten-count-row" });
				row.createSpan({ cls: `tighten-dot tighten-${t}` });
				row.createSpan({ cls: "tighten-count-label", text: LABELS[t] });
				row.createSpan({ cls: "tighten-count-num", text: String(a.counts[t]) });
				if (a.counts[t]) {
					row.addClass("mod-clickable");
					row.setAttr("aria-label", `Go to next: ${LABELS[t].toLowerCase()}`);
					row.addEventListener("click", () => {
						const ed = this.plugin.editor();
						if (ed) this.plugin.jumpNext(ed, t);
					});
				}
			}
		}

		const pro = c.createDiv({ cls: "tighten-section" });
		const h = pro.createDiv({ cls: "tighten-section-title", text: "Rewrite with AI" });
		if (!this.plugin.isPro) h.createSpan({ cls: "tighten-pro-badge", text: "PRO" });
		pro.createDiv({ cls: "tighten-muted", text: "Works on the selected text, or on the line under the cursor. You review every change before it goes in." });
		if (!this.plugin.isPro) {
			const t = pro.createDiv({ cls: "tighten-trial", text: this.plugin.trialText() + " · " });
			t.createEl("a", { text: "Get 150 a day with Pro", href: buyUrl("panel") });
		}
		for (const m of MODES) {
			const b = pro.createEl("button", { cls: "tighten-ai-btn" });
			setIcon(b.createSpan({ cls: "tighten-ai-icon" }), m.icon);
			b.createSpan({ text: m.name });
			b.addEventListener("click", () => void this.plugin.rewrite(m.mode));
		}

		if (!a || !a.issues.length) return;
		const sec = c.createDiv({ cls: "tighten-section" });
		sec.createDiv({ cls: "tighten-section-title", text: "In this note" });
		const text = this.plugin.editor()?.getValue() ?? "";
		for (const i of a.issues.slice(0, 150)) {
			const row = sec.createDiv({ cls: "tighten-issue mod-clickable" });
			const head = row.createDiv({ cls: "tighten-issue-head" });
			head.createSpan({ cls: `tighten-dot tighten-${i.type}` });
			head.createSpan({ cls: "tighten-issue-label", text: LABELS[i.type] });
			const snippet = text.slice(i.from, i.to).replace(/\s+/g, " ");
			row.createDiv({ cls: "tighten-issue-text", text: snippet.length > 90 ? snippet.slice(0, 87) + "…" : snippet });
			row.createDiv({ cls: "tighten-muted", text: i.message });
			row.addEventListener("click", () => this.plugin.select(i));
			if (i.replacement !== undefined) {
				const fix = head.createEl("button", { cls: "tighten-fix", text: i.replacement ? `Use "${i.replacement}"` : "Remove" });
				fix.addEventListener("click", (ev) => {
					ev.stopPropagation();
					const ed = this.plugin.editor();
					if (ed) this.plugin.applyFix(ed, i);
				});
			}
		}
		if (a.issues.length > 150) sec.createDiv({ cls: "tighten-muted", text: `Showing the first 150 of ${a.issues.length}.` });
	}
}

class RewriteModal extends Modal {
	constructor(
		app: App,
		private heading: string,
		private original: string,
		private result: string,
		private remaining: string | undefined,
		private trial: boolean,
		private plugin: TightenPlugin,
		private onAccept: (t: string) => void,
	) {
		super(app);
	}
	onOpen() {
		this.titleEl.setText(this.heading);
		this.modalEl.addClass("tighten-rewrite-modal");
		const c = this.contentEl;
		const ops = wordDiff(this.original, this.result);
		const n = changeCount(ops);
		c.createDiv({ cls: "tighten-muted", text: n ? `${n} change${n === 1 ? "" : "s"}. Red is removed, green is added.` : "No changes needed. This text already reads well." });
		const box = c.createDiv({ cls: "tighten-diff" });
		for (const o of ops) {
			if (o.type === "eq") box.createSpan({ text: o.text });
			else box.createEl(o.type, { cls: `tighten-${o.type}`, text: o.text });
		}
		if (this.remaining !== undefined) {
			const r = c.createDiv({ cls: "tighten-muted", text: this.remaining + " " });
			if (this.trial) r.createEl("a", { text: "Get 150 a day with Pro", href: buyUrl("rewrite") });
		}
		const s = new Setting(c);
		s.addButton((b) =>
			b.setButtonText("Copy result").onClick(() => {
				void navigator.clipboard.writeText(this.result).then(() => new Notice("Copied."));
			}),
		);
		s.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
		if (n)
			s.addButton((b) =>
				b
					.setButtonText("Replace")
					.setCta()
					.onClick(() => {
						this.onAccept(this.result);
						this.close();
					}),
			);
	}
	onClose() {
		this.contentEl.empty();
	}
}

class UpgradeModal extends Modal {
	constructor(app: App, private plugin: TightenPlugin, private reason: string, private from = "button") {
		super(app);
	}
	onOpen() {
		const c = this.contentEl;
		this.titleEl.setText(this.from === "limit" ? "Free trial used up for today" : "This is an E:LAB Pro feature");
		c.addClass("tighten-upgrade");
		c.createEl("p", { text: this.reason });
		const ul = c.createEl("ul");
		[
			"Fix grammar and spelling in any language, no API key needed",
			"Rewrite for clarity, cut length, or change the tone",
			"See every change as a diff before it goes into your note",
			"The same key also unlocks Pro in Vault Tidy, Tapescript, Paste Kit and Mindline",
		].forEach((t) => ul.createEl("li", { text: t }));
		c.createEl("p", { cls: "tighten-muted", text: "$29/year ($2.42 a month) or $4/month. 30-day money-back guarantee, cancel anytime. Your key appears right after checkout." });
		new Setting(c)
			.addButton((b) =>
				b.setButtonText("I have a key").onClick(() => {
					this.close();
					this.plugin.openSettings();
				}),
			)
			.addButton((b) =>
				b
					.setButtonText("See plans")
					.setCta()
					.onClick(() => {
						window.open(buyUrl(this.from));
						this.close();
					}),
			);
	}
	onClose() {
		this.contentEl.empty();
	}
}

class InfoModal extends Modal {
	constructor(app: App, private heading: string, private body: string, private settings?: () => void) {
		super(app);
	}
	onOpen() {
		this.titleEl.setText(this.heading);
		this.contentEl.createEl("p", { text: this.body });
		const s = new Setting(this.contentEl);
		if (this.settings)
			s.addButton((b) =>
				b.setButtonText("Open settings").onClick(() => {
					this.close();
					this.settings?.();
				}),
			);
		s.addButton((b) => b.setButtonText("OK").setCta().onClick(() => this.close()));
	}
	onClose() {
		this.contentEl.empty();
	}
}

class TightenSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: TightenPlugin) {
		super(app, plugin);
	}

	private async deactivate() {
		const s = this.plugin.settings;
		await deactivateLicense(s.licenseKey, s.instanceId);
		s.licenseKey = s.instanceId = s.licenseEmail = s.licensePlan = "";
		await this.plugin.saveSettings();
		this.display();
	}

	private async activate(key: string, button: { setDisabled(d: boolean): unknown }) {
		const s = this.plugin.settings;
		if (!key) return;
		button.setDisabled(true);
		try {
			const r = await activateLicense(key, `Tighten on ${this.app.vault.getName()}`);
			s.licenseKey = key.toUpperCase();
			s.instanceId = r.instanceId;
			s.licenseEmail = r.email ?? "";
			s.licensePlan = r.plan ?? "";
			await this.plugin.saveSettings();
			new Notice("E:LAB Pro activated.");
			this.display();
		} catch (e) {
			new Notice((e as Error).message);
			button.setDisabled(false);
		}
	}

	display() {
		const { containerEl } = this;
		containerEl.empty();
		const s = this.plugin.settings;
		const save = () => void this.plugin.saveSettings();

		new Setting(containerEl)
			.setName("Show marks in the editor")
			.setDesc("Underline long sentences, passive voice and the other checks while you write.")
			.addToggle((t) =>
				t.setValue(s.marks).onChange((v) => {
					s.marks = v;
					save();
				}),
			);
		new Setting(containerEl)
			.setName("Show grade in the status bar")
			.addToggle((t) =>
				t.setValue(s.statusBar).onChange((v) => {
					s.statusBar = v;
					save();
				}),
			);

		new Setting(containerEl).setName("Checks").setHeading();
		const checks: [CheckKey, string, string][] = [
			["long", "Long sentences", "Flags sentences over the lengths below."],
			["passive", "Passive voice", 'For example "was written by".'],
			["adverb", "Adverbs", "Words ending in -ly that a stronger verb could replace."],
			["filler", "Filler and hedges", 'For example "very", "just", "I think".'],
			["complex", "Simpler words", 'Suggests "use" for "utilize" and about 80 more. One click to apply.'],
			["repeat", "Repeated words", 'For example "the the".'],
		];
		for (const [k, name, desc] of checks) {
			new Setting(containerEl)
				.setName(name)
				.setDesc(desc)
				.addToggle((t) =>
					t.setValue(s.checks[k]).onChange((v) => {
						s.checks[k] = v;
						save();
					}),
				);
		}
		new Setting(containerEl)
			.setName("Long sentence")
			.setDesc("Number of words.")
			.addDropdown((d) => {
				for (const n of [15, 20, 25, 30]) d.addOption(String(n), `${n} words`);
				d.setValue(String(s.long)).onChange((v) => {
					s.long = Number(v);
					if (s.veryLong <= s.long) s.veryLong = s.long + 10;
					save();
				});
			});
		new Setting(containerEl)
			.setName("Very long sentence")
			.setDesc("Number of words.")
			.addDropdown((d) => {
				for (const n of [25, 30, 35, 40, 50]) d.addOption(String(n), `${n} words`);
				d.setValue(String(s.veryLong)).onChange((v) => {
					s.veryLong = Math.max(Number(v), s.long + 1);
					save();
				});
			});
		new Setting(containerEl)
			.setName("Ignored words")
			.setDesc("Comma separated. These words and phrases are never flagged.")
			.addTextArea((t) =>
				t
					.setPlaceholder("very, just")
					.setValue(s.ignore)
					.onChange((v) => {
						s.ignore = v;
						save();
					}),
			);

		new Setting(containerEl).setName("E:LAB Pro").setHeading();
		const box = containerEl.createDiv({ cls: "tighten-pro-box" });
		if (this.plugin.isPro) {
			box.createEl("p", { text: `Pro is active${s.licenseEmail ? ` for ${s.licenseEmail}` : ""}. Thanks for supporting E:LAB.` });
			new Setting(containerEl)
				.setName("License key")
				.setDesc(s.licenseKey.replace(/^(VT-\w{5})-.*$/, "$1-•••••-•••••-•••••"))
				.addButton((b) => b.setButtonText("Deactivate on this device").onClick(() => void this.deactivate()));
		} else {
			box.createEl("p", {
				text: "The style checks and readability score are free forever and run on your device. Pro adds AI grammar fixes and rewrites, which run on our server (Cloudflare). One E:LAB Pro key also unlocks Pro in Vault Tidy, Tapescript, Paste Kit and Mindline.",
			});
			box.createEl("p", { cls: "tighten-trial", text: `${this.plugin.trialText()} (no key needed, resets at midnight UTC).` });
			box.createEl("p", { cls: "tighten-muted", text: "$29/year ($2.42 a month) or $4/month · 30-day money-back guarantee · Already have a Vault Tidy Pro key? It works here too." });
			let key = "";
			new Setting(containerEl)
				.setName("License key")
				.setDesc("Paste your E:LAB Pro (Vault Tidy Pro) key.")
				.addText((t) => t.setPlaceholder("VT-XXXXX-XXXXX-XXXXX-XXXXX").onChange((v) => (key = v.trim())))
				.addButton((b) =>
					b
						.setButtonText("Activate")
						.setCta()
						.onClick(() => void this.activate(key, b)),
				);
			new Setting(containerEl).setName("Get E:LAB Pro").addButton((b) => b.setButtonText("See plans").onClick(() => window.open(buyUrl("settings"))));
		}
	}
}
