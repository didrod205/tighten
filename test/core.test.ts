import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze, maskMarkdown, splitSentences, countSyllables, fleschKincaid, paragraphAt, wordDiff, DEFAULT_CHECKS } from "../src/core";

const types = (t: string) => analyze(t).issues.map((i) => i.type);
const texts = (t: string, type: string) => analyze(t).issues.filter((i) => i.type === type).map((i) => t.slice(i.from, i.to));

test("masking keeps offsets and hides code, links and frontmatter", () => {
	const src = "---\ntitle: very really\n---\nSee `utilize` and [[Note|the alias]] at https://x.com/very.\n```\nvery very\n```\n";
	const m = maskMarkdown(src);
	assert.equal(m.length, src.length);
	assert.ok(!m.includes("title"));
	assert.ok(!m.includes("utilize"));
	assert.ok(m.includes("the alias"));
	assert.ok(!m.includes("Note|"));
	assert.ok(!m.includes("x.com"));
	assert.deepEqual(types(src), []);
});

test("sentence splitting handles abbreviations, decimals and list markers", () => {
	const s = splitSentences("Dr. Smith paid 3.5 dollars. Then he left!\n- A list item here\n## Heading");
	assert.equal(s.length, 4);
	assert.equal(s[0].words, 4);
	assert.equal(s[2].words, 4);
	assert.equal(s[3].heading, true);
});

test("syllables and Flesch-Kincaid are in a sane range", () => {
	assert.equal(countSyllables("cat"), 1);
	assert.equal(countSyllables("table"), 2);
	assert.equal(countSyllables("organization"), 5);
	const easy = fleschKincaid(10, 2, 12);
	const hard = fleschKincaid(60, 2, 110);
	assert.ok(easy.grade < 3);
	assert.ok(hard.grade > 15);
	assert.ok(easy.ease > hard.ease);
});

test("long and very long sentences", () => {
	const w = (n: number) => Array.from({ length: n }, (_, i) => "w" + "abcdefghij"[i % 10] + "xyz"[Math.floor(i / 10) % 3] + "q"[0]).join(" ").replace(/\d/g, "") + ".";
	const long = w(26);
	const veryLong = w(40);
	assert.deepEqual(types(long), ["long"]);
	assert.deepEqual(types(veryLong), ["veryLong"]);
	assert.deepEqual(analyze(long, { ...DEFAULT_CHECKS, long: 30 }).issues, []);
});

test("passive voice, adverbs and false friends", () => {
	assert.deepEqual(texts("The report was written by Sam. It is done.", "passive"), ["was written", "is done"]);
	assert.deepEqual(texts("She is interested. The bed is red.", "passive"), []);
	assert.deepEqual(texts("He quickly ran. Only the family came early.", "adverb"), ["quickly"]);
});

test("fillers, simpler words with replacements, repeats", () => {
	const r = analyze("We utilize this in order to grow. It is very good. The the end.");
	const complex = r.issues.filter((i) => i.type === "complex");
	assert.deepEqual(complex.map((i) => i.replacement), ["use", "to"]);
	assert.equal(r.counts.filler, 1);
	assert.equal(r.counts.repeat, 1);
	assert.deepEqual(texts("I'd rather than not. A just cause.", "filler"), []);
	assert.equal(analyze("Utilize it.").issues[0].replacement, "Use");
});

test("ignore list and disabled checks", () => {
	assert.equal(analyze("It is very good.", { ...DEFAULT_CHECKS, ignore: ["Very"] }).counts.filler, 0);
	assert.equal(analyze("It is very good.", { ...DEFAULT_CHECKS, checks: { ...DEFAULT_CHECKS.checks, filler: false } }).counts.filler, 0);
});

test("stats skip headings", () => {
	const r = analyze("# A very long heading title here\nShort one. Another short one.");
	assert.equal(r.stats.sentences, 2);
	assert.equal(r.stats.words, 5);
	assert.equal(r.stats.readingMinutes, 1);
});

test("paragraphAt finds the line under the cursor", () => {
	const t = "one\n\ntwo lines\nhere\n\nthree";
	assert.equal(t.slice(...Object.values(paragraphAt(t, 7)) as [number, number]), "two lines");
	assert.equal(t.slice(...Object.values(paragraphAt(t, 3)) as [number, number]), "one");
	assert.equal(t.slice(...Object.values(paragraphAt(t, 0)) as [number, number]), "one");
	assert.equal(t.slice(...Object.values(paragraphAt(t, t.length)) as [number, number]), "three");
});

test("wordDiff round-trips", () => {
	const a = "The report was written by Sam in order to help.";
	const b = "Sam wrote the report to help.";
	const ops = wordDiff(a, b);
	assert.equal(ops.filter((o) => o.type !== "ins").map((o) => o.text).join(""), a);
	assert.equal(ops.filter((o) => o.type !== "del").map((o) => o.text).join(""), b);
	assert.deepEqual(wordDiff("same", "same"), [{ type: "eq", text: "same" }]);
});
