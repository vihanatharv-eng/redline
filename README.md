# Redline

Review, steer, accept and undo AI edits in a rich-text editor, with every change tied to a brand rule.

![Redline: AI rewrites shown as tracked changes, with the brand rule behind each one](docs/screenshot.png)

The sample brand, Northwind Analytics, is made up.

## What it does

- **Ask.** Select text, or just click into a paragraph. Then pick **Make on-brand** or **Shorten**, or type your own instruction ("warmer, under 20 words") and press **Steer**.
- **Watch it stream.** Changes appear as the model writes them, while the rest of the passage shimmers. They become reviewable as soon as the rewrite finishes.
- **Review.** The rewrite shows up as tracked changes. Deleted words are struck through in red and new words are shown in green. Nothing in the document changes until you accept.
- **See why.** Hover over a change to see the brand rule behind it. The side panel lists every pending change with its rule and reason.
- **Decide.** Accept or reject each change. You can also accept or reject everything at once.
- **Undo.** ⌘/Ctrl+Z undoes exactly one accepted AI change. Accept all also counts as a single undo step.
- **Keep writing.** Pending suggestions stay attached to their words while you type elsewhere. If you edit the words a suggestion covers, only that suggestion is dropped, and the status bar tells you so.

| Key | Action |
| --- | --- |
| `Tab` | Accept the active change (the first one, or the one your cursor is in) |
| `Esc` | Reject the active change |
| `⌘/Ctrl + Shift + Enter` | Accept all |
| `⌘/Ctrl + Z` | Undo one accepted change |

## Run it

```bash
npm install
cp .env.example .env.local   # add LLM_API_KEY for live mode
npm run dev                  # http://localhost:3000
npm test                     # unit tests for the diff and reply-parsing logic
```

Without an API key, the app runs in **mock mode**. Rewrites then come from built-in pattern rules instead of a model, so you can try the whole review flow at no cost.

To use a real model, set `LLM_API_KEY`. Redline talks to any OpenAI-compatible endpoint, and `.env.example` has presets:

| Provider | Model | Cost per rewrite (approx.) | Notes |
| --- | --- | --- | --- |
| OpenAI (default) | `gpt-6-luna`, reasoning off | ~$0.0002 | About 13,000 rewrites per $3 |
| Google Gemini | `gemini-3.1-flash-lite` | Free tier | Free-tier prompts may be used to improve Google's products |
| Ollama (local) | e.g. `qwen2.5:14b` | Free | Runs on your own GPU; local development only |

A rewrite is roughly 450 input and 350 output tokens. If the key runs out of credit, a daily cap is hit or the model errors, the request **falls back to the built-in rules** with a notice, so a public demo never breaks.

## How it works

1. You select a passage inside one paragraph. The client sends its text and the instruction to `/api/suggest`, which adds the brand rules to the prompt.
2. The model returns JSON that matches a schema (structured outputs): the rewrite, plus a list of changes. Each change has a rule id, the exact words it replaced and a short reason.
3. The reply streams. The server pulls the `rewrite` field out of the half-finished JSON as tokens arrive and forwards it to the browser as newline-delimited JSON events. The browser diffs each partial rewrite against the original and shows only the changes in the part already written, so suggestions appear while the model is still working.
4. When the reply is complete, the client diffs the original against the full rewrite word by word. Each changed run becomes a **hunk** with document positions, and each hunk is matched to the model's explanation.
5. A TipTap extension (`extensions/ai-suggestions.ts`) keeps the hunks in ProseMirror plugin state and draws them as **decorations**. Deletions are inline marks; insertions are widgets. The document itself is untouched.
6. Accepting a hunk applies it as one transaction. Rejecting it removes it from plugin state.
7. Every other transaction remaps the hunks through its step maps. Any hunk whose words were edited is dropped.

```
app/api/suggest/route.ts      model call (any OpenAI-compatible API, structured output), caps, fallback
extensions/ai-suggestions.ts  plugin state, decorations, accept/reject/undo, remapping
lib/hunks.ts                  word diff → hunks → document positions; streaming preview
lib/stream.ts                 partial-JSON extractor, SSE and NDJSON readers
lib/prompt.ts                 prompt and defensive reply parsing
lib/mock.ts                   rule-based stand-in for the model
lib/brand-rules.ts            the five rules and the sample copy
components/                   editor, toolbar, hover card, changes panel, rules panel
```

## The hard parts

**Keeping suggestions anchored while the document changes.** Every hunk is mapped through each step of every transaction. Before mapping, the step's changed range is checked against the hunk. Typing right next to a hunk keeps it, while typing inside it drops it. After mapping, the hunk's text is compared with the text it was computed against, so a hunk can never point at the wrong words. The passage waiting for the model is mapped the same way. When the reply arrives, it is applied only if that passage is still intact, even if text above it has moved.

**Showing a rewrite before it exists.** A half-written rewrite looks, to a diff, like the end of the passage was deleted. The preview drops the last (possibly half-written) word, finds the last stretch both texts agree on, and only shows changes before it; the rest of the passage keeps shimmering. Preview marks are a separate layer that review commands ignore, so nothing can be accepted until the final reply arrives.

**Undo that matches what the user did.** Suggestions are decorations, so they never enter the undo history. Each accept starts a fresh history group (`closeHistory`), and an appended transaction closes the group again afterwards. As a result, ⌘Z reverts exactly one AI change and never swallows the typing that follows it.

**Two bugs found while testing, both worth knowing about with TipTap:**

- Activating a change from a click handler raced ProseMirror's own reading of the browser selection. The redraw wrote the old selection back, so the click did nothing. The fix was to derive the active change from the selection inside the plugin.
- TipTap's `useEditor` compares options on every React render and calls `setOptions` when they differ. An inline `editorProps` object is new on every render, so any re-render during a click (like the hover card appearing) re-synced the DOM selection. The fix was to keep editor options at module level.

## Known limits

- Works on one paragraph at a time. Selections that span paragraphs are refused with a message.
- An accepted change takes the formatting at its start, so a change that crosses bold or italic text flattens it.
- The streaming preview has no per-change reasons; those arrive with the final reply.
- Mock mode only knows the rules a pattern can check (R1, R2, R4, R5) and can't follow free-text steering.
- Daily request caps are kept in memory, per server instance. A shared store (e.g. Redis) would make them exact.
- Single user.

## What I'd build next

- Two-person review with Yjs: shared suggestions, plus a record of who accepted what.
- Hunks that are aware of formatting and can span paragraphs.
- Brand rules editable in the UI, with an eval set (passages × rules) that tracks violations fixed and the share of changes users accept.
- An audit log of every accepted change and its rule, for brand governance.

## Deploy

Import the repo in Vercel and set the environment variables from `.env.example` in the project settings (never commit a key). Without a key it deploys in mock mode. Keep the daily caps on for a public link.

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, TipTap 3 / ProseMirror, `diff`.

Built by [Atharv Vihan](https://www.linkedin.com/in/atharvvihan).
