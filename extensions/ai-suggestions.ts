import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Hunk } from "../lib/types";

export type Range = { from: number; to: number };

/** Changes shown while the rewrite is still streaming in. Not reviewable until it finishes. */
export type Preview = { hunks: Hunk[]; coveredTo: number };

export type RedlineState = {
  hunks: Hunk[];
  activeId: string | null;
  /** The passage currently out for a suggestion; mapped through edits while we wait. */
  pending: Range | null;
  /** Running count of hunks dropped because the user edited their words (only ever grows). */
  droppedTotal: number;
  /** Streaming preview of the rewrite in progress. */
  preview: Preview | null;
};

type Meta =
  | { type: "set"; hunks: Hunk[] }
  | { type: "remove"; ids: string[]; accepted: boolean }
  | { type: "clear" }
  | { type: "activate"; id: string | null }
  | { type: "pending"; range: Range | null }
  | { type: "preview"; preview: Preview | null };

export const redlineKey = new PluginKey<RedlineState>("redline");

/** Text read the same way the hunks were computed: one char per inline leaf node. */
export const LEAF = "￼";

/** Does an edit of old range [start, end] touch this hunk? */
function touches(from: number, to: number, start: number, end: number): boolean {
  if (from === to) return start <= from && end >= from; // insertion point
  return start < to && end > from;
}

/**
 * Carry hunks across a document change. Each step's changed range is checked
 * against the hunk before mapping it. A hunk whose words were edited is dropped,
 * and so is any hunk whose text no longer matches what it was computed against.
 */
function mapHunks(hunks: Hunk[], tr: Transaction): { kept: Hunk[]; dropped: number } {
  const kept: Hunk[] = [];
  let dropped = 0;
  for (const h of hunks) {
    let from = h.from;
    let to = h.to;
    let hit = false;
    for (const map of tr.mapping.maps) {
      map.forEach((start, end) => {
        if (touches(from, to, start, end)) hit = true;
      });
      if (hit) break;
      if (from === to) {
        from = to = map.map(from, -1);
      } else {
        from = map.map(from, 1);
        to = map.map(to, -1);
      }
    }
    if (hit || to < from || tr.doc.textBetween(from, to, undefined, LEAF) !== h.deleteText) {
      dropped += 1;
      continue;
    }
    kept.push({ ...h, from, to });
  }
  return { kept, dropped };
}

function applyHunk(tr: Transaction, h: Hunk) {
  if (h.insertText) tr.insertText(h.insertText, h.from, h.to);
  else tr.delete(h.from, h.to);
}

function buildDecorations(state: RedlineState, doc: Parameters<typeof DecorationSet.create>[0]) {
  const decos: Decoration[] = [];
  const preview = state.preview;
  if (state.pending && state.pending.to > state.pending.from) {
    // Shimmer only the part of the passage the streaming rewrite hasn't reached yet.
    const from = Math.min(Math.max(state.pending.from, preview?.coveredTo ?? state.pending.from), state.pending.to);
    if (state.pending.to > from) decos.push(Decoration.inline(from, state.pending.to, { class: "rl-loading" }));
  }
  for (const h of preview?.hunks ?? []) {
    if (h.to > h.from) decos.push(Decoration.inline(h.from, h.to, { class: "rl-del rl-preview" }));
    if (h.insertText) {
      decos.push(
        Decoration.widget(
          h.to,
          () => {
            const span = document.createElement("span");
            span.className = "rl-ins rl-preview";
            span.textContent = h.insertText;
            return span;
          },
          { side: 1, key: `preview:${h.from}:${h.insertText}`, ignoreSelection: true, marks: [] },
        ),
      );
    }
  }
  for (const h of state.hunks) {
    const active = h.id === state.activeId;
    if (h.to > h.from) {
      decos.push(
        Decoration.inline(h.from, h.to, {
          class: `rl-del${active ? " rl-active" : ""}`,
          "data-hunk-id": h.id,
        }),
      );
    }
    if (h.insertText) {
      decos.push(
        Decoration.widget(
          h.to,
          () => {
            const span = document.createElement("span");
            span.className = `rl-ins${active ? " rl-active" : ""}`;
            span.dataset.hunkId = h.id;
            span.textContent = h.insertText;
            return span;
          },
          { side: 1, key: `${h.id}:${active ? 1 : 0}`, ignoreSelection: true, marks: [] },
        ),
      );
    }
  }
  return DecorationSet.create(doc, decos);
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    redline: {
      setSuggestions: (hunks: Hunk[]) => ReturnType;
      setPendingRange: (range: Range | null) => ReturnType;
      /** Show (or clear) the streaming preview. */
      setPreview: (preview: Preview | null) => ReturnType;
      activateSuggestion: (id: string | null) => ReturnType;
      /** Accept one hunk (the active one if no id) as a single undo step. */
      acceptSuggestion: (id?: string) => ReturnType;
      rejectSuggestion: (id?: string) => ReturnType;
      /** Accept every pending hunk as one undo step. */
      acceptAllSuggestions: () => ReturnType;
      rejectAllSuggestions: () => ReturnType;
    };
  }
}

const EMPTY: RedlineState = { hunks: [], activeId: null, pending: null, droppedTotal: 0, preview: null };

export function getRedlineState(state: Parameters<typeof redlineKey.getState>[0]): RedlineState {
  return redlineKey.getState(state) ?? EMPTY;
}

