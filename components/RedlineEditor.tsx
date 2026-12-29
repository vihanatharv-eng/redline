"use client";

import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useCallback, useEffect, useRef, useState } from "react";
import { AiSuggestions, getRedlineState, LEAF } from "@/extensions/ai-suggestions";
import { SAMPLE_CONTENT, ruleById } from "@/lib/brand-rules.ts";
import { computeHunks, previewHunks } from "@/lib/hunks.ts";
import { readEvents } from "@/lib/stream.ts";
import type { Hunk, SuggestAction, SuggestResponse } from "@/lib/types";
import ChangesPanel, { RuleChip } from "./ChangesPanel";
import RulesPanel from "./RulesPanel";

type Status = { kind: "info" | "error"; text: string } | { kind: "review"; notice?: string } | null;
type Hover = { hunk: Hunk; left: number; top: number } | null;

const FALLBACK_REASON: Record<SuggestAction, (steer: string) => string> = {
  "on-brand": () => "Brand fix",
  shorten: () => "Shorter",
  steer: (s) => `Steer: "${s}"`,
};

// Keep editor options at module level. TipTap compares options on every render and
// calls setOptions when they differ; a fresh object each render would make ProseMirror
// re-sync the DOM selection mid-click (e.g. when the hover card appears) and swallow the click.
const EDITOR_OPTIONS = {
  extensions: [StarterKit, AiSuggestions],
  content: SAMPLE_CONTENT,
  immediatelyRender: false,
  editorProps: {
    attributes: { class: "focus:outline-none", "aria-label": "Document editor", spellcheck: "false" },
  },
};

