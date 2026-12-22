"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Navbar from "../components/Navbar";

// ---------- types (what /api/interval returns) ----------
interface TopItem { rank: number; url: string; type: string; description: string; score: number }
interface RunItem extends TopItem { isNew: boolean }
interface RunKeyword { keyword: string; ok: boolean; error?: string; provider?: string; found?: number; top: RunItem[]; entered: number }
interface RunRecord { index: number; plannedAt: number; ranAt: number; tries: number; keywords: RunKeyword[] }
interface BestItem extends TopItem { seen: number }
interface Camp {
  id: string;
  createdAt: number;
  keywords: string[];
  durationKey: "24h" | "1w" | "2w";
  durationMs: number;
  searches: number;
  gapMs: number;
  startAt: number;
  endAt: number;
  status: "active" | "completed" | "stopped";
  nextIndex: number;
  retryAt?: number;
  skipped: number;
  lastError?: string;
  runs: RunRecord[];
  best: { keyword: string; results: BestItem[] }[];
  completedBest: boolean;
}

const DURATIONS = [
  { key: "24h", label: "24 hours", ms: 24 * 3_600_000 },
  { key: "1w", label: "1 week", ms: 7 * 24 * 3_600_000 },
  { key: "2w", label: "2 weeks", ms: 14 * 24 * 3_600_000 },
] as const;
const COUNTS = [4, 5, 10];
const MAX_KEYWORDS = 5;
const CREDITS_PER_SEARCH = 5;

const fmt = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function span(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p2 = (n: number) => String(n).padStart(2, "0");
  return d > 0 ? `${d}d ${p2(h)}h ${p2(m)}m` : `${p2(h)}:${p2(m)}:${p2(sec)}`;
}

// the next time the clock shows hh:mm (today if still ahead, otherwise tomorrow)
function nextOccurrence(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setHours(h || 0, m || 0, 0, 0);
  if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
  return d.getTime();
}

// Date.now() is only read after the page is on screen (the clock ticks every second)
function useNow(offset: number) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now() + offset);
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [offset]);
  return now;
}

const typeColor = "bg-slate-100 text-slate-600";

function ResultRow({ r, badge }: { r: TopItem; badge?: React.ReactNode }) {
  return (
    <li className="flex gap-3 rounded-xl border border-slate-100 bg-white p-3">
      <div className="flex h-8 w-8 shrink-0 flex-col items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-700">
        {r.rank}
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-0.5 flex flex-wrap items-center gap-2 text-xs">
          <span className={`rounded px-1.5 py-0.5 ${typeColor}`}>{r.type}</span>
          <span className="font-medium text-slate-700">Rank {r.rank}/10</span>
          <span className="text-slate-500">Score {r.score.toFixed(1)}/10</span>
          {badge}
        </div>
        <a href={r.url} target="_blank" rel="noopener noreferrer" className="block truncate text-sm font-medium text-indigo-700 hover:underline">
          {r.url}
        </a>
        <p className="text-sm text-slate-600">{r.description}</p>
      </div>
    </li>
  );
}

