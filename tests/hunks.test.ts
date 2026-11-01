import assert from "node:assert/strict";
import { test } from "node:test";
import { applyHunksToText, computeHunks, normalizeRewrite } from "../lib/hunks.ts";
import { mockSuggest } from "../lib/mock.ts";
import { parseModelReply } from "../lib/prompt.ts";

const P1 =
  "Northwind Analytics is a revolutionary platform that helps teams leverage their data to unlock game-changing insights! With our cutting-edge dashboards, NorthWind makes it very easy for every team to utilize real-time metrics in order to make better decisions.";

test("applying every hunk reproduces the rewrite exactly", () => {
  const { rewrite, changes } = mockSuggest(P1, "shorten");
  const base = 7;
  const hunks = computeHunks(P1, rewrite, base, changes, "fallback");
  assert.ok(hunks.length >= 6, `expected several hunks, got ${hunks.length}`);
  assert.equal(applyHunksToText(P1, base, hunks), rewrite);
});

test("hunks are disjoint, ordered, and point at the right words", () => {
  const { rewrite, changes } = mockSuggest(P1, "on-brand");
  const hunks = computeHunks(P1, rewrite, 0, changes, "fallback");
  for (let i = 1; i < hunks.length; i++) assert.ok(hunks[i].from > hunks[i - 1].to);
  for (const h of hunks) assert.equal(P1.slice(h.from, h.to), h.deleteText);
});

test("each hunk gets the right rule", () => {
  const { rewrite, changes } = mockSuggest(P1, "on-brand");
  const hunks = computeHunks(P1, rewrite, 0, changes, "fallback");
  const byDel = Object.fromEntries(hunks.map((h) => [h.deleteText, h.ruleId]));
  assert.equal(byDel["revolutionary"], "R1");
  assert.equal(byDel["leverage"], "R2");
  assert.equal(byDel["!"], "R4");
  assert.equal(byDel["NorthWind"], "R5");
});

test("identical rewrite gives no hunks", () => {
  assert.deepEqual(computeHunks("All good here.", "All good here.", 0, [], "x"), []);
});

test("model line breaks and edge whitespace are normalized", () => {
  assert.equal(normalizeRewrite("  Hello world. ", "Hello\n\nthere."), "  Hello there. ");
});

test("pure insertions and deletions round-trip", () => {
  const original = "Try it free for 14 days.";
  const rewrite = "Try Northwind free for 14 days, no card needed.";
  const hunks = computeHunks(original, rewrite, 3, [], "fallback");
  assert.equal(applyHunksToText(original, 3, hunks), rewrite);
  const del = computeHunks("Keep this very short.", "Keep this short.", 0, [], "f");
  assert.equal(applyHunksToText("Keep this very short.", 0, del), "Keep this short.");
});

test("model replies are parsed defensively", () => {
  const reply =
    '```json\n{"rewrite":"Northwind is new.","changes":[{"rule_id":"R1","before":"revolutionary","after":"new","reason":"hype"},{"rule_id":"R9","before":"a","after":"b","reason":"x"}]}\n```';
  const parsed = parseModelReply(reply);
  assert.equal(parsed.rewrite, "Northwind is new.");
  assert.equal(parsed.changes[0].ruleId, "R1");
  assert.equal(parsed.changes[1].ruleId, null);
  assert.throws(() => parseModelReply("no json here"));
});
