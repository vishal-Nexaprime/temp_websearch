"use client";
import { useState } from "react";

const DAY = 86_400_000;
const show = (d: Date) => d.toLocaleDateString(undefined, { day: "numeric", month: "short" });

export default function IntervalCalendar({ start, unit, value, onChange }: {
  start: Date; unit: "days" | "weeks"; value: number; onChange: (n: number) => void;
}) {
  const [offset, setOffset] = useState(0);
  const first = new Date(start.getFullYear(), start.getMonth() + offset, 1);
  const base = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const length = value * (unit === "weeks" ? 7 : 1);
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const arrow = "h-8 w-8 rounded-full bg-white text-indigo-700 shadow disabled:opacity-40";

  return (
    <div className="rounded-2xl border border-indigo-100 bg-indigo-50 p-3">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" className={arrow} disabled={offset === 0} onClick={() => setOffset(offset - 1)}>‹</button>
        <b className="text-sm text-slate-800">{first.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</b>
        <button type="button" className={arrow} disabled={offset === 1} onClick={() => setOffset(offset + 1)}>›</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-sm">
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => <span key={d} className="text-xs text-slate-400">{d}</span>)}
        {Array.from({ length: first.getDay() }, (_, i) => <span key={`e${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const d = new Date(first.getFullYear(), first.getMonth(), i + 1);
          const diff = Math.round((d.getTime() - base.getTime()) / DAY);
          const picked = diff >= 0 && diff <= length;
          const edge = diff === 0 || diff === length;
          return (
            <button
              key={i}
              type="button"
              disabled={diff < 1 || diff > 28}
              onClick={() => onChange(unit === "weeks" ? Math.ceil(diff / 7) : diff)}
              className={`h-8 rounded-lg ${edge ? "bg-indigo-600 font-semibold text-white" : picked ? "bg-indigo-200 text-indigo-900" : "text-slate-700 enabled:hover:bg-white disabled:text-slate-300"}`}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-center text-sm font-medium text-indigo-900">
        {value} {value === 1 ? unit.slice(0, -1) : unit}: {show(base)} → {show(new Date(base.getTime() + length * DAY))}
      </p>
    </div>
  );
}