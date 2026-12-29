import { NextResponse, type NextRequest } from "next/server";
import { mockSuggest } from "@/lib/mock.ts";
import { hasRecordings, NOT_RECORDED, RECORDED_MODEL, recordedSuggest } from "@/lib/recorded.ts";
import { buildMessages, instructionFor, parseModelReply, REWRITE_SCHEMA } from "@/lib/prompt.ts";
import { readChatDeltas, RewriteExtractor, type StreamEvent } from "@/lib/stream.ts";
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
const forceMock = () => process.env.REDLINE_MOCK === "1";
/** A key alone is not enough: live mode has to be switched on, so a public demo can't start spending by accident. */
const isLive = () => Boolean(config().apiKey) && process.env.REDLINE_LIVE === "1" && !forceMock();
/** When not live, sample passages replay a real model's saved answers. Anything else uses the built-in rules. */
const isRecorded = () => !isLive() && !forceMock() && hasRecordings;

/** The answer to give when no live model is available. */
function offlineSuggest(text: string, action: SuggestAction): SuggestResponse {
  if (!isRecorded()) return mockSuggest(text, action);
  return recordedSuggest(text, action) ?? { ...mockSuggest(text, action), notice: NOT_RECORDED };
}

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

const NOTICE = {
  cap: "Today's live AI limit is used up, so this rewrite used the built-in rules.",
  credit: "The live AI is out of credit or busy, so this rewrite used the built-in rules.",
  down: "The live AI didn't respond, so this rewrite used the built-in rules.",
  bad: "The live AI didn't return a usable rewrite, so this used the built-in rules.",
};

async function callModel(text: string, instruction: string, structured: boolean, stream: boolean) {
  const { apiKey, baseUrl, model, reasoningEffort } = config();
  const body: Record<string, unknown> = { model, messages: buildMessages(text, instruction) };
  if (stream) body.stream = true;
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

/** Call the model, retrying once in plain mode if the provider rejects structured output. */
async function requestModel(text: string, instruction: string, stream: boolean) {
  let res = await callModel(text, instruction, true, stream);
  if (res.status === 400) {
    console.warn("Structured request rejected; retrying plain:", (await res.text()).slice(0, 300));
    res = await callModel(text, instruction, false, stream);
  }
  return res;
}

function failureNotice(status: number) {
  return status === 429 || status === 402 ? NOTICE.credit : NOTICE.down;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Stream a finished rewrite word by word, the way a live model would. */
async function streamResult(send: (e: StreamEvent) => void, result: SuggestResponse) {
  const delay = Number(process.env.MOCK_STREAM_DELAY_MS ?? 28);
  const tokens = result.rewrite.split(/(\s+)/);
  let sofar = "";
  for (const token of tokens) {
    sofar += token;
    if (token.trim()) {
      send({ type: "delta", text: sofar });
      if (delay > 0) await sleep(delay);
    }
  }
  send({ type: "done", ...result });
}

/** A live request that can't be answered falls back to the built-in rules, and says so. */
const streamMock = (send: (e: StreamEvent) => void, text: string, action: SuggestAction, notice: string) =>
  streamResult(send, { ...mockSuggest(text, action), notice });

async function streamLive(send: (e: StreamEvent) => void, text: string, action: SuggestAction, steer: string) {
  const res = await requestModel(text, instructionFor(action, steer), true);
  if (!res.ok || !res.body) {
    console.error("Model error", res.status, (await res.text()).slice(0, 300));
    return streamMock(send, text, action, failureNotice(res.status));
  }
  const extractor = new RewriteExtractor();
  let full = "";
  let lastSent = "";
  let lastAt = 0;
  for await (const delta of readChatDeltas(res.body)) {
    full += delta;
    const partial = extractor.push(delta);
    const now = Date.now();
    // Throttle to roughly 25 updates a second; the browser re-diffs on each one.
    if (partial !== null && partial !== lastSent && now - lastAt > 40) {
      send({ type: "delta", text: partial });
      lastSent = partial;
      lastAt = now;
    }
  }
  try {
    const parsed = parseModelReply(full);
    send({ type: "done", ...parsed, mode: "live", model: config().model });
  } catch (err) {
    console.error("Unusable streamed reply", err);
    return streamMock(send, text, action, NOTICE.bad);
  }
}

function ndjson(run: (send: (e: StreamEvent) => void) => Promise<void>) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: StreamEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      try {
        await run(send);
      } catch (err) {
        console.error("Stream failed", err);
        send({ type: "error", error: "Something went wrong while writing the suggestion. Try again." });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}

export async function GET() {
  if (isLive()) return NextResponse.json({ mode: "live", model: config().model });
  if (isRecorded()) return NextResponse.json({ mode: "recorded", model: RECORDED_MODEL });
  return NextResponse.json({ mode: "mock" });
}

export async function POST(req: NextRequest) {
  let body: { text?: unknown; action?: unknown; instruction?: unknown; stream?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send JSON." }, { status: 400 });
  }

  const text = typeof body.text === "string" ? body.text : "";
  const action = body.action as SuggestAction;
  const steer = typeof body.instruction === "string" ? body.instruction.slice(0, MAX_STEER) : "";
  const wantStream = body.stream === true;

  if (!text.trim()) return NextResponse.json({ error: "Nothing to rewrite." }, { status: 400 });
  if (text.length > MAX_TEXT)
    return NextResponse.json({ error: `Pick a shorter passage (max ${MAX_TEXT} characters).` }, { status: 400 });
  if (!ACTIONS.includes(action)) return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  if (action === "steer" && !steer.trim())
    return NextResponse.json({ error: "Type an instruction to steer with." }, { status: 400 });

  const live = isLive();
  const capped = live && overLimit(req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local");

  if (wantStream) {
    if (!live) return ndjson((send) => streamResult(send, offlineSuggest(text, action)));
    if (capped) return ndjson((send) => streamMock(send, text, action, NOTICE.cap));
    return ndjson((send) => streamLive(send, text, action, steer));
  }

  // Non-streaming JSON, kept for scripts and simple clients.
  if (!live) return NextResponse.json(offlineSuggest(text, action));
  if (capped) return NextResponse.json({ ...mockSuggest(text, action), notice: NOTICE.cap });
  try {
    const res = await requestModel(text, instructionFor(action, steer), false);
    if (!res.ok) {
      console.error("Model error", res.status, (await res.text()).slice(0, 300));
      return NextResponse.json({ ...mockSuggest(text, action), notice: failureNotice(res.status) });
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const parsed = parseModelReply(data.choices?.[0]?.message?.content ?? "");
    const result: SuggestResponse = { ...parsed, mode: "live", model: config().model };
    return NextResponse.json(result);
  } catch (err) {
    console.error("Suggest failed", err);
    return NextResponse.json({ ...mockSuggest(text, action), notice: NOTICE.bad });
  }
}