function Campaign({ c, now, onStop, onDelete }: { c: Camp; now: number; onStop: () => void; onDelete: () => void }) {
  const done = c.runs.length;
  const waiting = c.status === "active" && now > 0 && now < c.startAt;
  const slotAt = c.retryAt ?? c.startAt + c.nextIndex * c.gapMs;
  const pct = Math.min(100, Math.round(((done + c.skipped) / c.searches) * 100));
  const label =
    c.status === "completed" ? "Completed" : c.status === "stopped" ? "Stopped" : waiting ? "Waiting to start" : "Running";
  const tone =
    c.status === "completed" ? "bg-emerald-50 text-emerald-700" : c.status === "stopped" ? "bg-slate-100 text-slate-600" : "bg-indigo-50 text-indigo-700";

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{label}</span>
            <span className="text-sm text-slate-500">
              {DURATIONS.find((d) => d.key === c.durationKey)?.label} · {c.searches} searches · every {span(c.gapMs).replace(/^0?(\d+):(\d+):\d+$/, "$1h $2m")}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {c.keywords.map((k) => (
              <span key={k} className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700">{k}</span>
            ))}
          </div>
        </div>
        <div className="flex gap-2">
          {c.status === "active" && (
            <button onClick={onStop} className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-amber-300 hover:text-amber-700">
              Stop
            </button>
          )}
          <button
            onClick={() => window.confirm("Delete this interval and all its results?") && onDelete()}
            className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-500 hover:border-red-300 hover:text-red-600"
          >
            Delete
          </button>
        </div>
      </div>

      {/* timer */}
      {now > 0 && (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Info
            title={waiting ? "Timer starts in" : c.status === "active" ? (c.nextIndex < c.searches ? "Next search in" : "All searches done") : "Interval"}
            value={
              waiting
                ? span(c.startAt - now)
                : c.status === "active"
                ? c.nextIndex < c.searches
                  ? now >= slotAt ? "running now..." : span(slotAt - now)
                  : "waiting for the end"
                : c.status === "completed" ? "finished" : "stopped"
            }
            sub={c.status === "active" && c.nextIndex < c.searches ? fmt(slotAt) : undefined}
          />
          <Info title="Interval ends in" value={c.status === "active" ? span(c.endAt - now) : "-"} sub={fmt(c.endAt)} />
          <Info title="Searches done" value={`${done} of ${c.searches}`} sub={c.skipped ? `${c.skipped} skipped (server was off)` : `started ${fmt(c.startAt)}`} />
        </div>
      )}
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${pct}%` }} />
      </div>
      {c.lastError && c.status === "active" && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Last search problem: {c.lastError}{c.retryAt ? " It will be tried again soon." : ""}</p>
      )}

      {/* best results */}
      <h3 className="mt-6 text-lg font-semibold text-slate-900">
        {c.completedBest ? "Final best results" : c.status === "stopped" ? "Best results when stopped" : "Best results so far"}
      </h3>
      {done === 0 ? (
        <p className="mt-2 text-sm text-slate-500">Results appear here after the first search.</p>
      ) : (
        c.best.map((kb) => (
          <div key={kb.keyword} className="mt-4">
            <h4 className="mb-2 text-sm font-semibold text-slate-700">“{kb.keyword}”</h4>
            {kb.results.length === 0 ? (
              <p className="text-sm text-slate-500">No results yet.</p>
            ) : (
              <ul className="space-y-2">
                {kb.results.map((r) => (
                  <ResultRow key={r.url} r={r} badge={<span className="text-slate-400">in {r.seen}/{done} searches</span>} />
                ))}
              </ul>
            )}
          </div>
        ))
      )}

      {/* what each search found */}
      {done > 0 && (
        <details className="mt-6 rounded-xl border border-slate-200 px-4 py-2">
          <summary className="cursor-pointer text-sm font-semibold text-slate-700">Result of each search ({done})</summary>
          <div className="mt-3 space-y-5">
            {[...c.runs].reverse().map((run) => (
              <div key={run.index}>
                <p className="text-sm font-semibold text-slate-800">
                  Search {run.index + 1} of {c.searches} <span className="font-normal text-slate-500">· displayed {fmt(run.ranAt)}</span>
                </p>
                {run.keywords.map((k) => (
                  <div key={k.keyword} className="mt-2">
                    <p className="text-xs text-slate-500">
                      “{k.keyword}” {k.ok ? `· ${k.provider ?? ""} · ${run.index === 0 ? "first results" : `${k.entered} new in the best 10`}` : `· failed: ${k.error}`}
                    </p>
                    {k.ok && (
                      <ul className="mt-1 space-y-1.5">
                        {k.top.map((r) => (
                          <ResultRow key={r.url} r={r} badge={r.isNew ? <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">new</span> : undefined} />
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

function Info({ title, value, sub }: { title: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-4 py-3">
      <p className="text-xs text-slate-500">{title}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">{value}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

export default function IntervalPage() {
  const [camps, setCamps] = useState<Camp[] | null>(null);
  const [offset, setOffset] = useState(0); // server clock minus browser clock
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // form
  const [time, setTime] = useState("08:00");
  const [startNow, setStartNow] = useState(false);
  const [duration, setDuration] = useState<"24h" | "1w" | "2w">("24h");
  const [searches, setSearches] = useState(4);
  const [keywords, setKeywords] = useState<string[]>([]);
  const [draft, setDraft] = useState("");

  const now = useNow(offset);

  const call = useCallback(async (payload: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/interval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? "Request failed.");
      setCamps(json.campaigns as Camp[]);
      setOffset(Number(json.now) - Date.now());
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    call({ action: "list" });
    const t = setInterval(() => call({ action: "list" }), 10_000); // new search results appear without reloading
    return () => clearInterval(t);
  }, [call]);

  function addKeyword(raw: string) {
    const next = [...keywords];
    for (const part of raw.split(",")) {
      const k = part.trim().replace(/\s+/g, " ");
      if (k.length < 2 || next.length >= MAX_KEYWORDS) continue;
      if (next.some((x) => x.toLowerCase() === k.toLowerCase())) continue;
      next.push(k);
    }
    setKeywords(next);
    setDraft("");
    return next;
  }

  async function start() {
    const list = draft.trim() ? addKeyword(draft) : keywords;
    if (list.length === 0) {
      setError("Add at least one keyword.");
      return;
    }
    const ok = await call({
      action: "create",
      keywords: list,
      duration,
      searches,
      startNow,
      startAt: startNow ? undefined : nextOccurrence(time),
    });
    if (ok) setKeywords([]);
  }

  // preview of the planned times
  const dur = DURATIONS.find((d) => d.key === duration)!;
  const gap = dur.ms / searches;
  const previewStart = now > 0 ? (startNow ? now : nextOccurrence(time)) : 0;
  const slots = previewStart ? Array.from({ length: searches }, (_, i) => previewStart + i * gap) : [];
  const credits = searches * Math.max(1, keywords.length) * CREDITS_PER_SEARCH;

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <Navbar />
      <main className="mx-auto max-w-4xl px-4 pb-24 pt-10">
        <Link href="/" className="text-sm text-slate-500 hover:text-indigo-700">← Back to search</Link>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-900">Interval Search</h1>
        <p className="mt-2 max-w-2xl text-slate-600">
          Pick a start time, how long the interval lasts and how many searches to run in it. Each search is ranked and compared with what is already
          held; only the highest ranked results are kept. When the interval ends you get the best 10 for every keyword.
        </p>

        {error && <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

        {/* set-up form */}
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="text-sm font-medium text-slate-700">
              Start time
              <input
                type="time"
                value={time}
                disabled={startNow}
                onChange={(e) => setTime(e.target.value || "08:00")}
                className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 disabled:opacity-50"
              />
              <span className="mt-1 flex items-center gap-2 text-xs font-normal text-slate-500">
                <input type="checkbox" checked={startNow} onChange={(e) => setStartNow(e.target.checked)} /> Start immediately
              </span>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Interval
              <select value={duration} onChange={(e) => setDuration(e.target.value as typeof duration)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900">
                {DURATIONS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Searches in the interval
              <select value={searches} onChange={(e) => setSearches(Number(e.target.value))} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900">
                {COUNTS.map((n) => <option key={n} value={n}>{n} searches</option>)}
              </select>
            </label>
          </div>

          <div className="mt-4">
            <p className="text-sm font-medium text-slate-700">Keywords <span className="font-normal text-slate-400">(add one by one, up to {MAX_KEYWORDS})</span></p>
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 p-2">
              {keywords.map((k) => (
                <span key={k} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-3 py-1 text-sm text-indigo-700">
                  {k}
                  <button type="button" onClick={() => setKeywords(keywords.filter((x) => x !== k))} aria-label={`Remove ${k}`} className="text-indigo-400 hover:text-indigo-700">×</button>
                </span>
              ))}
              {keywords.length < MAX_KEYWORDS && (
                <>
                  <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addKeyword(draft);
                      }
                    }}
                    maxLength={100}
                    placeholder="Type a keyword, press Enter"
                    className="min-w-[12rem] flex-1 bg-transparent px-1 py-1 text-sm outline-none"
                    aria-label="Add a keyword"
                  />
                  <button type="button" onClick={() => addKeyword(draft)} className="rounded-lg bg-slate-100 px-3 py-1 text-sm text-slate-700 hover:bg-slate-200">Add</button>
                </>
              )}
            </div>
          </div>

          {slots.length > 0 && (
            <div className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
              <p>
                A search every <b>{gap >= 86_400_000 ? `${(gap / 86_400_000).toFixed(gap % 86_400_000 ? 1 : 0)} days` : `${(gap / 3_600_000).toFixed(gap % 3_600_000 ? 1 : 0)} hours`}</b>.
                The interval ends <b>{fmt(previewStart + dur.ms)}</b>.
              </p>
              <p className="mt-1 text-slate-600">Searches run at: {slots.map(fmt).join(" · ")}</p>
              <p className="mt-1 text-slate-500">
                About {credits} search credits ({searches} searches × {Math.max(1, keywords.length)} keyword{keywords.length > 1 ? "s" : ""} × {CREDITS_PER_SEARCH}) and {searches * Math.max(1, keywords.length)} Groq calls.
              </p>
            </div>
          )}

          <button
            onClick={start}
            disabled={busy}
            className="mt-4 rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
          >
            Start searching
          </button>
          <p className="mt-2 text-xs text-slate-500">The timer runs on the server, so you can close this page. Keep the server running until the interval ends.</p>
        </section>

        {/* intervals */}
        <div className="mt-8 space-y-5">
          {camps === null && !error && <p className="text-slate-500">Loading...</p>}
          {camps?.length === 0 && <p className="text-slate-500">No interval searches yet.</p>}
          {camps?.map((c) => (
            <Campaign
              key={c.id}
              c={c}
              now={now}
              onStop={() => call({ action: "stop", id: c.id })}
              onDelete={() => call({ action: "delete", id: c.id })}
            />
          ))}
        </div>
      </main>
    </div>
  );
}
