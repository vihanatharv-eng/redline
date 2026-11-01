import type { ModelChange, SuggestAction, SuggestResponse } from "./types";

type Rewrite = {
  pattern: RegExp;
  replace: string | ((match: string) => string);
  ruleId: string | null;
  reason: string;
};

const keepCase = (word: string) => (match: string) =>
  match[0] === match[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word;

const BRAND_FIXES: Rewrite[] = [
  { pattern: /\brevolutionary\b/gi, replace: keepCase("new"), ruleId: "R1", reason: '"revolutionary" is a hype word' },
  { pattern: /\bgame-changing\b/gi, replace: keepCase("useful"), ruleId: "R1", reason: '"game-changing" is a hype word' },
  { pattern: /\bcutting-edge\b/gi, replace: keepCase("live"), ruleId: "R1", reason: '"cutting-edge" is a hype word' },
  { pattern: /\bbest-in-class\b/gi, replace: keepCase("ready-made"), ruleId: "R1", reason: '"best-in-class" is a hype word' },
  { pattern: /\bworld-class\b/gi, replace: keepCase("reliable"), ruleId: "R1", reason: '"world-class" is a hype word' },
  { pattern: /\bsynergy\b/gi, replace: keepCase("teamwork"), ruleId: "R1", reason: '"synergy" is a hype word' },
  { pattern: /\bleverag(e|es|ing)\b/gi, replace: (m) => m.replace(/leverag(e|es|ing)/i, (_, s) => ({ e: "use", es: "uses", ing: "using" })[s.toLowerCase() as "e"]), ruleId: "R2", reason: 'Say "use", not "leverage"' },
  { pattern: /\butiliz(e|es|ing)\b/gi, replace: (m) => m.replace(/utiliz(e|es|ing)/i, (_, s) => ({ e: "use", es: "uses", ing: "using" })[s.toLowerCase() as "e"]), ruleId: "R2", reason: 'Say "use", not "utilize"' },
  { pattern: /\bin order to\b/gi, replace: keepCase("to"), ruleId: "R2", reason: '"in order to" is just "to"' },
  { pattern: /!/g, replace: ".", ruleId: "R4", reason: "No exclamation marks" },
  { pattern: /\bNorthWind\b/g, replace: "Northwind", ruleId: "R5", reason: 'The product name is "Northwind"' },
  { pattern: /\bNW\b/g, replace: "Northwind", ruleId: "R5", reason: 'Write "Northwind", not "NW"' },
];

const SHORTEN_FIXES: Rewrite[] = [
  { pattern: /\bvery /gi, replace: "", ruleId: null, reason: 'Shorter: "very" adds nothing' },
  { pattern: /\breally /gi, replace: "", ruleId: null, reason: 'Shorter: "really" adds nothing' },
  { pattern: /\bjust /gi, replace: "", ruleId: null, reason: 'Shorter: "just" adds nothing' },
  { pattern: /\bthe whole /gi, replace: "your ", ruleId: null, reason: "Shorter: tighter phrasing" },
  { pattern: /\bat this point in time\b/gi, replace: "now", ruleId: null, reason: 'Shorter: "now"' },
  { pattern: /\ba lot of\b/gi, replace: "many", ruleId: null, reason: 'Shorter: "many"' },
];

function applyAll(text: string, fixes: Rewrite[], changes: ModelChange[]): string {
  let out = text;
  for (const fix of fixes) {
    out = out.replace(fix.pattern, (match: string) => {
      const after = typeof fix.replace === "string" ? fix.replace : fix.replace(match);
      changes.push({ ruleId: fix.ruleId, before: match.trim(), after: after.trim(), reason: fix.reason });
      return after;
    });
  }
  return out;
}

/**
 * A deterministic stand-in for the model, so the demo works with no API key.
 * It only knows the brand rules it can check with patterns (R1, R2, R4, R5),
 * plus a few filler cuts for "Shorten". It can't follow free-text steering.
 */
export function mockSuggest(text: string, action: SuggestAction): SuggestResponse {
  const changes: ModelChange[] = [];
  let rewrite = applyAll(text, BRAND_FIXES, changes);
  if (action === "shorten" || action === "steer") {
    rewrite = applyAll(rewrite, SHORTEN_FIXES, changes);
  }
  return { rewrite, changes, mode: "mock" };
}
