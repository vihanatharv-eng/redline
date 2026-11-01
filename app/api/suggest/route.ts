import { NextResponse, type NextRequest } from "next/server";
import { mockSuggest } from "@/lib/mock.ts";
import { buildMessages, instructionFor, parseModelReply, REWRITE_SCHEMA } from "@/lib/prompt.ts";
import type { SuggestAction, SuggestResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_TEXT = 2000;
const MAX_STEER = 200;
const ACTIONS: SuggestAction[] = ["on-brand", "shorten", "steer"];

/**
 * Any OpenAI-compatible chat endpoint works: OpenAI (default), Gemini, OpenRouter or a local Ollama.
 * See .env.example for presets.
 */
const config = () => ({
  apiKey: process.env.LLM_API_KEY || "",
  baseUrl: (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, ""),
  model: process.env.LLM_MODEL || "gpt-6-luna",
  reasoningEffort: process.env.LLM_REASONING_EFFORT || "",
});
const isLive = () => Boolean(config().apiKey) && process.env.REDLINE_MOCK !== "1";

// In-memory daily caps. They reset on restart, which is fine for a demo link.
const perIp = new Map<string, number>();
let globalCount = 0;
let day = new Date().toISOString().slice(0, 10);

function overLimit(ip: string): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    perIp.clear();
    globalCount = 0;
  }
  const ipLimit = Number(process.env.DAILY_LIMIT_PER_IP || 30);
  const globalLimit = Number(process.env.DAILY_LIMIT_GLOBAL || 200);
  const used = perIp.get(ip) ?? 0;
  if (used >= ipLimit || globalCount >= globalLimit) return true;
  perIp.set(ip, used + 1);
  globalCount += 1;
  return false;
}

/** Keep the demo working when the live model can't be used: answer with the built-in rules instead. */
function fallback(text: string, action: SuggestAction, notice: string) {
  const result: SuggestResponse = { ...mockSuggest(text, action), notice };
  return NextResponse.json(result);
}

async function callModel(text: string, instruction: string, structured: boolean) {
  const { apiKey, baseUrl, model, reasoningEffort } = config();
  const body: Record<string, unknown> = { model, messages: buildMessages(text, instruction) };
  if (structured) {
    body.response_format = REWRITE_SCHEMA;
    if (reasoningEffort) body.reasoning_effort = reasoningEffort;
  }
  return fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "X-Title": "Redline",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25_000),
  });
}

export async function GET() {
  return NextResponse.json({ mode: isLive() ? "live" : "mock", model: isLive() ? config().model : undefined });
}

export async function POST(req: NextRequest) {
  let body: { text?: unknown; action?: unknown; instruction?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send JSON." }, { status: 400 });
  }

  const text = typeof body.text === "string" ? body.text : "";
  const action = body.action as SuggestAction;
  const steer = typeof body.instruction === "string" ? body.instruction.slice(0, MAX_STEER) : "";

  if (!text.trim()) return NextResponse.json({ error: "Nothing to rewrite." }, { status: 400 });
  if (text.length > MAX_TEXT)
    return NextResponse.json({ error: `Pick a shorter passage (max ${MAX_TEXT} characters).` }, { status: 400 });
  if (!ACTIONS.includes(action)) return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  if (action === "steer" && !steer.trim())
    return NextResponse.json({ error: "Type an instruction to steer with." }, { status: 400 });

  if (!isLive()) return NextResponse.json(mockSuggest(text, action));

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (overLimit(ip)) {
    return fallback(text, action, "Today's live AI limit is used up, so this rewrite used the built-in rules.");
  }

  const instruction = instructionFor(action, steer);
  try {
    let res = await callModel(text, instruction, true);
    // Some providers reject structured outputs or reasoning settings. Retry once in plain mode.
    if (res.status === 400) {
      console.warn("Structured request rejected; retrying plain:", (await res.text()).slice(0, 300));
      res = await callModel(text, instruction, false);
    }
    if (!res.ok) {
      console.error("Model error", res.status, (await res.text()).slice(0, 300));
      const why =
        res.status === 429 || res.status === 402
          ? "The live AI is out of credit or busy"
          : "The live AI didn't respond";
      return fallback(text, action, `${why}, so this rewrite used the built-in rules.`);
    }

    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const parsed = parseModelReply(data.choices?.[0]?.message?.content ?? "");
    const result: SuggestResponse = { ...parsed, mode: "live", model: config().model };
    return NextResponse.json(result);
  } catch (err) {
    console.error("Suggest failed", err);
    return fallback(text, action, "The live AI didn't return a usable rewrite, so this used the built-in rules.");
  }
}
