import { BRAND, BRAND_RULES } from "@/lib/brand-rules.ts";

export default function RulesPanel() {
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-4">
      <h2 className="text-sm font-semibold">Brand rules</h2>
      <p className="mt-0.5 text-xs text-stone-500">{BRAND.name} · sent to the model with every request</p>
      <ul className="mt-3 space-y-2.5">
        {BRAND_RULES.map((r) => (
          <li key={r.id} className="flex gap-2.5 text-sm">
            <span className="mt-0.5 h-fit shrink-0 rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-stone-600">
              {r.id}
            </span>
            <span>
              <span className="font-medium">{r.title}.</span>{" "}
              <span className="text-stone-600">{r.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