export default function RedlineEditor() {
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [steer, setSteer] = useState("");
  const [mode, setMode] = useState<{ mode: SuggestResponse["mode"]; model?: string } | null>(null);
  const [hover, setHover] = useState<Hover>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const editor = useEditor(EDITOR_OPTIONS);

  const redline = useEditorState({
    editor,
    selector: ({ editor: e }) => (e ? getRedlineState(e.state) : null),
  });
  const hunks = redline?.hunks ?? [];
  const activeId = redline?.activeId ?? null;
  const previewCount = redline?.preview?.hunks.length ?? 0;

  useEffect(() => {
    fetch("/api/suggest")
      .then((r) => r.json())
      .then(setMode)
      .catch(() => setMode({ mode: "mock" }));
  }, []);

  // Tell the user when typing wiped out a suggestion, instead of it silently vanishing.
  // The plugin keeps a running total, so fast typing can't skip past the notice.
  const seenDropped = useRef(0);
  const droppedTotal = redline?.droppedTotal ?? 0;
  useEffect(() => {
    const fresh = droppedTotal - seenDropped.current;
    seenDropped.current = droppedTotal;
    if (fresh > 0) {
      setStatus({
        kind: "info",
        text: `Dropped ${fresh} suggestion${fresh > 1 ? "s" : ""} because you edited those words.`,
      });
    }
  }, [droppedTotal]);

  const suggest = useCallback(
    async (action: SuggestAction) => {
      if (!editor || loading) return;
      const { state } = editor;
      const { from, to, empty, $from, $to } = state.selection;

      if (!$from.sameParent($to) || !$from.parent.isTextblock) {
        setStatus({
          kind: "error",
          text: "Select text inside one paragraph. Multi-paragraph suggestions are a known limit.",
        });
        return;
      }
      const start = empty ? $from.start() : from;
      const end = empty ? $from.end() : to;
      const text = state.doc.textBetween(start, end, undefined, LEAF);
      if (!text.trim()) {
        setStatus({ kind: "error", text: "Click into a paragraph or select some text first." });
        return;
      }
      if (action === "steer" && !steer.trim()) {
        setStatus({ kind: "error", text: 'Type an instruction first, e.g. "warmer, under 20 words".' });
        return;
      }

      if (getRedlineState(state).hunks.length) editor.commands.rejectAllSuggestions();
      editor.commands.setPendingRange({ from: start, to: end });
      setLoading(true);
      setStatus(null);

      // The passage may move (or change) while the AI works. Only use it if its text is intact.
      const intact = () => {
        const range = getRedlineState(editor.state).pending;
        return range && editor.state.doc.textBetween(range.from, range.to, undefined, LEAF) === text ? range : null;
      };

      try {
        const res = await fetch("/api/suggest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, action, instruction: steer, stream: true }),
        });
        if (!res.ok || !res.body) {
          let message = "Request failed.";
          try {
            message = ((await res.json()) as { error?: string }).error || message;
          } catch {}
          throw new Error(message);
        }

        // Show changes as the rewrite streams in; they become reviewable when it finishes.
        let data: SuggestResponse | null = null;
        for await (const event of readEvents(res.body)) {
          if (event.type === "delta") {
            const range = intact();
            if (range) editor.commands.setPreview(previewHunks(text, event.text, range.from));
          } else if (event.type === "done") {
            data = event;
          } else if (event.type === "error") {
            throw new Error(event.error);
          }
        }
        if (!data) throw new Error("The rewrite stopped early. Try again.");

        const live = intact();
        if (!live) {
          editor.commands.setPendingRange(null);
          setStatus({ kind: "error", text: "The text changed while the AI was working. Try again." });
          return;
        }

        const next = computeHunks(text, data.rewrite, live.from, data.changes, FALLBACK_REASON[action](steer));
        if (!next.length) {
          editor.commands.setPendingRange(null);
          setStatus({
            kind: "info",
            text: `${data.notice ? data.notice + " " : ""}No changes needed. This passage already follows the rules.`,
          });
          return;
        }
        editor.chain().setSuggestions(next).focus().run();
        setStatus({ kind: "review", notice: data.notice });
      } catch (err) {
        editor.commands.setPendingRange(null);
        setStatus({ kind: "error", text: err instanceof Error ? err.message : "Something went wrong." });
      } finally {
        setLoading(false);
      }
    },
    [editor, loading, steer],
  );

  const onPointerOver = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-hunk-id]");
    const wrap = wrapRef.current;
    if (!el || !wrap || !editor) return setHover(null);
    const hunk = getRedlineState(editor.state).hunks.find((h) => h.id === el.dataset.hunkId);
    if (!hunk) return setHover(null);
    const r = el.getBoundingClientRect();
    const w = wrap.getBoundingClientRect();
    setHover({ hunk, left: r.left - w.left, top: r.bottom - w.top + 6 });
  };

  const keepSelection = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="rounded-xl border border-stone-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 px-4 py-3">
          <button
            onMouseDown={keepSelection}
            onClick={() => suggest("on-brand")}
            disabled={loading}
            className="rounded-md bg-[#5b4dff] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#4a3cf0] disabled:opacity-50"
          >
            Make on-brand
          </button>
          <button
            onMouseDown={keepSelection}
            onClick={() => suggest("shorten")}
            disabled={loading}
            className="rounded-md border border-stone-300 px-3 py-1.5 text-sm font-medium hover:bg-stone-100 disabled:opacity-50"
          >
            Shorten
          </button>
          <form
            className="flex min-w-[260px] flex-1 items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              suggest("steer");
            }}
          >
            <input
              value={steer}
              onChange={(e) => setSteer(e.target.value)}
              maxLength={200}
              placeholder='Steer it: "warmer, under 20 words"'
              aria-label="Steering instruction"
              className="min-w-0 flex-1 rounded-md border border-stone-300 px-3 py-1.5 text-sm outline-none focus:border-[#5b4dff]"
            />
            <button
              type="submit"
              disabled={loading}
              className="rounded-md border border-stone-300 px-3 py-1.5 text-sm font-medium hover:bg-stone-100 disabled:opacity-50"
            >
              Steer
            </button>
          </form>
          <span
            className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-medium ${
              mode?.mode === "live"
                ? "bg-emerald-50 text-emerald-700"
                : mode?.mode === "recorded"
                  ? "bg-indigo-50 text-indigo-700"
                  : "bg-amber-50 text-amber-700"
            }`}
            title={
              mode?.mode === "live"
                ? `Rewrites come from ${mode.model}`
                : mode?.mode === "recorded"
                  ? `Make on-brand and Shorten replay answers ${mode.model} gave for the sample text. Your own text and instructions use built-in rules.`
                  : "No API key set: rewrites come from built-in rules, not a model"
            }
          >
            {mode === null
              ? "Loading"
              : mode.mode === "live"
                ? `Live · ${mode.model}`
                : mode.mode === "recorded"
                  ? `Recorded AI output · ${mode.model}`
                  : "Mock mode"}
          </span>
        </div>

        <div
          ref={wrapRef}
          className="redline-editor relative px-6 py-6 md:px-10 md:py-8"
          onMouseOver={onPointerOver}
          onMouseLeave={() => setHover(null)}
        >
          <EditorContent editor={editor} />
          {hover && (
            <div
              role="tooltip"
              className="pointer-events-none absolute z-10 w-72 rounded-lg border border-stone-200 bg-white p-3 text-sm shadow-lg"
              style={{ left: Math.max(8, hover.left), top: hover.top }}
            >
              <RuleChip ruleId={hover.hunk.ruleId} />
              <p className="mt-1.5 text-stone-700">{hover.hunk.reason}</p>
              {ruleById(hover.hunk.ruleId) && (
                <p className="mt-1 text-xs text-stone-500">{ruleById(hover.hunk.ruleId)?.detail}</p>
              )}
              <p className="mt-2 text-xs text-stone-400">
                Click into it to select · <kbd>Tab</kbd> accept · <kbd>Esc</kbd> reject
              </p>
            </div>
          )}
        </div>

        <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-t border-stone-200 px-4 py-2.5 text-xs text-stone-500">
          {status?.kind === "review" ? (
            <span role="status" className="text-stone-700">
              {status.notice && <span className="text-amber-700">{status.notice} </span>}
              {hunks.length
                ? `${hunks.length} change${hunks.length > 1 ? "s" : ""} pending. Tab accepts, Esc rejects, ⌘/Ctrl+Z undoes.`
                : "All changes reviewed. ⌘/Ctrl+Z undoes the last accepted one."}
            </span>
          ) : status ? (
            <span role="status" className={status.kind === "error" ? "text-red-700" : "text-stone-700"}>
              {status.text}
            </span>
          ) : loading ? (
            <span role="status">
              Writing suggestions…
              {previewCount > 0 && ` ${previewCount} so far. You can review them when it finishes.`}
            </span>
          ) : (
            <span>
              <kbd>Tab</kbd> accept · <kbd>Esc</kbd> reject · <kbd>⌘/Ctrl</kbd>+<kbd>Z</kbd> undo one change ·{" "}
              <kbd>⌘/Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Enter</kbd> accept all
            </span>
          )}
        </div>
      </div>

      <aside className="space-y-5 lg:sticky lg:top-6">
        <ChangesPanel
          hunks={hunks}
          activeId={activeId}
          onAccept={(id) => editor?.chain().acceptSuggestion(id).focus().run()}
          onReject={(id) => editor?.chain().rejectSuggestion(id).focus().run()}
          onAcceptAll={() => editor?.chain().acceptAllSuggestions().focus().run()}
          onRejectAll={() => editor?.chain().rejectAllSuggestions().focus().run()}
          onActivate={(id) => {
            const h = hunks.find((x) => x.id === id);
            if (h) editor?.chain().focus().setTextSelection(h.from).activateSuggestion(id).scrollIntoView().run();
          }}
        />
        <RulesPanel />
      </aside>
    </div>
  );
}
