"use client";

import { useEffect, useState } from "react";
import type { SearchResponse } from "../types/search";
import ResultCard from "./ResultCard";
import EmptyState from "./EmptyState";

const PAGE = 10;

function ago(ts: number) {
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 1 ? "just now" : `${m} min ago`;
}

interface Props {
  data: SearchResponse;
  onRefresh: () => void;
  busy: boolean;
}

export default function SearchResults({ data, onRefresh, busy }: Props) {
  const [filter, setFilter] = useState("All");
  const [count, setCount] = useState(PAGE);

  useEffect(() => {
    setFilter("All");
    setCount(PAGE);
  }, [data]);

  if (data.results.length === 0) return <EmptyState keyword={data.keyword} />;
  const m = data.meta;

  const types = Array.from(new Set(data.results.map((r) => r.type)));
  const filtered = data.results.filter((r) => filter === "All" || r.type === filter);
  const shown = filtered.slice(0, count);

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
            {data.results.length} ranked{m.source !== "demo" ? ` from ${m.found} found` : ""}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              m.source === "cached" ? "bg-sky-100 text-sky-800" : m.source === "live" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
            }`}
          >
            {m.source === "cached" ? `Cached · ${ago(m.cachedAt ?? Date.now())}` : m.source === "live" ? "Live" : "Demo"}
          </span>
          <span>{(m.durationMs / 1000).toFixed(1)}s</span>
          {m.source !== "demo" && (
            <button
              onClick={onRefresh}
              disabled={busy}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50"
            >
              Refresh results
            </button>
          )}
        </div>
      )}

      {types.length > 1 && (
        <div className="mb-5 flex flex-wrap gap-2">
          {["All", ...types].map((t) => {
            const n = t === "All" ? data.results.length : data.results.filter((r) => r.type === t).length;
            const active = filter === t;
            return (
              <button
                key={t}
                onClick={() => {
                  setFilter(t);
                  setCount(PAGE);
                }}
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

      <ol className="space-y-3">
        {shown.map((r) => (
          <ResultCard key={r.url} result={r} />
        ))}
      </ol>

      {filtered.length > count && (
        <button
          onClick={() => setCount((c) => c + PAGE)}
          className="mt-5 w-full rounded-xl border border-slate-200 bg-white py-3 text-sm font-medium text-slate-700 hover:border-indigo-300 hover:text-indigo-700"
        >
          Show more ({filtered.length - count} remaining)
        </button>
      )}
    </section>
  );
}