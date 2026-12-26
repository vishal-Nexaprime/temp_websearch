"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Navbar from "../components/Navbar";
import IntervalCalendar from "../components/IntervalCalendar";

const UNITS = { hours: 1, days: 24, weeks: 168 } as const;
type Unit = keyof typeof UNITS;
const DEFAULTS = { time: "08:00", value: "24", unit: "hours" as Unit, count: "4", email: "", on: false };
const KEY = "discoverly:schedule";

export default function SchedulePage() {
  const [s, setS] = useState(DEFAULTS);
  const [now, setNow] = useState<number | null>(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    setNow(Date.now());
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
      if (saved) setS({ ...DEFAULTS, ...saved, value: saved.value ?? saved.hours ?? "24", email: saved.email ?? "" });
    } catch {}
  }, []);

  const hours = Number(s.value) * UNITS[s.unit];
  const count = Number(s.count);
  const emailOk = !s.email.trim() || /^\S+@\S+\.\S+$/.test(s.email.trim());
  const valid = emailOk && hours >= 0.1 && hours <= 672 && Number.isInteger(count) && count >= 1 && count <= 24;

  let end = "";
  if (now && valid) {
    const at = new Date(now);
    if (s.time) {
      const [h, m] = s.time.split(":").map(Number);
      at.setHours(h, m, 0, 0);
      if (at.getTime() < now - 60_000) at.setDate(at.getDate() + 1);
    }
    end = new Date(at.getTime() + hours * 3_600_000).toLocaleString();
  }

  function store(next: typeof DEFAULTS, text: string) {
    setS(next);
    localStorage.setItem(KEY, JSON.stringify(next));
    setMsg(text);
  }

  const input = "mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none focus:ring-2 focus:ring-indigo-500";

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-50 to-white">
      <Navbar />
      <main className="mx-auto max-w-md px-4 py-10">
        <div className="space-y-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-lg">
          <div className="flex items-center justify-between">
            <h1 className="text-xl font-bold text-slate-900">Schedule settings</h1>
            <button
              role="switch"
              aria-checked={s.on}
              aria-label="Interval search"
              onClick={() => store({ ...s, on: !s.on }, s.on ? "Interval off. Search runs instantly." : "Interval on.")}
              className="flex items-center gap-2 text-sm font-medium text-slate-600"
            >
              {s.on ? "On" : "Off"}
              <span className={`flex h-6 w-11 rounded-full p-0.5 ${s.on ? "justify-end bg-indigo-600" : "justify-start bg-slate-300"}`}>
                <span className="h-5 w-5 rounded-full bg-white shadow" />
              </span>
            </button>
          </div>

          <label className="block text-sm font-medium text-slate-700">
            Start time (empty = now)
            <input type="time" value={s.time} onChange={(e) => setS({ ...s, time: e.target.value })} className={input} />
          </label>

          <div>
            {s.unit === "hours" || !now ? (
              <label className="block text-sm font-medium text-slate-700">
                Interval length
                <input type="number" min="0.1" step="any" value={s.value} onChange={(e) => setS({ ...s, value: e.target.value })} className={input} />
              </label>
            ) : (
              <IntervalCalendar
                start={(() => {
                  const d = new Date(now);
                  const [h, m] = (s.time || "23:59").split(":").map(Number);
                  if (s.time && d.getHours() * 60 + d.getMinutes() > h * 60 + m) d.setDate(d.getDate() + 1);
                  return d;
                })()}
                unit={s.unit}
                value={Number(s.value)}
                onChange={(n) => setS({ ...s, value: String(n) })}
              />
            )}
            <div className="mt-2 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
              {(Object.keys(UNITS) as Unit[]).map((u) => (
                <button
                  key={u}
                  onClick={() => setS({ ...s, unit: u, value: u === "hours" ? "24" : "1" })}
                  className={`rounded-lg py-1.5 text-sm font-medium capitalize ${s.unit === u ? "bg-white text-indigo-700 shadow" : "text-slate-500"}`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>

          <label className="block text-sm font-medium text-slate-700">
            Number of searches (1 to 24)
            <input type="number" min="1" max="24" value={s.count} onChange={(e) => setS({ ...s, count: e.target.value })} className={input} />
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Email for results (optional)
            <input type="email" value={s.email} placeholder="you@example.com" onChange={(e) => setS({ ...s, email: e.target.value })} className={input} />
          </label>

          <div className="rounded-xl bg-indigo-50 p-3 text-sm text-indigo-900">
            {valid ? (
              <>
                <p>One search every <b>{+(hours / count).toFixed(2)} hours</b></p>
                {end && <p>Ends about <b>{end}</b></p>}
              </>
            ) : (
              <p>Check the email, interval (up to 4 weeks) and searches (1 to 24).</p>
            )}
          </div>

          <button
            disabled={!valid}
            onClick={() => store({ ...s, email: s.email.trim(), on: true }, "Saved. Interval is on.")}
            className="w-full rounded-xl bg-indigo-600 py-3 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            Save and turn on
          </button>
          {msg && <p className="text-center text-sm text-slate-600">{msg}</p>}
          <Link href="/" className="block text-center text-sm text-indigo-700 underline">Back to search</Link>
        </div>
      </main>
    </div>
  );
}