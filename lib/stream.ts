import type { SuggestResponse } from "./types";

/** Events sent from /api/suggest to the browser, one JSON object per line (NDJSON). */
export type StreamEvent =
  | { type: "delta"; text: string }
  | ({ type: "done" } & SuggestResponse)
  | { type: "error"; error: string };

/**
 * Pulls the value of the "rewrite" field out of a JSON object while it is still
 * arriving token by token, so the UI can show the rewrite before the reply is complete.
 * Handles JSON string escapes, including escapes split across chunks.
 */
export class RewriteExtractor {
  private buf = "";
  private i = -1;
  private out = "";
  private state: "seek" | "str" | "esc" | "uni" | "done" = "seek";
  private hex = "";

  /** Feed the next chunk; returns the rewrite decoded so far, or null if it hasn't started. */
  push(chunk: string): string | null {
    this.buf += chunk;
    if (this.state === "seek") {
      const m = /"rewrite"\s*:\s*"/.exec(this.buf);
      if (!m) return null;
      this.i = m.index + m[0].length;
      this.state = "str";
    }
    while (this.state !== "done" && this.i < this.buf.length) {
      const c = this.buf[this.i++];
      if (this.state === "str") {
        if (c === "\\") this.state = "esc";
        else if (c === '"') this.state = "done";
        else this.out += c;
      } else if (this.state === "esc") {
        const map: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", '"': '"', "\\": "\\", "/": "/" };
        if (c === "u") {
          this.state = "uni";
          this.hex = "";
        } else {
          this.out += map[c] ?? c;
          this.state = "str";
        }
      } else if (this.state === "uni") {
        this.hex += c;
        if (this.hex.length === 4) {
          this.out += String.fromCharCode(parseInt(this.hex, 16));
          this.state = "str";
        }
      }
    }
    return this.out;
  }

  get complete(): boolean {
    return this.state === "done";
  }
}

/** Read an OpenAI-style server-sent-events body and yield each content delta. */
export async function* readChatDeltas(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") return;
      try {
        const json = JSON.parse(payload) as { choices?: { delta?: { content?: string } }[] };
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch {
        // Ignore keep-alive comments and malformed lines.
      }
    }
  }
}

/** Read an NDJSON body (the browser side of /api/suggest) and yield each event. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) yield JSON.parse(line) as StreamEvent;
    }
  }
  if (buf.trim()) yield JSON.parse(buf) as StreamEvent;
}
