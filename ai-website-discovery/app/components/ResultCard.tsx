import type { PublicResult } from "../types/search";

const badge: Record<number, string> = {
  1: "bg-amber-100 text-amber-800 ring-1 ring-amber-300",
  2: "bg-slate-200 text-slate-700 ring-1 ring-slate-300",
  3: "bg-orange-100 text-orange-800 ring-1 ring-orange-300",
};

const typeStyle: Record<string, string> = {
  Documentation: "bg-indigo-50 text-indigo-700",
  Encyclopedia: "bg-emerald-50 text-emerald-700",
  Research: "bg-violet-50 text-violet-700",
  PDF: "bg-rose-50 text-rose-700",
  Article: "bg-sky-50 text-sky-700",
  Code: "bg-slate-100 text-slate-700",
  LinkedIn: "bg-blue-50 text-blue-700",
  Video: "bg-red-50 text-red-700",
  Discussion: "bg-teal-50 text-teal-700",
  Package: "bg-fuchsia-50 text-fuchsia-700",
  Website: "bg-amber-50 text-amber-700",
};

export default function ResultCard({ result }: { result: PublicResult }) {
  const top = result.rank <= 3;
  return (
    <li
      className={`flex gap-4 rounded-2xl border bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${
        top ? "border-indigo-200" : "border-slate-200"
      }`}
    >
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
          badge[result.rank] ?? "bg-slate-100 text-slate-600"
        }`}
      >
        {result.rank}
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2">
          <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${typeStyle[result.type] ?? "bg-slate-100 text-slate-600"}`}>
            {result.type}
          </span>
          {result.score !== undefined && (
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
              {result.score.toFixed(2)}/5
            </span>
          )}
        </div>
        <a
          href={result.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex max-w-full items-center gap-1.5 font-medium text-indigo-700 hover:underline"
        >
          <span className="truncate">{result.url}</span>
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </a>
        <p className="mt-1 text-sm leading-relaxed text-slate-600">{result.description}</p>
        {result.matched && result.matched.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {result.matched.map((k) => (
              <span key={k} className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700">
                ✓ {k}
              </span>
            ))}
          </div>
        )}
      </div>
    </li>
  );
}