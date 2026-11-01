import assert from "node:assert/strict";
import { test } from "node:test";
import { computeHunks, previewHunks } from "../lib/hunks.ts";
import { mockSuggest } from "../lib/mock.ts";
import { readChatDeltas, readEvents, RewriteExtractor } from "../lib/stream.ts";

test("extractor decodes the rewrite as it streams, including split escapes", () => {
  const json = JSON.stringify({ rewrite: 'Say "use" — not\nleverage \\ ok é', changes: [] });
  const ex = new RewriteExtractor();
  let last: string | null = null;
  // Feed one character at a time: the worst case for split escapes.
  for (const ch of json) last = ex.push(ch) ?? last;
  assert.equal(last, 'Say "use" — not\nleverage \\ ok é');
  assert.ok(ex.complete);
});

test("extractor returns null until the rewrite field starts", () => {
  const ex = new RewriteExtractor();
  assert.equal(ex.push('{"rewr'), null);
  assert.equal(ex.push('ite": "Hel'), "Hel");
  assert.equal(ex.push('lo"'), "Hello");
});

test("preview only shows changes in the part already written", () => {
  const original =
    "Northwind is a revolutionary platform that helps teams leverage their data to unlock game-changing insights!";
  const { rewrite } = mockSuggest(original, "on-brand");
  const half = rewrite.slice(0, rewrite.indexOf("their") + 6); // "...helps teams use their "
  const { hunks, coveredTo } = previewHunks(original, half, 10);
  const dels = hunks.map((h) => h.deleteText);
  assert.deepEqual(dels, ["revolutionary", "leverage"]);
  assert.ok(coveredTo > 10 && coveredTo < 10 + original.length);
  for (const h of hunks) assert.equal(original.slice(h.from - 10, h.to - 10), h.deleteText);
});

test("preview of the full rewrite matches the final hunks (minus the tail)", () => {
  const original = "Try NW free for 14 days. No credit card, no sales call!";
  const { rewrite, changes } = mockSuggest(original, "on-brand");
  const final = computeHunks(original, rewrite, 0, changes, "x").map((h) => h.deleteText);
  const preview = previewHunks(original, rewrite + " ", 0).hunks.map((h) => h.deleteText);
  for (const d of preview) assert.ok(final.includes(d));
});

function streamOf(chunks: string[]) {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
}

test("SSE reader yields deltas across chunk boundaries and stops at [DONE]", async () => {
  const body = streamOf([
    'data: {"choices":[{"delta":{"content":"{\\"rew"}}]}\n\nda',
    'ta: {"choices":[{"delta":{"content":"rite\\": \\"Hi\\"}"}}]}\n\n',
    ": keep-alive\n\ndata: [DONE]\n\n",
    'data: {"choices":[{"delta":{"content":"ignored"}}]}\n\n',
  ]);
  const out: string[] = [];
  for await (const d of readChatDeltas(body)) out.push(d);
  assert.equal(out.join(""), '{"rewrite": "Hi"}');
});

test("NDJSON reader yields every event", async () => {
  const body = streamOf(['{"type":"delta","text":"a"}\n{"type":"del', 'ta","text":"ab"}\n{"type":"error","error":"x"}']);
  const types: string[] = [];
  for await (const e of readEvents(body)) types.push(e.type);
  assert.deepEqual(types, ["delta", "delta", "error"]);
});
