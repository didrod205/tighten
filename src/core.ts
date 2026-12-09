// Pure text analysis for Tighten. No Obsidian imports here so it can be unit tested.

export type IssueType = "long" | "veryLong" | "passive" | "adverb" | "filler" | "complex" | "repeat";
export type CheckKey = "long" | "passive" | "adverb" | "filler" | "complex" | "repeat";

export interface Issue {
	from: number;
	to: number;
	type: IssueType;
	message: string;
	replacement?: string;
}

export interface Stats {
	words: number;
	sentences: number;
	grade: number;
	ease: number;
	readingMinutes: number;
}

export interface CheckOptions {
	long: number;
	veryLong: number;
	checks: Record<CheckKey, boolean>;
	ignore: string[];
}

export const DEFAULT_CHECKS: CheckOptions = {
	long: 25,
	veryLong: 35,
	checks: { long: true, passive: true, adverb: true, filler: true, complex: true, repeat: true },
	ignore: [],
};

export const LABELS: Record<IssueType, string> = {
	long: "Long sentence",
	veryLong: "Very long sentence",
	passive: "Passive voice",
	adverb: "Adverb",
	filler: "Filler",
	complex: "Simpler word",
	repeat: "Repeated word",
};

// ---------- masking ----------

/** Replace everything that is not prose with spaces, keeping offsets intact. */
export function maskMarkdown(text: string): string {
	const blank = (m: string) => m.replace(/[^\n]/g, " ");
	let t = text;
	t = t.replace(/^---\n[\s\S]*?\n---(?=\n|$)/, blank); // frontmatter
	t = t.replace(/^(\s*)(```|~~~)[^\n]*\n[\s\S]*?\n\s*\2[^\n]*$/gm, blank); // fenced code
	t = t.replace(/^\$\$[\s\S]*?\$\$/gm, blank); // display math
	t = t.replace(/%%[\s\S]*?%%/g, blank); // obsidian comments
	t = t.replace(/<!--[\s\S]*?-->/g, blank);
	t = t.replace(/`[^`\n]+`/g, blank); // inline code
	t = t.replace(/\$[^$\n]+\$/g, blank); // inline math
	t = t.replace(/!?\[\[([^\]\n]*)\]\]/g, (m, inner: string) => {
		// keep the alias text of [[target|alias]], hide the target
		const bar = inner.indexOf("|");
		if (bar < 0 || m.startsWith("!")) return blank(m);
		return " ".repeat(3 + bar) + inner.slice(bar + 1) + "  ";
	});
	t = t.replace(/(!?)\[([^\]\n]*)\]\(([^)\n]*)\)/g, (m, bang: string, label: string) => (bang ? blank(m) : " " + label + " ".repeat(m.length - label.length - 1)));
	t = t.replace(/\bhttps?:\/\/\S+/g, blank);
	t = t.replace(/(^|\s)#[\p{L}\p{N}_/-]+/gu, (m) => blank(m)); // tags
	t = t.replace(/^\s*\|.*\|\s*$/gm, blank); // tables
	t = t.replace(/^\s*>\s*\[![^\]]*\][^\n]*/gm, blank); // callout headers
	return t;
}

// ---------- words, syllables, sentences ----------