export const AiSuggestions = Extension.create({
  name: "redline",

  addCommands() {
    const pick = (hunks: Hunk[], activeId: string | null, id?: string) =>
      hunks.find((h) => h.id === (id ?? activeId)) ?? (id ? undefined : hunks[0]);

    return {
      setSuggestions:
        (hunks) =>
        ({ tr }) => {
          tr.setMeta(redlineKey, { type: "set", hunks } satisfies Meta);
          return true;
        },
      setPendingRange:
        (range) =>
        ({ tr }) => {
          tr.setMeta(redlineKey, { type: "pending", range } satisfies Meta);
          return true;
        },
      setPreview:
        (preview) =>
        ({ tr }) => {
          tr.setMeta(redlineKey, { type: "preview", preview } satisfies Meta);
          return true;
        },
      activateSuggestion:
        (id) =>
        ({ tr }) => {
          tr.setMeta(redlineKey, { type: "activate", id } satisfies Meta);
          return true;
        },
      acceptSuggestion:
        (id) =>
        ({ state, tr, dispatch }) => {
          const s = getRedlineState(state);
          const h = pick(s.hunks, s.activeId, id);
          if (!h) return false;
          if (dispatch) {
            closeHistory(tr); // start a fresh undo group, so Cmd+Z reverts exactly this change
            applyHunk(tr, h);
            tr.setMeta(redlineKey, { type: "remove", ids: [h.id], accepted: true } satisfies Meta);
          }
          return true;
        },
      rejectSuggestion:
        (id) =>
        ({ state, tr }) => {
          const s = getRedlineState(state);
          const h = pick(s.hunks, s.activeId, id);
          if (!h) return false;
          tr.setMeta(redlineKey, { type: "remove", ids: [h.id], accepted: false } satisfies Meta);
          return true;
        },
      acceptAllSuggestions:
        () =>
        ({ state, tr, dispatch }) => {
          const s = getRedlineState(state);
          if (!s.hunks.length) return false;
          if (dispatch) {
            closeHistory(tr);
            // Right to left, so earlier positions stay valid while we edit.
            for (const h of [...s.hunks].sort((a, b) => b.from - a.from)) applyHunk(tr, h);
            tr.setMeta(redlineKey, {
              type: "remove",
              ids: s.hunks.map((h) => h.id),
              accepted: true,
            } satisfies Meta);
          }
          return true;
        },
      rejectAllSuggestions:
        () =>
        ({ state, tr }) => {
          if (!getRedlineState(state).hunks.length) return false;
          tr.setMeta(redlineKey, { type: "clear" } satisfies Meta);
          return true;
        },
    };
  },

  addKeyboardShortcuts() {
    const has = () => getRedlineState(this.editor.state).hunks.length > 0;
    return {
      Tab: () => (has() ? this.editor.commands.acceptSuggestion() : false),
      Escape: () => (has() ? this.editor.commands.rejectSuggestion() : false),
      "Mod-Shift-Enter": () => (has() ? this.editor.commands.acceptAllSuggestions() : false),
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<RedlineState>({
        key: redlineKey,
        state: {
          init: () => EMPTY,
          apply(tr, value) {
            const meta = tr.getMeta(redlineKey) as Meta | undefined;
            let { hunks, activeId, pending, droppedTotal, preview } = value;

            // Accepted/rejected hunks leave first, so their own edit never counts as a conflict.
            if (meta?.type === "remove") hunks = hunks.filter((h) => !meta.ids.includes(h.id));
            if (meta?.type === "clear") hunks = [];

            if (tr.docChanged) {
              if (hunks.length) {
                const result = mapHunks(hunks, tr);
                hunks = result.kept;
                droppedTotal += result.dropped;
              }
              if (pending) {
                pending = { from: tr.mapping.map(pending.from, 1), to: tr.mapping.map(pending.to, -1) };
              }
              // The next streamed chunk recomputes the preview against the edited text.
              preview = null;
            }

            if (meta?.type === "set") {
              hunks = meta.hunks;
              pending = null;
              preview = null;
              activeId = hunks[0]?.id ?? null;
            }
            if (meta?.type === "pending") {
              pending = meta.range;
              if (!meta.range) preview = null;
            }
            if (meta?.type === "preview") preview = meta.preview;
            if (meta?.type === "activate") activeId = meta.id;

            // Putting the cursor inside a change makes it the active one. Deriving this from the
            // selection (instead of a click handler) avoids racing ProseMirror's own selection read.
            if (!meta && tr.selectionSet) {
              const head = tr.selection.head;
              const hit = hunks.find((h) => head >= h.from && head <= h.to);
              if (hit) activeId = hit.id;
            }

            if (!hunks.some((h) => h.id === activeId)) {
              const sorted = [...hunks].sort((a, b) => a.from - b.from);
              activeId = sorted[0]?.id ?? null;
            }
            return { hunks, activeId, pending, droppedTotal, preview };
          },
        },
        props: {
          decorations(state) {
            return buildDecorations(getRedlineState(state), state.doc);
          },
        },
        // After an accept, close the undo group again so the user's next keystrokes
        // don't get merged into the AI change.
        appendTransaction(trs, _old, newState) {
          const accepted = trs.some((t) => {
            const m = t.getMeta(redlineKey) as Meta | undefined;
            return m?.type === "remove" && m.accepted;
          });
          return accepted ? closeHistory(newState.tr) : null;
        },
      }),
    ];
  },
});
