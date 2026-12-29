"use client";

import { useEffect, useRef, useState } from "react";
import type { SearchResponse } from "../types/search";
import ResultCard from "./ResultCard";
import EmptyState from "./EmptyState";
import ReportPanel from "./ReportPanel";

function ago(ts: number) {
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 1 ? "just now" : `${m} min ago`;
}

interface Props {
  data: SearchResponse;
  onRefresh: () => void;
  busy: boolean;
  limit: number; // how many results the person wants to see
  onLimitChange: (n: number) => void;
}

export default function SearchResults({ data, onRefresh, busy, limit, onLimitChange }: Props) {
  const [filter, setFilter] = useState("All");
  const [draft, setDraft] = useState(String(limit)); // what is typed in the box
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    setFilter("All");
  }, [data]);

  useEffect(() => setDraft(String(limit)), [limit]);

  // apply the typed number shortly after typing stops (3 to 50)
  function change(v: string) {
    setDraft(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const n = Math.round(Number(v));
      if (Number.isFinite(n) && n >= 3) onLimitChange(Math.min(50, n));
    }, 600);
  }
  function step(d: number) {
    onLimitChange(Math.min(50, Math.max(3, limit + d)));
  }

  if (data.results.length === 0) return <EmptyState keyword={data.keyword} />;
  const m = data.meta;

  const types = Array.from(new Set(data.results.map((r) => r.type)));
  const shown = data.results.filter((r) => filter === "All" || r.type === filter);

  // what the latest Refresh did
  const refreshed = m?.source === "live" && (m.round ?? 0) > 0;
  const refreshNote = !refreshed
    ? null
    : m?.noNew
    ? "Refresh found nothing new. Your best results were kept."
    : (m?.added ?? 0) > 0
    ? `Refresh #${m?.round}: ${m?.added} new result${m?.added === 1 ? "" : "s"} ranked higher and replaced lower ones.`
    : `Refresh #${m?.round}: the new results ranked lower, so your best results were kept.`;

  const wantsMore = !data.demo && m && data.results.length < limit;

  return (
    <section>
      {data.demo && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Demo mode: these are sample entries, not live search results.
        </div>
      )}
      <h2 className="mb-2 text-lg font-semibold text-slate-900">
        Search: <span className="text-indigo-700">{data.keyword}</span>
      </h2>

      {m && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-slate-500">
          <span>
            {data.results.length} ranked{m.source !== "demo" && m.poolSize ? ` of ${m.poolSize} held` : ""}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              m.source === "cached" ? "bg-sky-100 text-sky-800" : m.source === "live" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
            }`}
          >
            {m.source === "cached" ? `Cached · ${ago(m.cachedAt ?? Date.now())}` : m.source === "live" ? "Live" : "Demo"}
          </span>
          <span>{(m.durationMs / 1000).toFixed(1)}s</span>

          <span className="inline-flex items-center gap-1">
            <span className="text-xs">Results:</span>
            <button
              onClick={() => step(-1)}
              disabled={busy || limit <= 3}
              aria-label="Fewer results"
              className="h-6 w-6 rounded-md border border-slate-200 bg-white text-slate-700 hover:border-indigo-300 disabled:opacity-40"
            >
              −
            </button>
            <input
              type="number"
              min={3}
              max={50}
              value={draft}
              onChange={(e) => change(e.target.value)}
              disabled={busy}
              aria-label="Number of results"
              className="h-6 w-12 rounded-md border border-slate-200 bg-white text-center text-xs text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              onClick={() => step(1)}
              disabled={busy || limit >= 50}
              aria-label="More results"
              className="h-6 w-6 rounded-md border border-slate-200 bg-white text-slate-700 hover:border-indigo-300 disabled:opacity-40"
            >
              +
            </button>
          </span>

          {m.source !== "demo" && (
            <button
              onClick={onRefresh}
              disabled={busy}
              title="Find new results. Only results that rank higher than the current ones are added."
              className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50"
            >
              Refresh results
            </button>
          )}
        </div>
      )}

      {refreshNote && (
        <p className="mb-4 rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-2 text-sm text-indigo-800">{refreshNote}</p>
      )}
      {wantsMore && (
        <p className="mb-4 text-sm text-slate-500">
          Only {data.results.length} good results are available for {limit}. Press Refresh results to look for more.
        </p>
      )}

      {types.length > 1 && (
        <div className="mb-5 flex flex-wrap gap-2">
          {["All", ...types].map((t) => {
            const n = t === "All" ? data.results.length : data.results.filter((r) => r.type === t).length;
            const active = filter === t;
            return (
              <button
                key={t}
                onClick={() => setFilter(t)}
                className={`rounded-full border px-3 py-1 text-sm transition ${
                  active ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-indigo-300"
                }`}
              >
                {t} <span className={active ? "text-indigo-100" : "text-slate-400"}>{n}</span>
              </button>
            );
          })}
        </div>
      )}

      {!data.demo && <ReportPanel key={data.keyword} keyword={data.keyword} results={data.results} />}

      <ol className="space-y-3">
        {shown.map((r) => (
          <ResultCard key={r.url} result={r} />
        ))}
      </ol>
    </section>
  );
}