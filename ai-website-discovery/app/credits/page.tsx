"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Navbar from "../components/Navbar";

type Tool = {
  id: string;
  label: string;
  configured: boolean;
  limit: number;
  used: number;
  remaining: number;
  costPerSearch: number;
  searchesLeft: number;
  cycleStart: string;
  refreshDate: string;
  daysToRefresh: number;
  exhausted: boolean;
};
type Status = { mode: "auto" | "manual"; selected: string; active: string | null; tools: Tool[] };

const nf = new Intl.NumberFormat("en-US");
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default function CreditsPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<Record<string, string>>({});

  const call = useCallback(async (payload: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? "Request failed.");
      setStatus(json as Status);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    call({ action: "status" });
  }, [call]);

  const tools = status?.tools ?? [];
  const totalLimit = tools.reduce((a, t) => a + t.limit, 0);
  const totalUsed = tools.reduce((a, t) => a + t.used, 0);
  const totalLeft = tools.reduce((a, t) => a + t.remaining, 0);
  const totalSearches = tools.reduce((a, t) => a + t.searchesLeft, 0);
  const manual = status?.mode === "manual";

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <Navbar />
      <main className="mx-auto max-w-4xl px-4 pb-24 pt-10">
        <Link href="/" className="text-sm text-slate-500 hover:text-indigo-700">
          ← Back to search
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900">Search Credits</h1>
            <p className="mt-2 max-w-xl text-slate-600">
              Free credits for every search source, how many are used and left, and when they refresh each month.
            </p>
          </div>
          <button
            onClick={() => call({ action: "status" })}
            disabled={busy}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:border-indigo-300 disabled:opacity-50"
          >
            {busy ? "Loading..." : "Refresh"}
          </button>
        </div>

        {error && <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {!status && !error && <p className="mt-10 text-slate-500">Loading credits...</p>}

        {status && (
          <>
            <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Total credits", nf.format(totalLimit)],
                ["Used", nf.format(totalUsed)],
                ["Remaining", nf.format(totalLeft)],
                ["Searches left", nf.format(totalSearches)],
              ].map(([k, v]) => (
                <div key={k} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{k}</div>
                  <div className="mt-1 text-2xl font-semibold text-slate-900">{v}</div>
                </div>
              ))}
            </div>

            <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">How the search source is chosen</h2>
              <div className="mt-3 inline-flex rounded-xl border border-slate-200 p-1">
                {(["auto", "manual"] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => call({ action: "mode", mode: m })}
                    disabled={busy}
                    aria-pressed={status.mode === m}
                    className={`rounded-lg px-5 py-1.5 text-sm font-medium capitalize transition disabled:opacity-60 ${
                      status.mode === m ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-sm text-slate-600">
                {manual
                  ? "Manual: every search uses the source you select below. The Switch button on the search page moves to the next source."
                  : "Auto: sources are used one by one. When a source has too few credits left for a full search, the next one is used."}
              </p>
            </section>

            <div className="mt-6 grid gap-4 md:grid-cols-3">
              {tools.map((t) => {
                const pct = t.limit > 0 ? Math.min(100, Math.round((t.used / t.limit) * 100)) : 0;
                const isActive = status.active === t.id;
                const isSelected = manual && status.selected === t.id;
                return (
                  <article
                    key={t.id}
                    className={`flex flex-col rounded-2xl border bg-white p-5 shadow-sm ${
                      isActive ? "border-indigo-400 ring-1 ring-indigo-200" : "border-slate-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-lg font-semibold text-slate-900">{t.label}</h3>
                      {!t.configured ? (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">No API key</span>
                      ) : isActive ? (
                        <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-medium text-indigo-700">In use</span>
                      ) : t.exhausted ? (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-700">No credits</span>
                      ) : (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">Ready</span>
                      )}
                    </div>

                    <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full ${pct >= 90 ? "bg-red-500" : pct >= 70 ? "bg-amber-500" : "bg-indigo-500"}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      {nf.format(t.used)} of {nf.format(t.limit)} credits used
                    </div>

                    <dl className="mt-4 space-y-2 text-sm">
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Remaining</dt>
                        <dd className="font-semibold text-slate-900">{nf.format(t.remaining)}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Searches left</dt>
                        <dd className="font-semibold text-slate-900">
                          {nf.format(t.searchesLeft)} <span className="font-normal text-slate-400">({t.costPerSearch} credits each)</span>
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Refreshes on</dt>
                        <dd className="text-right font-semibold text-slate-900">
                          {fmtDate(t.refreshDate)}
                          <span className="block text-xs font-normal text-slate-400">in {t.daysToRefresh} days</span>
                        </dd>
                      </div>
                    </dl>

                    {manual && (
                      <button
                        onClick={() => call({ action: "select", tool: t.id })}
                        disabled={busy || !t.configured || isSelected}
                        className={`mt-4 rounded-xl px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed ${
                          isSelected
                            ? "bg-indigo-600 text-white"
                            : "border border-slate-200 bg-white text-slate-700 hover:border-indigo-300 disabled:opacity-50"
                        }`}
                      >
                        {isSelected ? "Selected" : "Use this source"}
                      </button>
                    )}

                    <details className="mt-4 text-sm">
                      <summary className="cursor-pointer text-slate-500 hover:text-slate-700">Correct used credits</summary>
                      <form
                        className="mt-2 flex gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const v = Number(edit[t.id]);
                          if (Number.isFinite(v) && v >= 0) call({ action: "setUsed", tool: t.id, used: v });
                        }}
                      >
                        <input
                          type="number"
                          min={0}
                          placeholder={String(t.used)}
                          value={edit[t.id] ?? ""}
                          onChange={(e) => setEdit((s) => ({ ...s, [t.id]: e.target.value }))}
                          className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <button type="submit" disabled={busy} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
                          Save
                        </button>
                      </form>
                      <p className="mt-1 text-xs text-slate-400">Use this to match the number shown in the provider's dashboard.</p>
                    </details>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </main>
    </div>
  );
}