import type { PublicResult } from "../types/search";

const tone = (s: number) =>
  s >= 4 ? "border-emerald-500 bg-emerald-50" :
  s >= 3 ? "border-sky-500 bg-sky-50" :
  s >= 2 ? "border-amber-500 bg-amber-50" : "border-slate-400 bg-slate-50";

export default function ResultCard({ result }: { result: PublicResult }) {
  const score = result.score ?? 0;
  const title = result.title?.trim() || new URL(result.url).hostname.replace(/^www\./, "");
  return (
    <li className={`rounded-2xl border border-l-8 p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg ${tone(score)}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">#{result.rank} · {result.type}</p>
          <a href={result.url} target="_blank" rel="noopener noreferrer" className="mt-1 block text-lg font-semibold text-indigo-700 hover:underline">
            {title} ↗
          </a>
        </div>
        <span className="shrink-0 rounded-xl bg-white px-3 py-1 text-sm font-bold text-slate-800 shadow">★ {score.toFixed(1)}/5</span>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">{result.description}</p>
      {!!result.matched?.length && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-slate-500">Matched ({result.matched.length}):</span>
          {result.matched.map((k) => (
            <span key={k} className="rounded-full bg-white px-2 py-0.5 text-xs text-indigo-700 shadow-sm">✓ {k}</span>
          ))}
        </div>
      )}
    </li>
  );
}