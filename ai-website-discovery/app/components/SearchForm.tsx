"use client";

import { useState } from "react";
import Link from "next/link";

export const MAX_FOCUS = 15;
const SUGGESTIONS = [""];
const PURPOSES = ["", "LinkedIn post", "Blog article", "Newsletter", "Learning"];

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSubmit: (focus: string[]) => void; // receives the focus keywords, including one still being typed
  onClear: () => void;
  loading: boolean;
  demo: boolean;
  onDemoChange: (v: boolean) => void;
  onSwitch: () => void; // go to the next search source (cyclic)
  switchLabel: string; // "Switch source" / "Switched" ...
  switching: boolean;
  focus: string[];
  onFocusChange: (v: string[]) => void;
  purpose: string;
  onPurposeChange: (v: string) => void;
}

export default function SearchForm({ value, onChange, onSubmit, onClear, loading, demo, onDemoChange, onSwitch, switchLabel, switching, focus, onFocusChange, purpose, onPurposeChange }: Props) {
  const [draft, setDraft] = useState("");

  // adds keywords (comma separated allowed); duplicates and anything past the maximum are ignored
  function withAdded(list: string[], raw: string): string[] {
    const next = [...list];
    for (const part of raw.split(",")) {
      const k = part.trim().replace(/\s+/g, " ").slice(0, 60);
      if (k.length < 2 || next.length >= MAX_FOCUS) continue;
      if (next.some((x) => x.toLowerCase() === k.toLowerCase())) continue;
      next.push(k);
    }
    return next;
  }
  function commitDraft(): string[] {
    const next = withAdded(focus, draft);
    if (draft.trim()) {
      onFocusChange(next);
      setDraft("");
    }
    return next;
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault(); // Enter key submits through here
        if (!loading) onSubmit(commitDraft());
      }}
      className="w-full"
    >
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm focus-within:ring-2 focus-within:ring-indigo-500 sm:flex-row sm:items-center">
        <div className="flex flex-1 items-center gap-3 px-3">
          <svg className="h-5 w-5 shrink-0 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" strokeLinecap="round" />
          </svg>
          <input
            value={value}
            onChange={(e) => onChange(e.target.value)}
            disabled={loading}
            maxLength={100}
            placeholder="Enter a keyword to discover websites and applications..."
            className="h-12 w-full bg-transparent text-base text-slate-900 placeholder-slate-400 outline-none disabled:opacity-60"
            aria-label="Search keyword"
          />
        </div>
        <div className="flex gap-2 px-1 pb-1 sm:pb-0">
          <Link
            href="/schedule"
            className="flex h-11 items-center rounded-xl px-3 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
          >
            Set interval
          </Link>
          <button
            type="button"
            onClick={onClear}
            disabled={loading}
            className="h-11 rounded-xl px-4 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            Clear
          </button>
          <button
            type="submit"
            disabled={loading}
            className="h-11 flex-1 rounded-xl bg-indigo-600 px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none"
          >
            {loading ? "Searching..." : "Search"}
          </button>
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-slate-700">
            Focus keywords <span className="font-normal text-slate-400">(optional, up to {MAX_FOCUS})</span>
          </span>
          <select
            value={purpose}
            onChange={(e) => onPurposeChange(e.target.value)}
            disabled={loading}
            aria-label="What the results are for"
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm text-slate-700"
          >
            {PURPOSES.map((p) => (
              <option key={p} value={p}>
                {p ? `For: ${p}` : "Purpose: none"}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {focus.map((k) => (
            <span key={k} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-3 py-1 text-sm text-indigo-700">
              {k}
              <button
                type="button"
                disabled={loading}
                onClick={() => onFocusChange(focus.filter((x) => x !== k))}
                aria-label={`Remove ${k}`}
                className="text-indigo-400 hover:text-indigo-700"
              >
                ×
              </button>
            </span>
          ))}
          {focus.length < MAX_FOCUS && (
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === ",") {
                  e.preventDefault(); // adds the keyword; does not start the search
                  commitDraft();
                } else if (e.key === "Backspace" && !draft && focus.length) {
                  onFocusChange(focus.slice(0, -1));
                }
              }}
              onBlur={() => commitDraft()}
              disabled={loading}
              maxLength={60}
              placeholder={focus.length ? "Add another..." : "e.g. new versions, new trends (press Enter)"}
              className="min-w-[12rem] flex-1 bg-transparent text-sm text-slate-900 placeholder-slate-400 outline-none"
              aria-label="Add a focus keyword"
            />
          )}
        </div>

        {focus.length < MAX_FOCUS && (
          <div className="mt-2 flex flex-wrap gap-2">
            {SUGGESTIONS.filter((s) => !focus.some((f) => f.toLowerCase() === s)).map((s) => (
              <button
                key={s}
                type="button"
                disabled={loading}
                onClick={() => onFocusChange(withAdded(focus, s))}
                className="rounded-full border border-dashed border-slate-300 px-3 py-0.5 text-xs text-slate-500 hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50"
              >
                + {s}
              </button>
            ))}
          </div>
        )}
      </div>

      <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-sm text-slate-600">
        <input
          type="checkbox"
          checked={demo}
          onChange={(e) => onDemoChange(e.target.checked)}
          disabled={loading}
          className="h-4 w-4 rounded border-slate-300 text-indigo-600"
        />
        Demo mode (sample data, no Groq calls)
      </label>

      <button
        type="button"
        onClick={onSwitch}
        disabled={loading || switching}
        title="Use the next search source"
        className="mt-3 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50"
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 3l4 4-4 4" />
          <path d="M3 11V9a2 2 0 0 1 2-2h16" />
          <path d="M7 21l-4-4 4-4" />
          <path d="M21 13v2a2 2 0 0 1-2 2H3" />
        </svg>
        {switchLabel}
      </button>
    </form>
  );
}