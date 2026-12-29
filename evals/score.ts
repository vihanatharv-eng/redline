import { normalizeRewrite } from "../lib/hunks.ts";
import { parseModelReply } from "../lib/prompt.ts";
import type { ModelChange } from "../lib/types";
import type { EvalCase } from "./cases";

/** What each rule forbids, as a pattern. R3 is a word count, so it is handled separately. */
export const VIOLATION: Record<string, RegExp> = {
  R1: /\b(revolutionary|game-changing|cutting-edge|best-in-class|world-class|synergy)\b/i,
  R2: /\b(leverag(e|es|ed|ing)|utili[sz](e|es|ed|ing)|in order to)\b/i,
  R4: /!/,
  R5: /\bNorthWind\b|\bNW\b/,
};
export const RULE_IDS = ["R1", "R2", "R3", "R4", "R5"] as const;

const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
const sentences = (s: string) => s.split(/(?<=[.!?]["'”’]?)\s+/).filter((x) => x.trim());
const numbers = (s: string) => s.match(/\d[\d,.]*\d|\d/g) ?? [];

export function breaks(rule: string, text: string): boolean {
  if (rule === "R3") return sentences(text).some((s) => words(s).length >= 25);
  return VIOLATION[rule].test(text);
}

export type Score = {
  id: string;
  valid: boolean;
  /** Rules the original broke, and whether the rewrite fixed each one. */
  fixed: Record<string, boolean>;
  /** Rules the original followed but the rewrite broke. */
  introduced: string[];
  factsKept: boolean;
  /** Clean passages only: was it left exactly as it was? */
  leftAlone?: boolean;
  /** Shorten only: between 40% and 75% of the original length. */
  length?: boolean;
  /** Changes that name the rule for a word we can check, and how many named the right one. */
  cited: { right: number; total: number };
  pass: boolean;
};

export function scoreRewrite(c: EvalCase, rewrite: string, changes: ModelChange[]): Score {
  const out = normalizeRewrite(c.text, rewrite);
  const rules = RULE_IDS.filter((r) => !c.skip?.includes(r));
  const fixed: Record<string, boolean> = {};
  const introduced: string[] = [];
  for (const r of rules) {
    if (breaks(r, c.text)) fixed[r] = !breaks(r, out);
    else if (breaks(r, out)) introduced.push(r);
  }

  const known = new Set(numbers(c.text));
  const factsKept = c.keep.every((k) => out.includes(k)) && numbers(out).every((n) => known.has(n));

  const cited = { right: 0, total: 0 };
  for (const ch of changes) {
    const broken = Object.keys(VIOLATION).filter((r) => rules.includes(r as "R1") && VIOLATION[r].test(ch.before) && !VIOLATION[r].test(ch.after));
    if (broken.length !== 1) continue;
    cited.total += 1;
    if (ch.ruleId === broken[0]) cited.right += 1;
  }

  const leftAlone = c.clean ? out === c.text : undefined;
  const ratio = words(out).length / words(c.text).length;
  const length = c.action === "shorten" ? ratio <= 0.75 && ratio >= 0.4 : undefined;
  const pass =
    Object.values(fixed).every(Boolean) && !introduced.length && factsKept && leftAlone !== false && length !== false;
  return { id: c.id, valid: true, fixed, introduced, factsKept, leftAlone, length, cited, pass };
}

/** Score a raw model reply. A reply the app couldn't use counts as a failure everywhere. */
export function scoreReply(c: EvalCase, content: string): Score {
  try {
    const { rewrite, changes } = parseModelReply(content);
    return scoreRewrite(c, rewrite, changes);
  } catch {
    const fixed = Object.fromEntries(
      RULE_IDS.filter((r) => !c.skip?.includes(r) && breaks(r, c.text)).map((r) => [r, false]),
    );
    return {
      id: c.id, valid: false, fixed, introduced: [], factsKept: false,
      leftAlone: c.clean ? false : undefined, length: c.action === "shorten" ? false : undefined,
      cited: { right: 0, total: 0 }, pass: false,
    };
  }
}

export type Tally = { hit: number; total: number };
const count = (xs: (boolean | undefined)[]): Tally => {
  const real = xs.filter((x): x is boolean => x !== undefined);
  return { hit: real.filter(Boolean).length, total: real.length };
};

export function summarize(scores: Score[]) {
  return {
    pass: count(scores.map((s) => s.pass)),
    valid: count(scores.map((s) => s.valid)),
    rules: Object.fromEntries(RULE_IDS.map((r) => [r, count(scores.map((s) => s.fixed[r]))])) as Record<string, Tally>,
    factsKept: count(scores.map((s) => s.factsKept)),
    leftAlone: count(scores.map((s) => s.leftAlone)),
    length: count(scores.map((s) => s.length)),
    cited: scores.reduce((t, s) => ({ hit: t.hit + s.cited.right, total: t.total + s.cited.total }), { hit: 0, total: 0 }),
  };
}
