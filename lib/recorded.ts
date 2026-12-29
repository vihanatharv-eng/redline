import data from "./recordings.json" with { type: "json" };
import { parseModelReply } from "./prompt.ts";
import type { SuggestAction, SuggestResponse } from "./types";

export type Recordings = {
  model: string;
  recordedAt: string;
  /** The model's raw replies, saved exactly as it wrote them. */
  replies: { action: string; text: string; content: string }[];
};

const recordings = data as Recordings;

export const RECORDED_MODEL = recordings.model;
export const hasRecordings = recordings.replies.length > 0;

export const NOT_RECORDED =
  "There's no recorded AI answer for this text, so the rewrite used the built-in rules.";

/**
 * A real model's saved answer for this exact passage and button, or null.
 * Lets the public demo show real AI output without a live key. Steering is
 * free text, so it can never have a recording.
 */
export function recordedSuggest(text: string, action: SuggestAction): SuggestResponse | null {
  if (action === "steer") return null;
  const hit = recordings.replies.find((r) => r.action === action && r.text === text.trim());
  if (!hit) return null;
  return { ...parseModelReply(hit.content), mode: "recorded", model: recordings.model };
}
