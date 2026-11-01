import RedlineEditor from "@/components/RedlineEditor";

export default function Home() {
  return (
    <main className="mx-auto max-w-6xl px-5 py-8 md:py-12">
      <header className="mb-6">
        <div className="flex items-baseline gap-3">
          <h1 className="text-2xl font-bold tracking-tight">Redline</h1>
          <span className="text-sm text-stone-500">AI edits you can review, steer, accept and undo</span>
        </div>
        <p className="mt-2 max-w-2xl text-sm text-stone-600">
          Select text (or click into a paragraph) and ask for a rewrite. Each change shows up as a tracked
          change tied to a brand rule, so you decide what stays. The sample brand, Northwind Analytics, is made
          up.
        </p>
      </header>

      <RedlineEditor />

      <footer className="mt-10 text-xs text-stone-500">
        Built by{" "}
        <a className="underline underline-offset-2" href="https://www.linkedin.com/in/atharvvihan">
          Atharv Vihan
        </a>{" "}
        with Next.js and TipTap.
      </footer>
    </main>
  );
}
