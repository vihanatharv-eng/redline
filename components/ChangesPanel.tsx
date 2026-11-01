"use client";

import { ruleById } from "@/lib/brand-rules.ts";
import type { Hunk } from "@/lib/types";

type Props = {
  hunks: Hunk[];
  activeId: string | null;
  onAccept: (id: string) => void;
  onReject: (id: string) => void;
  onAcceptAll: () => void;
  onRejectAll: () => void;
  onActivate: (id: string) => void;
};

export function RuleChip({ ruleId }: { ruleId: string | null }) {
  const rule = ruleById(ruleId);
  return (
    <span className="rounded bg-[#eeedff] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#4436d9]">
      {rule ? `${rule.id} · ${rule.title}` : "Instruction"}
    </span>
  );
}

export default function ChangesPanel({
  hunks,
  activeId,
  onAccept,
  onReject,
  onAcceptAll,
  onRejectAll,
  onActivate,
}: Props) {
  const sorted = [...hunks].sort((a, b) => a.from - b.from);

  return (
    <section className="rounded-xl border border-stone-200 bg-white p-4" aria-label="Pending changes">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          Pending changes <span className="text-stone-400">({sorted.length})</span>
        </h2>
        {sorted.length > 0 && (
          <div className="flex gap-1.5">
            <button
              onClick={onAcceptAll}
              className="rounded-md bg-stone-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-stone-700"
            >
              Accept all
            </button>
            <button
              onClick={onRejectAll}
              className="rounded-md border border-stone-300 px-2.5 py-1 text-xs font-medium hover:bg-stone-100"
            >
              Reject all
            </button>
          </div>
        )}
      </div>

      {sorted.length === 0 ? (
        <p className="mt-3 text-sm text-stone-500">No suggestions yet. Ask for a rewrite to see changes here.</p>
      ) : (
        <ol className="mt-3 space-y-2 lg:max-h-[52vh] lg:overflow-y-auto lg:pr-1">
          {sorted.map((h) => (
            <li
              key={h.id}
              data-testid="change-item"
              onClick={() => onActivate(h.id)}
              className={`cursor-pointer rounded-lg border p-2.5 text-sm transition ${
                h.id === activeId ? "border-[#5b4dff] bg-[#f7f6ff]" : "border-stone-200 hover:border-stone-300"
              }`}
            >
              <div className="flex flex-wrap items-baseline gap-x-1.5">
                {h.deleteText && <span className="rl-del px-0.5">{h.deleteText}</span>}
                {h.deleteText && h.insertText && <span className="text-stone-400">→</span>}
                {h.insertText && <span className="rl-ins">{h.insertText}</span>}
                {!h.insertText && <span className="text-xs text-stone-500">(removed)</span>}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <RuleChip ruleId={h.ruleId} />
                <span className="text-xs text-stone-600">{h.reason}</span>
              </div>
              <div className="mt-2 flex gap-1.5">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onAccept(h.id);
                  }}
                  className="rounded-md bg-[#0e6a37] px-2 py-0.5 text-xs font-medium text-white hover:bg-[#0b552c]"
                >
                  Accept
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onReject(h.id);
                  }}
                  className="rounded-md border border-stone-300 px-2 py-0.5 text-xs font-medium hover:bg-stone-100"
                >
                  Reject
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
