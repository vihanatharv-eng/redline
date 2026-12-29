/**
 * Redline's evals. Every check is plain code, so no model grades another model.
 *
 *   npm run eval                       score the saved replies in evals/results and print the table
 *   npm run eval -- --live --name x    ask the model in LLM_* and save its replies to evals/results/x.json
 *   npm run eval -- --requests         print the requests as JSON, to send from another machine
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { buildMessages, instructionFor, REWRITE_SCHEMA } from "../lib/prompt.ts";
import { mockSuggest } from "../lib/mock.ts";
import { CASES } from "./cases.ts";
import { scoreReply, scoreRewrite, summarize, type Score, type Tally } from "./score.ts";

export type Results = {
  model: string;
  reasoning: string;
  ranAt: string;
  hardware?: string;
  replies: { id: string; run: number; ms: number; content: string }[];
};

const DIR = new URL("./results/", import.meta.url);
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const pct = ({ hit, total }: Tally) => (total ? `${Math.round((hit / total) * 100)}% (${hit}/${total})` : "–");

export function table(columns: { name: string; scores: Score[] }[]): string {
  const sums = columns.map((c) => summarize(c.scores));
  const row = (label: string, get: (s: (typeof sums)[number]) => Tally) => `| ${label} | ${sums.map((s) => pct(get(s))).join(" | ")} |`;
  return [
    `| Check | ${columns.map((c) => c.name).join(" | ")} |`,
    `| --- | ${columns.map(() => "---").join(" | ")} |`,
    row("**Whole passage right**", (s) => s.pass),
    row("R1 No hype words", (s) => s.rules.R1),
    row("R2 Plain verbs", (s) => s.rules.R2),
    row("R3 Short sentences", (s) => s.rules.R3),
    row("R4 Calm punctuation", (s) => s.rules.R4),
    row("R5 Product name", (s) => s.rules.R5),
    row("Facts and numbers kept", (s) => s.factsKept),
    row("Clean copy left alone", (s) => s.leftAlone),
    row("Shortened by the right amount", (s) => s.length),
    row("Names the right rule", (s) => s.cited),
    row("Usable JSON", (s) => s.valid),
  ].join("\n");
}

const requests = () =>
  CASES.map((c) => ({ id: c.id, messages: buildMessages(c.text, instructionFor(c.action)) }));

async function live() {
  const key = process.env.LLM_API_KEY;
  if (!key) throw new Error("Set LLM_API_KEY, LLM_BASE_URL and LLM_MODEL first (see .env.example).");
  const base = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.LLM_MODEL || "gpt-6-luna";
  const reasoning = process.env.LLM_REASONING_EFFORT || "";
  const runs = Number(option("runs", "3"));
  const replies: Results["replies"] = [];
  for (let run = 1; run <= runs; run++) {
    for (const r of requests()) {
      const started = Date.now();
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model, messages: r.messages, response_format: REWRITE_SCHEMA,
          ...(reasoning ? { reasoning_effort: reasoning } : {}),
        }),
      });
      if (!res.ok) throw new Error(`${r.id}: ${res.status} ${(await res.text()).slice(0, 200)}`);
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      replies.push({ id: r.id, run, ms: Date.now() - started, content: data.choices?.[0]?.message?.content ?? "" });
      console.error(`run ${run} ${r.id} ${Date.now() - started} ms`);
    }
  }
  const out: Results = { model, reasoning: reasoning || "default", ranAt: new Date().toISOString().slice(0, 10), replies };
  const file = new URL(`${option("name", model.replace(/[^\w.-]+/g, "-"))}.json`, DIR);
  writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
  console.error(`Saved ${file.pathname}`);
}

export function loadResults(): Results[] {
  return readdirSync(DIR).filter((f) => f.endsWith(".json")).sort()
    .map((f) => JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Results);
}

export function report(showFailures = false): string {
  const byId = new Map(CASES.map((c) => [c.id, c]));
  const columns = [
    {
      name: "Built-in rules",
      scores: CASES.map((c) => { const m = mockSuggest(c.text, c.action); return scoreRewrite(c, m.rewrite, m.changes); }),
    },
    ...loadResults().map((r) => ({
      name: `${r.model}${r.reasoning === "none" ? "" : ", thinking on"}`,
      scores: r.replies.map((x) => scoreReply(byId.get(x.id)!, x.content)),
    })),
  ];
  let text = table(columns);
  if (showFailures) {
    for (const c of columns) {
      const failed = new Map<string, number>();
      for (const s of c.scores) if (!s.pass) failed.set(s.id, (failed.get(s.id) ?? 0) + 1);
      text += `\n\n${c.name}, failures by passage: ${[...failed].map(([id, n]) => `${id} ×${n}`).join(", ") || "none"}`;
    }
  }
  return text;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).slice(-2).join("/"))) {
  if (flag("requests")) console.log(JSON.stringify(requests()));
  else {
    if (flag("live")) await live();
    console.log(report(true));
  }
}
