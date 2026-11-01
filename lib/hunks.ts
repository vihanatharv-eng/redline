import { diffWords } from "diff";
import type { Hunk, ModelChange } from "./types";

type RawHunk = { start: number; end: number; del: string; ins: string };

/**
 * Keep the passage's own leading/trailing whitespace and collapse any line
 * breaks the model added, so the rewrite lines up with the original text.
 */
export function normalizeRewrite(original: string, rewrite: string): string {
  const lead = original.match(/^\s*/)?.[0] ?? "";
  const trail = original.match(/\s*$/)?.[0] ?? "";
  const body = rewrite.replace(/\s*\n+\s*/g, " ").trim();
  return lead + body + trail;
}

/** Word-level diff of `original` vs `rewrite`, grouped into replace/insert/delete runs. */
export function diffToRawHunks(original: string, rewrite: string): RawHunk[] {
  const parts = diffWords(original, rewrite);
  const raw: RawHunk[] = [];
  let offset = 0;
  let pending: RawHunk | null = null;

  const flush = () => {
    if (pending && (pending.del || pending.ins)) raw.push(pending);
    pending = null;
  };

  for (const part of parts) {
    if (part.removed) {
      pending ??= { start: offset, end: offset, del: "", ins: "" };
      pending.del += part.value;
      offset += part.value.length;
      pending.end = offset;
    } else if (part.added) {
      pending ??= { start: offset, end: offset, del: "", ins: "" };
      pending.ins += part.value;
    } else {
      flush();
      offset += part.value.length;
    }
  }
  flush();

  // Merge runs separated only by whitespace ("very easy" -> "easy" reads as one change, not two).
  const merged: RawHunk[] = [];
  for (const h of raw) {
    const prev = merged[merged.length - 1];
    if (prev) {
      const gap = original.slice(prev.end, h.start);
      if (/^\s*$/.test(gap)) {
        prev.del = prev.del + gap + h.del;
        prev.ins = prev.ins + gap + h.ins;
        prev.end = h.end;
        continue;
      }
    }
    merged.push({ ...h });
  }

  // Trim whitespace both sides share, so a hunk never "replaces" a space with the same space.
  return merged
    .map((h) => trimSharedWhitespace(h))
    .filter((h) => h.del !== h.ins);
}

function trimSharedWhitespace(h: RawHunk): RawHunk {
  let { start, end, del, ins } = h;
  while (del.length && ins.length && /\s/.test(del[0]) && del[0] === ins[0]) {
    del = del.slice(1);
    ins = ins.slice(1);
    start += 1;
  }
  while (
    del.length &&
    ins.length &&
    /\s/.test(del[del.length - 1]) &&
    del[del.length - 1] === ins[ins.length - 1]
  ) {
    del = del.slice(0, -1);
    ins = ins.slice(0, -1);
    end -= 1;
  }
  return { start, end, del, ins };
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Pick the model's explanation that best matches this hunk. */
function matchChange(h: RawHunk, changes: ModelChange[]): ModelChange | undefined {
  const del = norm(h.del);
  const ins = norm(h.ins);
  let best: { c: ModelChange; score: number } | undefined;

  for (const c of changes) {
    const before = norm(c.before);
    const after = norm(c.after);
    let score = 0;
    if (before && before === del) score = Math.max(score, 4);
    if (after && after === ins && ins) score = Math.max(score, 3);
    if (before.length >= 3 && del.length >= 3 && (before.includes(del) || del.includes(before)))
      score = Math.max(score, 2);
    if (after.length >= 3 && ins.length >= 3 && (after.includes(ins) || ins.includes(after)))
      score = Math.max(score, 1);
    if (score > 0 && (!best || score > best.score)) best = { c, score };
  }
  return best?.c;
}

let counter = 0;

/**
 * Turn a rewrite of the text that starts at document position `base`
 * into hunks with document positions. Assumes the text came from a single
 * textblock read with a one-character leaf text, so offsets map 1:1 to positions.
 */
export function computeHunks(
  original: string,
  rewrite: string,
  base: number,
  changes: ModelChange[],
  fallbackReason: string,
): Hunk[] {
  const aligned = normalizeRewrite(original, rewrite);
  return diffToRawHunks(original, aligned).map((h) => {
    const change = matchChange(h, changes);
    counter += 1;
    return {
      id: `h${counter}`,
      from: base + h.start,
      to: base + h.end,
      deleteText: h.del,
      insertText: h.ins,
      ruleId: change?.ruleId ?? null,
      reason: change?.reason || fallbackReason,
    };
  });
}

/**
 * Changes visible so far while the rewrite is still streaming in.
 * The partial rewrite only covers the start of the passage, so we keep only the
 * changes that sit before the last stretch both texts agree on; everything after
 * that is still being written. `coveredTo` is the document position the preview reaches.
 */
export function previewHunks(
  original: string,
  partial: string,
  base: number,
): { hunks: Hunk[]; coveredTo: number } {
  const lead = original.match(/^\s*/)?.[0] ?? "";
  let body = partial.replace(/\s*\n+\s*/g, " ").trimStart();
  // The last word may still be half-written; leave it out until the next chunk.
  const lastSpace = body.search(/\s\S*$/);
  body = lastSpace >= 0 ? body.slice(0, lastSpace + 1) : "";
  const candidate = lead + body;

  let offset = 0;
  let covered = 0;
  for (const part of diffWords(original, candidate)) {
    if (part.added) continue;
    offset += part.value.length;
    if (!part.removed && part.value.trim()) covered = offset;
  }

  const hunks = diffToRawHunks(original, candidate)
    .filter((h) => h.start < covered && h.end <= covered)
    .map((h, i) => ({
      id: `p${i}`,
      from: base + h.start,
      to: base + h.end,
      deleteText: h.del,
      insertText: h.ins,
      ruleId: null,
      reason: "",
    }));
  return { hunks, coveredTo: base + covered };
}

/** Apply hunks to a plain string (used by tests and as a sanity check). */
export function applyHunksToText(original: string, base: number, hunks: Hunk[]): string {
  let out = original;
  for (const h of [...hunks].sort((a, b) => b.from - a.from)) {
    out = out.slice(0, h.from - base) + h.insertText + out.slice(h.to - base);
  }
  return out;
}
