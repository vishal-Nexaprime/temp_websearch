"use client";

import { useEffect, useState } from "react";

interface Props {
  job: {
    topic: string; keywords: string[]; done: number; total: number;
    startAt: number; intervalMs: number; nextAt: number; errors: string[];
  };
  onCancel: () => void;
}

const left = (ms: number) => {
  const t = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(t / 86400)}d ${p(Math.floor(t / 3600) % 24)}:${p(Math.floor(t / 60) % 60)}:${p(t % 60)}`;
};

export default function ScheduleStatus({ job, onCancel }: Props) {
  const [now, setNow] = useState(0);

  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (!now) return null;
  const end = Math.max(job.startAt + job.intervalMs, job.nextAt);
  const tiles = [
    ["Current time", new Date(now).toLocaleTimeString()],
    ["Next search in", left(job.nextAt - now)],
    ["Time remaining", left(end - now)],
  ];

  return (
    <section className="mt-5 rounded-2xl border border-indigo-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-slate-900">{job.topic}</h2>
        <button onClick={onCancel} className="rounded-full border border-red-200 px-3 py-1 text-sm text-red-600 hover:bg-red-50">
          Cancel
        </button>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-indigo-50 p-3 text-center">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="font-mono font-semibold text-indigo-700">{value}</p>
          </div>
        ))}
      </div>
      <progress value={job.done} max={job.total} className="mt-3 h-2 w-full accent-indigo-600" />
      <p className="text-sm text-slate-600">
        {job.done} of {job.total} searches done. Ends {new Date(end).toLocaleString()}
      </p>
      <p className="mt-2 text-sm text-slate-600">
        Next search uses: <b>{job.keywords.join(", ") || "topic only"}</b>. Add more in Focus keywords above (up to 15).
      </p>
      {job.errors.length > 0 && <p className="text-sm text-red-600">{job.errors.at(-1)}</p>}
    </section>
  );
}