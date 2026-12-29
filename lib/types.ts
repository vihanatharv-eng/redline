export type BrandRule = {
  id: string;
  title: string;
  detail: string;
};

export type SuggestAction = "on-brand" | "shorten" | "steer";

/** One change as the model (or mock) describes it, in its own words. */
export type ModelChange = {
  ruleId: string | null;
  before: string;
  after: string;
  reason: string;
};

export type SuggestResponse = {
  rewrite: string;
  changes: ModelChange[];
  mode: "live" | "recorded" | "mock";
  model?: string;
  /** Set when the rewrite fell back to the built-in rules (no recording, no credit, daily cap, model error). */
  notice?: string;
};

/**
 * A single reviewable edit, anchored to document positions.
 * `from`/`to` cover the text to delete (equal for a pure insertion);
 * `insertText` is shown as a widget right after `to` until accepted.
 */
export type Hunk = {
  id: string;
  from: number;
  to: number;
  deleteText: string;
  insertText: string;
  ruleId: string | null;
  reason: string;
};
