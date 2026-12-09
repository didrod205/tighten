import { App, MarkdownView, TFile } from "obsidian";
import { EditorState, Compartment, RangeSetBuilder } from "@codemirror/state";
import { EditorView, Decoration, ViewPlugin } from "@codemirror/view";
import Plugin from "../src/main";

const q = new URLSearchParams(location.search);
const NOTE = `# Q4 launch update
The new onboarding flow was shipped on Monday and early numbers look very good.
Activation is up 18% compared to the old flow, which we had been utilizing since March, and support tickets about account setup dropped by almost half in the first week, although it is important to note that the sample is still small.
I think we should basically keep the current pricing until the end of the quarter.
The pricing page was redesigned by the web team in order to make the annual plan easier to find.
## Next steps
- Finalize the the referral program before the holiday freeze
- Jon will commence the customer interviews prior to January
- Ship the dark mode toggle that users repeatedly asked for`;

const lineDeco = ViewPlugin.fromClass(class {
	decorations: any;
	constructor(v: EditorView) { this.decorations = this.build(v); }
	update(u: any) { if (u.docChanged) this.decorations = this.build(u.view); }
	build(v: EditorView) {
		const b = new RangeSetBuilder<Decoration>();
		for (let i = 1; i <= v.state.doc.lines; i++) {
			const l = v.state.doc.line(i);
			const m = l.text.match(/^(#{1,6}) /);
			if (m) b.add(l.from, l.from, Decoration.line({ class: `HyperMD-header HyperMD-header-${m[1].length}` }));
		}
		return b.finish();
	}
}, { decorations: (v) => v.decorations });

(async () => {
	const app = new App(document.getElementById("right")!);
	(window as any).app = app;
	const note = app.vault.addText("Work/Q4 launch update.md", q.get("note") ?? NOTE);
	app.workspace.active = note;
	const mv = new MarkdownView(note);
	app.workspace.md = mv;
	const plugin = new (Plugin as any)(app, { dir: ".obsidian/plugins/tighten", id: "tighten" });
	(window as any).plugin = plugin;
	if (q.get("key")) { plugin.settings.licenseKey = q.get("key"); plugin.settings.instanceId = q.get("inst") ?? "test"; plugin.settings.licenseEmail = "maya@example.com"; }
	const comp = new Compartment();
	let view: EditorView;
	(window as any).__updateOptions = () => view && view.dispatch({ effects: comp.reconfigure([...(window as any).__ext]) });
	await plugin.onload();
	if (q.get("key")) { plugin.settings.licenseKey = q.get("key"); plugin.settings.instanceId = q.get("inst") ?? "test"; }
	view = new EditorView({
		parent: document.getElementById("editor")!,
		state: EditorState.create({
			doc: q.get("note") ?? NOTE,
			extensions: [EditorView.lineWrapping, lineDeco, comp.of([...(window as any).__ext]), EditorView.updateListener.of((u) => { if (u.docChanged) app.workspace.trigger("editor-change"); })],
		}),
	});
	mv.editor.cm = view;
	(window as any).view = view;
	plugin.lastView = mv;
	await plugin.openPanel();
	(window as any).ready = true;
})();
