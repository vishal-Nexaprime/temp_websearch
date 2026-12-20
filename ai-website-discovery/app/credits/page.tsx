"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Navbar from "../components/Navbar";

type Tool = {
  id: string;
  label: string;
  configured: boolean;
  setupDone: boolean;
  needsSetup: boolean;
  source: "api" | "local";
  syncedAt: string | null;
  syncError: string | null;
  refreshKind: "api" | "assumed" | "none";
  balanceUsd: number | null;
  resetDay: number;
  limit: number;
  used: number;
  remaining: number;
  costPerSearch: number;
  searchesLeft: number;
  cycleStart: string;
  refreshDate: string | null;
  daysToRefresh: number | null;
  exhausted: boolean;
  searches: number;
  lastUsedAt: string | null;
  low: boolean;
};
type Status = { mode: "auto" | "manual"; selected: string; active: string | null; tools: Tool[] };

const nf = new Intl.NumberFormat("en-US");
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default function CreditsPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Record<string, { limit: string; remaining: string; resetDay: string }>>({});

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
    const t = setInterval(() => call({ action: "status" }), 15_000); // credits change as searches are made
    return () => clearInterval(t);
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
              Credits are read automatically from each tool's own account. Between reads, every search takes 5 credits.
            </p>
          </div>
          <button
            onClick={() => call({ action: "sync" })}
            disabled={busy}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:border-indigo-300 disabled:opacity-50"
          >
            {busy ? "Reading..." : "Read from providers"}
          </button>
        </div>

        {error && <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {!status && !error && <p className="mt-10 text-slate-500">Loading credits...</p>}

        {status && tools.some((t) => t.configured && t.low) && (
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Low credits: {tools.filter((t) => t.configured && t.low).map((t) => `${t.label} (${t.remaining} left)`).join(", ")}.
            Auto mode will move to the next tool when one runs out.
          </p>
        )}
        {status && tools.filter((t) => t.configured).length > 0 && tools.filter((t) => t.configured).every((t) => t.exhausted) && (
          <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            All tools are out of credits. They refresh automatically on their refresh dates.
          </p>
        )}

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
                      ) : t.low ? (
                        <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-medium text-orange-700">Low</span>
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
                    {t.configured && (
                      <div className="mt-1 text-xs">
                        {t.source === "api" ? (
                          <span className="text-emerald-700">
                            Live from {t.label}
                            {t.syncedAt ? ` · read ${new Date(t.syncedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : ""}
                          </span>
                        ) : (
                          <span className="text-slate-400">Estimated by this app (the tool gives no balance to this key)</span>
                        )}
                        {t.syncError && <span className="block text-amber-700">{t.syncError}</span>}
                      </div>
                    )}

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
                          {t.refreshDate ? fmtDate(t.refreshDate) : "Does not refresh"}
                          <span className="block text-xs font-normal text-slate-400">
                            {t.refreshDate
                              ? `in ${t.daysToRefresh} days${t.refreshKind === "assumed" ? " (monthly, not reported by the tool)" : ""}`
                              : "free plan credits are one-time"}
                          </span>
                        </dd>
                      </div>
                      {t.balanceUsd !== null && (
                        <div className="flex justify-between">
                          <dt className="text-slate-500">Account balance</dt>
                          <dd className="font-semibold text-slate-900">${t.balanceUsd.toFixed(2)}</dd>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Searches this month</dt>
                        <dd className="font-semibold text-slate-900">{nf.format(t.searches)}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Last used</dt>
                        <dd className="text-right text-slate-900">
                          {t.lastUsedAt
                            ? new Date(t.lastUsedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
                            : "Never"}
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

                    {t.configured && t.needsSetup && (
                      <form
                        className="mt-4 space-y-2 rounded-xl border border-dashed border-slate-300 p-3 text-sm"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = form[t.id];
                          if (!f) return;
                          call({
                            action: "setup",
                            tool: t.id,
                            limit: Number(f.limit),
                            remaining: Number(f.remaining),
                            resetDay: Number(f.resetDay || 1),
                          });
                        }}
                      >
                        <p className="font-medium text-slate-700">One-time setup</p>
                        <p className="text-xs text-slate-400">{t.label} cannot be read automatically with this key. Type the numbers once.</p>
                        {(
                          [
                            ["limit", "Monthly credits", "e.g. 1000"],
                            ["remaining", "Credits left now", "e.g. 850"],
                            ["resetDay", "Refresh day of month (1-28)", "e.g. 1"],
                          ] as const
                        ).map(([k, label, ph]) => (
                          <label key={k} className="block text-xs text-slate-500">
                            {label}
                            <input
                              type="number"
                              min={k === "resetDay" ? 1 : 0}
                              max={k === "resetDay" ? 28 : undefined}
                              required={k !== "resetDay"}
                              placeholder={ph}
                              value={form[t.id]?.[k] ?? ""}
                              onChange={(e) =>
                                setForm((s) => ({
                                  ...s,
                                  [t.id]: { ...(s[t.id] ?? { limit: "", remaining: "", resetDay: "" }), [k]: e.target.value },
                                }))
                              }
                              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </label>
                        ))}
                        <button type="submit" disabled={busy} className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
                          Save starting credits
                        </button>
                        <p className="text-xs text-slate-400">Entered once. After that, 5 credits are used per search and credits reset every month automatically.</p>
                      </form>
                    )}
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