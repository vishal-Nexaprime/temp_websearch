"use client";

import { useEffect, useRef, useState } from "react";
import Navbar from "./components/Navbar";
import SearchForm from "./components/SearchForm";
import SearchResults from "./components/SearchResults";
import LoadingState from "./components/LoadingState";
import ErrorState from "./components/ErrorState";
import ScheduleStatus from "./components/ScheduleStatus";
import { useSchedule, getSchedule } from "./lib/useSchedule";
import type { SearchResponse } from "./types/search";

type Status = "idle" | "loading" | "success" | "error";
const HISTORY_KEY = "discoverly:history";
const LIMIT_KEY = "discoverly:limit";
const FOCUS_KEY = "discoverly:focus";
const PURPOSE_KEY = "discoverly:purpose";

export default function Home() {
  const [keyword, setKeyword] = useState("");
  const [lastKeyword, setLastKeyword] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState("");
  const [demo, setDemo] = useState(false);
  const [limit, setLimit] = useState(10); // how many results to show (3-50)
  const [history, setHistory] = useState<string[]>([]);
  const [focus, setFocus] = useState<string[]>([]); // focus keywords, e.g. "new versions"
  const [purpose, setPurpose] = useState(""); // e.g. "LinkedIn post"
  const [cooldown, setCooldown] = useState(0);
  const [switchLabel, setSwitchLabel] = useState("Switch source");
  const [switching, setSwitching] = useState(false);
  const busy = useRef(false); // blocks duplicate submissions while a request runs

  // scheduled (interval) search
  const { job, send } = useSchedule();
  const running = !!job && !job.finished;
  const mailPending = job?.mail?.status === "pending";
  const scheduled: SearchResponse | null = job?.finished
    ? { keyword: job.topic, results: job.results.slice(0, limit) }
    : null;
  const shown = data ?? (status === "idle" ? scheduled : null);

  useEffect(() => {
    try {
      setHistory(JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]"));
      const saved = Number(localStorage.getItem(LIMIT_KEY));
      if (Number.isFinite(saved) && saved >= 3 && saved <= 50) setLimit(saved);
      const f = JSON.parse(localStorage.getItem(FOCUS_KEY) ?? "[]");
      if (Array.isArray(f)) setFocus(f.filter((x) => typeof x === "string").slice(0, 15));
      setPurpose(localStorage.getItem(PURPOSE_KEY) ?? "");
    } catch {}
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  function saveHistory(q: string) {
    const next = [q, ...history.filter((h) => h.toLowerCase() !== q.toLowerCase())].slice(0, 8);
    setHistory(next);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    } catch {}
  }

  // Switch button: the server moves to the next search source (cyclic) and remembers it
  async function switchSource() {
    if (switching) return;
    setSwitching(true);
    try {
      const res = await fetch("/api/credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "next" }),
      });
      const json = await res.json().catch(() => null);
      setSwitchLabel(!res.ok ? "Could not switch" : json?.changed ? "Switched" : "No other source available");
    } catch {
      setSwitchLabel("Could not switch");
    }
    setTimeout(() => {
      setSwitchLabel("Switch source");
      setSwitching(false);
    }, 1500);
  }

  function changeFocus(next: string[]) {
    if (running) send({ action: "keywords", keywords: next }); // used in the next search
    setFocus(next);
    try {
      localStorage.setItem(FOCUS_KEY, JSON.stringify(next));
    } catch {}
  }

  function changePurpose(v: string) {
    setPurpose(v);
    try {
      localStorage.setItem(PURPOSE_KEY, v);
    } catch {}
  }

  function clearHistory() {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {}
  }

  async function runSearch(raw: string, refresh = false, opts?: { limit?: number; keep?: boolean; focus?: string[] }) {
    const q = raw.trim();
    if (busy.current) return;
    if (q.length < 2) {
      setError("Please enter at least 2 characters.");
      setStatus("error");
      return;
    }
    if (cooldown > 0 && !demo) {
      setError(`Rate limit reached. Please wait ${cooldown}s before searching again.`);
      setStatus("error");
      return;
    }

    // interval is on: start a scheduled search instead of an instant one
    const s = getSchedule();
    if (s && !demo) {
      if (running || mailPending) {
        setError(running ? "A scheduled search is already running. Cancel it first." : "The last email is still being sent. Try again shortly.");
        setStatus("error");
        return;
      }
      setData(null);
      setLastKeyword("");
      setStatus("idle");
      const msg = await send({ action: "start", topic: q, keywords: opts?.focus ?? focus, purpose, ...s });
      if (msg) {
        setError(msg);
        setStatus("error");
      }
      return;
    }
    if (job?.finished && !mailPending) send({ action: "cancel" });

    busy.current = true;
    setLastKeyword(q);
    setStatus("loading");
    setError("");
    if (!refresh && !opts?.keep) setData(null);

    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keyword: q, demo, refresh, limit: opts?.limit ?? limit, focus: opts?.focus ?? focus, purpose }),
        signal: AbortSignal.timeout(45_000),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 429) setCooldown(Number(json?.retryAfter) || 30);
        throw new Error(json?.error ?? "Search failed.");
      }
      setData(json as SearchResponse);
      setStatus("success");
      if (!demo) saveHistory(q);
    } catch (e) {
      const name = e instanceof Error ? e.name : "";
      setError(
        name === "TimeoutError"
          ? "The search took too long. Please retry."
          : e instanceof TypeError
          ? "Network problem: could not reach the server. Check your connection."
          : e instanceof Error
          ? e.message
          : "Unexpected error."
      );
      setStatus("error");
    } finally {
      busy.current = false;
    }
  }

  // changing the count re-cuts the held results; it costs no credits while the results are still cached
  function changeLimit(n: number) {
    setLimit(n);
    try {
      localStorage.setItem(LIMIT_KEY, String(n));
    } catch {}
    if (lastKeyword && data) runSearch(lastKeyword, false, { limit: n, keep: true });
  }

  function clearAll() {
    if (job?.finished && !mailPending) send({ action: "cancel" });
    setKeyword("");
    setLastKeyword("");
    setData(null);
    setError("");
    setStatus("idle");
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <Navbar />
      <main className="mx-auto max-w-3xl px-4 pb-24 pt-14">
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Discover the Right Websites and Applications
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-slate-600">
            Enter a keyword. We search the live web, evaluate every source, and rank the best matches for you.
          </p>
        </div>

        <SearchForm
          value={keyword}
          onChange={setKeyword}
          onSubmit={(f) => {
            changeFocus(f); // includes a keyword that was typed but not yet added with Enter
            runSearch(keyword, false, { focus: f });
          }}
          onClear={clearAll}
          loading={status === "loading"}
          demo={demo}
          onDemoChange={setDemo}
          onSwitch={switchSource}
          switchLabel={switchLabel}
          switching={switching}
          focus={focus}
          onFocusChange={changeFocus}
          purpose={purpose}
          onPurposeChange={changePurpose}
        />

        {cooldown > 0 && !demo && (
          <p className="mt-3 text-sm text-amber-700">Rate limit active. New live searches unlock in {cooldown}s. Cached results still work.</p>
        )}

        {history.length > 0 && (
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-500">Recent:</span>
            {history.map((h) => (
              <button
                key={h}
                disabled={status === "loading"}
                onClick={() => {
                  setKeyword(h);
                  runSearch(h);
                }}
                className="rounded-full border border-slate-200 bg-white px-3 py-1 text-sm text-slate-700 hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50"
              >
                {h}
              </button>
            ))}
            <button onClick={clearHistory} className="text-sm text-slate-400 underline hover:text-slate-600">
              Clear history
            </button>
          </div>
        )}

        {running && <ScheduleStatus job={job} onCancel={() => send({ action: "cancel" })} />}

        {job?.finished && job.mail && (
          <p className="mt-3 text-sm text-slate-600">
            Email: {job.mail.status}
            {job.mail.error && ` (${job.mail.error})`}
          </p>
        )}

        <div className="mt-10">
          {status === "loading" && !data && <LoadingState />}
          {status === "error" && (
            <ErrorState message={error} onRetry={lastKeyword ? () => runSearch(lastKeyword) : undefined} />
          )}
          {shown && status !== "error" && (
            <div className={status === "loading" ? "opacity-60" : ""}>
              {shown.meta?.queries && shown.meta.queries.length > 0 && (
                <details className="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600">
                  <summary className="cursor-pointer font-medium text-slate-700">
                    Searches written from your focus keywords
                    {shown.meta.planner === "fallback" ? " (simple mode)" : ""}
                  </summary>
                  <ul className="mt-2 space-y-1">
                    {shown.meta.queries.map((x) => (
                      <li key={x.focus}>
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-xs text-indigo-700">{x.focus}</span>{" "}
                        {x.q}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <SearchResults
                data={shown}
                onRefresh={() => (data ? runSearch(lastKeyword, true) : send())}
                busy={status === "loading"}
                limit={limit}
                onLimitChange={changeLimit}
              />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}