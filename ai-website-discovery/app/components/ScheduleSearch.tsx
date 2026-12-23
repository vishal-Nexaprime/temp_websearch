"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import SearchResults from "./SearchResults";
import type { PublicResult } from "../types/search";

interface Job {
  topic: string;
  keywords: string[];
  total: number;
  done: number;
  nextAt: number;
  errors: string[];
  finished: boolean;
  results: PublicResult[];
}

export default function ScheduledSearch() {
  const [job, setJob] = useState<Job | null>(null);
  const [topic, setTopic] = useState("");
  const [words, setWords] = useState<string[]>([]);
  const [word, setWord] = useState("");
  const [limit, setLimit] = useState(10);
  const [error, setError] = useState("");

  const running = job && !job.finished;
  const keywords = running ? job.keywords : words;

  async function call(body?: object) {
    try {
      const res = await fetch("/api/schedule", body ? { method: "POST", body: JSON.stringify(body) } : undefined);
      const json = await res.json();
      if (!res.ok) return setError(json.error);
      setError("");
      setJob(json.job);
    } catch {
      setError("Could not reach the server.");
    }
  }

  // check progress every 15 seconds
  useEffect(() => {
    call();
    const t = setInterval(() => call(), 15_000);
    return () => clearInterval(t);
  }, []);

  function addWord() {
    const w = word.trim();
    if (w.length < 2 || keywords.length >= 5 || keywords.some((k) => k.toLowerCase() === w.toLowerCase())) return;
    setWord("");
    if (running) call({ action: "keywords", keywords: [...keywords, w] });
    else setWords([...words, w]);
  }

  function start() {
    let s = { time: "08:00", hours: "24", count: "4" };
    try {
      s = JSON.parse(localStorage.getItem("discoverly:schedule") ?? "null") ?? s;
    } catch {}
    const at = new Date();
    if (s.time) {
      const [h, m] = s.time.split(":").map(Number);
      at.setHours(h, m, 0, 0);
      if (at.getTime() < Date.now() - 60_000) at.setDate(at.getDate() + 1); // time passed: use tomorrow
    }
    call({ action: "start", topic, keywords: words, startAt: at.getTime(), intervalHours: Number(s.hours), total: Number(s.count) });
  }

  const input = "flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm";
  const button = "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50";

  return (
    <section className="mt-8 space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-slate-900">Scheduled search</h2>
        <Link href="/schedule" className="text-sm text-indigo-700 underline">Settings</Link>
      </div>

      {!running && <input className={`${input} w-full`} placeholder="Topic" value={topic} onChange={(e) => setTopic(e.target.value)} />}

      <div className="flex gap-2">
        <input
          className={input}
          placeholder="Add keyword "
          value={word}
          onChange={(e) => setWord(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addWord()}
        />
        <button className={button} onClick={addWord} disabled={keywords.length >= 5}>Add</button>
      </div>
      <p className="text-sm text-slate-600">{keywords.join(", ")}</p>

      {running ? (
        <div className="text-sm text-slate-700">
          <p><b>{job.topic}</b>: {job.done} of {job.total} searches done. Next: {new Date(job.nextAt).toLocaleString()}</p>
          <button className="mt-2 text-red-600 underline" onClick={() => call({ action: "cancel" })}>Cancel</button>
        </div>
      ) : (
        <button className={button} onClick={start} disabled={topic.trim().length < 2}>Start search</button>
      )}

      {(error || job?.errors.length) ? <p className="text-sm text-red-600">{error || job?.errors.at(-1)}</p> : null}

      {job?.finished && (
        <SearchResults
          data={{ keyword: job.topic, results: job.results.slice(0, limit) }}
          onRefresh={() => call()}
          busy={false}
          limit={limit}
          onLimitChange={setLimit}
        />
      )}
    </section>
  );
}