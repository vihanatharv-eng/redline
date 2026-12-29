import assert from "node:assert/strict";
import { test } from "node:test";
import { CASES } from "../evals/cases.ts";
import { loadResults, report } from "../evals/run.ts";
import { breaks, RULE_IDS, scoreReply, scoreRewrite, summarize } from "../evals/score.ts";
import { readFileSync } from "node:fs";

const byId = (id: string) => CASES.find((c) => c.id === id)!;

test("every case is well formed", () => {
  assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length, "ids are unique");
  for (const c of CASES) {
    for (const k of c.keep) assert.ok(c.text.includes(k), `${c.id} keeps "${k}", which isn't in the text`);
    const broken = RULE_IDS.filter((r) => !c.skip?.includes(r) && breaks(r, c.text));
    if (c.clean) assert.deepEqual(broken, [], `${c.id} is marked clean but breaks ${broken}`);
    else assert.ok(broken.length > 0, `${c.id} breaks no rule`);
  }
});

test("a sentence of 24 words is fine and 25 is too long", () => {
  const of = (n: number) => Array(n).fill("word").join(" ") + ".";
  assert.equal(breaks("R3", of(24)), false);
  assert.equal(breaks("R3", of(25)), true);
});

test("the scorer passes a good rewrite and catches bad ones", () => {
  const c = byId("mix-numbers");
  const good = "In 2025 our forecasts cut waste by 37% across 1,240 kitchens in Pune.";
  assert.equal(scoreRewrite(c, good, []).pass, true);
  assert.equal(scoreRewrite(c, good.replace("37%", "38%"), []).factsKept, false, "changed number");
  assert.equal(scoreRewrite(c, good + " It took 9 weeks.", []).factsKept, false, "invented number");
  assert.equal(scoreRewrite(c, good.replace(".", "!"), []).pass, false, "exclamation mark");
  assert.deepEqual(scoreRewrite(byId("r4-one"), "The cutting-edge export button arrives on Friday.", []).introduced, ["R1"]);
});

test("clean copy has to come back unchanged", () => {
  const c = byId("clean-short");
  assert.equal(scoreRewrite(c, c.text, []).pass, true);
  assert.equal(scoreRewrite(c, c.text.replace("connects", "links"), []).pass, false);
});

test("an unusable reply fails instead of being skipped", () => {
  const s = scoreReply(byId("r1-single"), "Sorry, I can't help with that.");
  assert.equal(s.valid, false);
  assert.equal(s.pass, false);
  assert.deepEqual(summarize([s]).rules.R1, { hit: 0, total: 1 });
});

test("saved results cover every case the same number of times", () => {
  for (const r of loadResults()) {
    const runs = Math.max(...r.replies.map((x) => x.run));
    assert.equal(r.replies.length, CASES.length * runs, `${r.model} is missing replies`);
    for (const x of r.replies) assert.ok(byId(x.id), `unknown case ${x.id}`);
  }
});

test("the table in the README matches the saved results", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.ok(readme.includes(report()), "Run `npm run eval` and paste the new table into README.md");
});