const WORD_RE = /[A-Za-z][A-Za-z'’]*(?:-[A-Za-z]+)*/g;

export function countSyllables(word: string): number {
	let w = word.toLowerCase().replace(/[^a-z]/g, "");
	if (!w) return 0;
	if (w.length <= 3) return 1;
	w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
	const groups = w.match(/[aeiouy]{1,2}/g);
	return Math.max(1, groups ? groups.length : 1);
}

const ABBREV = /\b(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|e\.g|i\.e|cf|approx|inc|ltd|no|fig|vol)\.$/i;

export interface Sentence {
	from: number;
	to: number;
	words: number;
	syllables: number;
	heading: boolean;
}

export function splitSentences(masked: string): Sentence[] {
	const out: Sentence[] = [];
	let lineStart = 0;
	for (const line of masked.split("\n")) {
		const heading = /^\s{0,3}#{1,6}\s/.test(line);
		// strip list markers / quote markers from the start
		const lead = line.match(/^\s*(?:>\s*)*(?:[-*+]\s+(?:\[.\]\s+)?|\d+[.)]\s+|#{1,6}\s+)?/)?.[0].length ?? 0;
		let i = lead;
		let start = lead;
		while (i <= line.length) {
			const ch = line[i];
			const end = i === line.length;
			if (end || ch === "." || ch === "!" || ch === "?") {
				let j = i;
				if (!end) {
					while (j + 1 < line.length && /[.!?"'”’)\]]/.test(line[j + 1])) j++;
					const next = line[j + 1];
					const piece = line.slice(start, j + 1);
					if (ch === "." && (ABBREV.test(piece.trimEnd()) || /\d$/.test(line.slice(start, i)) && /\d/.test(next ?? ""))) {
						i = j + 1;
						continue;
					}
					if (next !== undefined && next !== " " && next !== "\t") {
						i = j + 1;
						continue;
					}
				}
				const segEnd = end ? line.length : j + 1;
				const seg = line.slice(start, segEnd);
				const ws = seg.match(WORD_RE) ?? [];
				if (ws.length) {
					const off = seg.length - seg.trimStart().length;
					out.push({
						from: lineStart + start + off,
						to: lineStart + start + seg.trimEnd().length,
						words: ws.length,
						syllables: ws.reduce((a, w) => a + countSyllables(w), 0),
						heading,
					});
				}
				start = segEnd;
				i = segEnd + 1;
				continue;
			}
			i++;
		}
		lineStart += line.length + 1;
	}
	return out;
}

export function fleschKincaid(words: number, sentences: number, syllables: number): { grade: number; ease: number } {
	if (!words || !sentences) return { grade: 0, ease: 100 };
	const wps = words / sentences;
	const spw = syllables / words;
	return {
		grade: Math.max(0, Math.round((0.39 * wps + 11.8 * spw - 15.59) * 10) / 10),
		ease: Math.round(Math.min(121, 206.835 - 1.015 * wps - 84.6 * spw)),
	};
}

export function gradeLabel(g: number): string {
	if (g <= 6) return "Very easy";
	if (g <= 9) return "Good";
	if (g <= 12) return "Fairly hard";
	return "Hard";
}

// ---------- word lists ----------

const IRREGULAR = new Set(
	"done made given taken written seen known shown found built sent held kept left lost paid put read said sold told thought brought bought caught taught chosen driven eaten fallen forgotten hidden broken spoken stolen worn torn born begun drawn grown thrown understood run set cut hurt shut spent meant felt led met won struck hung beaten bitten blown chosen forbidden forgiven frozen ridden risen shaken sung sunk sworn woken withdrawn overtaken overlooked undertaken rewritten mistaken"
		.split(" "),
);
const NOT_PARTICIPLE = new Set(
	"red bed need seed feed speed indeed shed naked sacred hundred wicked interested excited tired worried bored scared married pleased supposed ashamed concerned aged beloved crooked rugged ragged learned dogged".split(" "),
);
const NOT_ADVERB = new Set(
	"only early family reply apply supply likely unlikely daily weekly monthly yearly hourly quarterly friendly unfriendly lovely ugly holy italy july fly rely ally belly bully jelly silly hilly oily curly lonely elderly costly deadly lively orderly timely assembly anomaly butterfly melancholy monopoly rally tally folly comply multiply imply sly emily lily holly kelly sally billy molly polly bodily chilly woolly ghostly worldly manly cowardly scholarly heavenly kindly homely gnarly burly surly wily wobbly".split(" "),
);

export const FILLERS: [string, string][] = [
	["very", "Filler: cut it or pick a stronger word."],
	["really", "Filler: usually safe to cut."],
	["just", "Filler: usually safe to cut."],
	["actually", "Filler: usually safe to cut."],
	["basically", "Filler: usually safe to cut."],
	["literally", "Filler: usually safe to cut."],
	["quite", "Hedge: commit or cut it."],
	["rather", "Hedge: commit or cut it."],
	["somewhat", "Hedge: commit or cut it."],
	["totally", "Filler: usually safe to cut."],
	["simply", "Filler: usually safe to cut."],
	["honestly", "Filler: usually safe to cut."],
	["kind of", "Hedge: commit or cut it."],
	["sort of", "Hedge: commit or cut it."],
	["a bit", "Hedge: commit or cut it."],
	["i think", "Hedge: you wrote it, so the reader knows you think it."],
	["i believe", "Hedge: you wrote it, so the reader knows you believe it."],
	["i feel like", "Hedge: say it directly."],
	["in my opinion", "Hedge: say it directly."],
	["needless to say", "Filler: if it is needless, cut it."],
	["it is important to note that", "Filler: state the point."],
	["it should be noted that", "Filler: state the point."],
];

export const COMPLEX: [string, string][] = [
	["utilize", "use"], ["utilizes", "uses"], ["utilized", "used"], ["utilizing", "using"], ["utilization", "use"],
	["leverage", "use"], ["commence", "start"], ["commenced", "started"], ["terminate", "end"], ["terminated", "ended"],
	["facilitate", "help"], ["facilitates", "helps"], ["approximately", "about"], ["in order to", "to"],
	["a number of", "some"], ["at this point in time", "now"], ["at the present time", "now"], ["prior to", "before"],
	["subsequent to", "after"], ["subsequently", "later"], ["numerous", "many"], ["demonstrate", "show"],
	["demonstrates", "shows"], ["demonstrated", "showed"], ["sufficient", "enough"], ["assist", "help"],
	["assistance", "help"], ["endeavor", "try"], ["endeavour", "try"], ["purchase", "buy"], ["purchased", "bought"],
	["obtain", "get"], ["obtained", "got"], ["individuals", "people"], ["additional", "more"], ["additionally", "also"],
	["due to the fact that", "because"], ["in spite of the fact that", "although"], ["in the event that", "if"],
	["with regard to", "about"], ["with respect to", "about"], ["in regard to", "about"], ["for the purpose of", "to"],
	["has the ability to", "can"], ["is able to", "can"], ["in close proximity", "near"], ["on a daily basis", "daily"],
	["methodology", "method"], ["functionality", "features"], ["optimal", "best"], ["initiate", "start"],
	["initiated", "started"], ["implement", "carry out"], ["ascertain", "find out"], ["modify", "change"],
	["modification", "change"], ["inquire", "ask"], ["requirement", "need"], ["accordingly", "so"],
	["consequently", "so"], ["nevertheless", "still"], ["regarding", "about"], ["whilst", "while"],
];

function escapeRe(s: string) {
	return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function phraseRe(list: string[]) {
	const sorted = [...list].sort((a, b) => b.length - a.length);
	return new RegExp(`\\b(?:${sorted.map((p) => escapeRe(p).replace(/ /g, "\\s+")).join("|")})\\b`, "gi");
}
const FILLER_MAP = new Map(FILLERS);
const COMPLEX_MAP = new Map(COMPLEX);
const FILLER_RE = phraseRe(FILLERS.map((f) => f[0]));
const COMPLEX_RE = phraseRe(COMPLEX.map((c) => c[0]));
const BE = "am|is|are|was|were|be|been|being|isn't|aren't|wasn't|weren't";
const PASSIVE_RE = new RegExp(`\\b(?:${BE})\\s+(?:(?:not|never|also|often|always|usually|already|just|then)\\s+)?(?:[a-z]+ly\\s+)?([a-z]{3,})\\b`, "gi");

function matchCase(src: string, rep: string) {
	if (src[0] && src[0] === src[0].toUpperCase() && src[0] !== src[0].toLowerCase()) return rep[0].toUpperCase() + rep.slice(1);
	return rep;
}

// ---------- analysis ----------

export interface Analysis {
	issues: Issue[];
	stats: Stats;
	counts: Record<IssueType, number>;
}

export function analyze(text: string, opts: CheckOptions = DEFAULT_CHECKS): Analysis {
	const masked = maskMarkdown(text);
	const ignore = new Set(opts.ignore.map((w) => w.trim().toLowerCase()).filter(Boolean));
	const issues: Issue[] = [];
	const sentences = splitSentences(masked);
	const prose = sentences.filter((s) => !s.heading);
	const words = prose.reduce((a, s) => a + s.words, 0);
	const syll = prose.reduce((a, s) => a + s.syllables, 0);

	if (opts.checks.long) {
		for (const s of prose) {
			if (s.words >= opts.veryLong) issues.push({ from: s.from, to: s.to, type: "veryLong", message: `${s.words} words. Split this into two or three sentences.` });
			else if (s.words >= opts.long) issues.push({ from: s.from, to: s.to, type: "long", message: `${s.words} words. Consider splitting it.` });
		}
	}

	const words_: Issue[] = [];
	const push = (i: Issue) => {
		if (ignore.has(text.slice(i.from, i.to).toLowerCase().replace(/\s+/g, " "))) return;
		words_.push(i);
	};
	let m: RegExpExecArray | null;
	if (opts.checks.complex) {
		COMPLEX_RE.lastIndex = 0;
		while ((m = COMPLEX_RE.exec(masked))) {
			const key = m[0].toLowerCase().replace(/\s+/g, " ");
			const rep = COMPLEX_MAP.get(key);
			if (rep) push({ from: m.index, to: m.index + m[0].length, type: "complex", message: `Try "${rep}".`, replacement: matchCase(m[0], rep) });
		}
	}
	if (opts.checks.filler) {
		FILLER_RE.lastIndex = 0;
		while ((m = FILLER_RE.exec(masked))) {
			const key = m[0].toLowerCase().replace(/\s+/g, " ");
			// "just" as an adjective ("a just cause") and "rather than" are fine
			if (key === "rather" && /^\s+than\b/i.test(masked.slice(m.index + m[0].length))) continue;
			if (key === "just" && /\b(?:a|the)\s+$/i.test(masked.slice(Math.max(0, m.index - 5), m.index))) continue;
			push({ from: m.index, to: m.index + m[0].length, type: "filler", message: FILLER_MAP.get(key) ?? "Filler." });
		}
	}
	if (opts.checks.passive) {
		PASSIVE_RE.lastIndex = 0;
		while ((m = PASSIVE_RE.exec(masked))) {
			const w = m[1].toLowerCase();
			const participle = (w.endsWith("ed") && w.length >= 4 && !NOT_PARTICIPLE.has(w)) || IRREGULAR.has(w);
			if (!participle) {
				PASSIVE_RE.lastIndex = m.index + m[0].length - m[1].length;
				continue;
			}
			push({ from: m.index, to: m.index + m[0].length, type: "passive", message: "Passive voice. Say who does it, if that helps." });
		}
	}
	if (opts.checks.adverb) {
		const re = /\b[A-Za-z]{3,}ly\b/g;
		while ((m = re.exec(masked))) {
			const w = m[0].toLowerCase();
			if (NOT_ADVERB.has(w) || FILLER_MAP.has(w) || COMPLEX_MAP.has(w)) continue;
			push({ from: m.index, to: m.index + m[0].length, type: "adverb", message: "Adverb. A stronger verb often works better." });
		}
	}
	if (opts.checks.repeat) {
		const re = /\b([A-Za-z]+)\s+\1\b/gi;
		while ((m = re.exec(masked))) {
			if (m[1].toLowerCase() === "had" || m[1].toLowerCase() === "that") continue;
			const second = m.index + m[0].length - m[1].length;
			push({ from: m.index + m[1].length, to: second + m[1].length, type: "repeat", message: `"${m[1]}" is repeated.`, replacement: "" });
		}
	}

	// word-level issues: keep the first of any overlapping pair (priority order above)
	words_.sort((a, b) => a.from - b.from);
	const kept: Issue[] = [];
	const prio: Record<IssueType, number> = { complex: 0, filler: 1, passive: 2, repeat: 3, adverb: 4, long: 9, veryLong: 9 };
	for (const i of words_) {
		const last = kept[kept.length - 1];
		if (last && i.from < last.to) {
			if (prio[i.type] < prio[last.type]) kept[kept.length - 1] = i;
			continue;
		}
		kept.push(i);
	}
	issues.push(...kept);
	issues.sort((a, b) => a.from - b.from || b.to - a.to);

	const counts = { long: 0, veryLong: 0, passive: 0, adverb: 0, filler: 0, complex: 0, repeat: 0 } as Record<IssueType, number>;
	for (const i of issues) counts[i.type]++;
	const fk = fleschKincaid(words, prose.length, syll);
	return {
		issues,
		counts,
		stats: { words, sentences: prose.length, grade: fk.grade, ease: fk.ease, readingMinutes: Math.max(words ? 1 : 0, Math.round(words / 238)) },
	};
}

// ---------- paragraphs & diff ----------

/** The paragraph around an offset. In Obsidian each paragraph is usually one line, so this is the line. */
export function paragraphAt(text: string, offset: number): { from: number; to: number } {
	const o = Math.min(Math.max(0, offset), text.length);
	const from = text.lastIndexOf("\n", o - 1) + 1;
	const nl = text.indexOf("\n", o);
	const to = nl < 0 ? text.length : nl;
	return { from, to };
}

export type DiffOp = { type: "eq" | "del" | "ins"; text: string };

export function tokenize(s: string): string[] {
	return s.match(/\s+|[\p{L}\p{N}'’_]+|[^\s\p{L}\p{N}]/gu) ?? [];
}

export function wordDiff(a: string, b: string): DiffOp[] {
	const x = tokenize(a);
	const y = tokenize(b);
	const n = x.length;
	const m = y.length;
	if (n * m > 4_000_000) return [{ type: "del", text: a }, { type: "ins", text: b }];
	const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
	for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
	const ops: DiffOp[] = [];
	const add = (type: DiffOp["type"], t: string) => {
		const last = ops[ops.length - 1];
		if (last && last.type === type) last.text += t;
		else ops.push({ type, text: t });
	};
	let i = 0;
	let j = 0;
	while (i < n && j < m) {
		if (x[i] === y[j]) {
			add("eq", x[i]);
			i++;
			j++;
		} else if (dp[i + 1][j] >= dp[i][j + 1]) add("del", x[i++]);
		else add("ins", y[j++]);
	}
	while (i < n) add("del", x[i++]);
	while (j < m) add("ins", y[j++]);
	return ops;
}

export function changeCount(ops: DiffOp[]): number {
	return ops.filter((o) => o.type !== "eq" && o.text.trim()).length;
}

export const MAX_REWRITE_CHARS = 6000;
