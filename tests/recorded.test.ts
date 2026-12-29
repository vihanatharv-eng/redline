import assert from "node:assert/strict";
import { test } from "node:test";
import { SAMPLE_CONTENT } from "../lib/brand-rules.ts";
import { recordedSuggest } from "../lib/recorded.ts";

const samples = [...SAMPLE_CONTENT.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => m[1]);

test("every sample paragraph has a recorded answer for both buttons", () => {
  assert.equal(samples.length, 3);
  for (const text of samples) {
    for (const action of ["on-brand", "shorten"] as const) {
      const r = recordedSuggest(text, action);
      assert.ok(r, `no ${action} recording for "${text.slice(0, 40)}"`);
      assert.equal(r.mode, "recorded");
      assert.ok(r.model && r.rewrite.trim());
    }
  }
});

test("anything else has no recording, so it can't pass as AI output", () => {
  assert.equal(recordedSuggest(samples[0] + " One more.", "on-brand"), null);
  assert.equal(recordedSuggest(samples[0], "steer"), null);
});
