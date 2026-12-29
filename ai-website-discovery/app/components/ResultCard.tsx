import type { PublicResult } from "../types/search";

const tone = (s: number) =>
  s >= 4 ? { card: "border-emerald-200 bg-emerald-50/60", badge: "bg-emerald-100 text-emerald-800", label: "Excellent" } :
  s >= 3 ? { card: "border-sky-200 bg-sky-50/60", badge: "bg-sky-100 text-sky-800", label: "Good" } :
  s >= 2 ? { card: "border-amber-200 bg-amber-50/60", badge: "bg-amber-100 text-amber-800", label: "Fair" } :
  { card: "border-slate-200 bg-slate-50", badge: "bg-slate-200 text-slate-700", label: "Low" };

// any letter outside the Latin alphabet (Korean, Chinese, Arabic, Hindi...)
const foreign = /(?!\p{Script=Latin})\p{L}/u;

export default function ResultCard({ result }: { result: PublicResult }) {
  const score = result.score ?? 0;
  const t = tone(score);
  const link = result.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  const title = result.title?.trim();
  const heading = title && !foreign.test(title) ? title : link;

  return (
    <li className={`rounded-2xl border p-5 shadow-sm transition hover:shadow-md ${t.card}`}>
      <div className="flex items-start gap-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-sm font-semibold text-slate-600 shadow-sm">
          {result.rank}
        </span>
        <div className="min-w-0 flex-1">
          <a href={result.url} target="_blank" rel="noopener noreferrer" className="block break-words text-lg font-semibold leading-snug text-slate-900 hover:text-indigo-700 hover:underline">
            {heading}
          </a>
          <p className="mt-1 truncate text-xs text-slate-500">
            {new URL(result.url).hostname.replace(/^www\./, "")} · {result.type}
            {result.date && ` · ${new Date(result.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`}
          </p>
        </div>
        <span className={`shrink-0 rounded-lg px-3 py-1 text-center text-sm font-bold ${t.badge}`}>
          {score.toFixed(1)}/5
          <span className="block text-[11px] font-medium">{t.label}</span>
        </span>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">{result.description}</p>
      {!!result.matched?.length && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white pt-3">
          <span className="text-xs font-medium text-slate-500">Matched {result.matched.length}:</span>
          {result.matched.map((k) => (
            <span key={k} className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs text-slate-700">{k}</span>
          ))}
        </div>
      )}
    </li>
  );
}