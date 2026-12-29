"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { getUserId } from "../lib/useSchedule";
import { downloadReport } from "../lib/download";
import ReportView from "./ReportView";
import type { PublicResult } from "../types/search";

export default function ReportPanel({ keyword, results }: { keyword: string; results: PublicResult[] }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ reportTitle: keyword, selectedFormat: "technology", writingStyle: "Professional", outputFormat: "pdf", requirements: "" });
  const [report, setReport] = useState<{ id: string; content: string } | null>(null);
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const top = results.filter((r) => /^https?:\/\//.test(r.url)).slice(0, 10);

  async function generate() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMsg("Starting…");
    setReport(null);
    setShow(false);
    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-user-id": getUserId() },
        body: JSON.stringify({
          ...form, searchKeyword: keyword,
          sources: top.map((r) => ({ title: r.title ?? r.url, url: r.url, published: r.date, score: r.score ?? 0 })),
        }),
      });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error ?? "Request failed.");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let finished = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const parts = (buffer + value).split("\n");
        buffer = parts.pop()!;
        for (const line of parts) {
          const event = JSON.parse(line);
          if (event.error) throw new Error(event.error);
          if (event.progress) setMsg(event.progress);
          if (event.id) {
            finished = true;
            const saved = await fetch(`/api/reports/${event.id}`, { headers: { "x-user-id": getUserId() } }).then((r) => r.json());
            setReport({ id: event.id, content: saved.report?.generatedContent ?? "" });
            setMsg(`Report ready from ${event.used} sources (${event.tokens} Groq tokens).`);
          }
        }
      }
      if (!finished) throw new Error("The connection ended early. Check Report History shortly.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Report generation failed.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const select = (label: string, key: keyof typeof form, options: string[][]) => (
    <label className="text-sm font-medium text-slate-700">
      {label}
      <select value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2">
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );
  const button = "rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50";

  return (
    <div className="mb-4">
      <button type="button" className={button} onClick={() => { setForm({ ...form, reportTitle: keyword }); setOpen(!open); }}>
        Generate Research Report
      </button>
      {open && (
        <div className="mt-3 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-3">
          <label className="text-sm font-medium text-slate-700 sm:col-span-3">
            Report title
            <input value={form.reportTitle} onChange={(e) => setForm({ ...form, reportTitle: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
          </label>
          {select("Report format", "selectedFormat", [["technology", "Technology Research"], ["general", "General Research"], ["detailed", "Detailed Technical"], ["news", "News and Latest Updates"]])}
          {select("Writing style", "writingStyle", [["Professional", "Professional"], ["Technical", "Technical"], ["Concise", "Concise"]])}
          {select("Output format", "outputFormat", [["pdf", "PDF"], ["docx", "DOCX"], ["md", "Markdown"]])}
          <p className="text-sm text-slate-500 sm:col-span-3">Sources: the top {top.length} ranked results (maximum 10).</p>
          <button type="button" className={button} disabled={busy || !top.length} onClick={generate}>{busy ? "Generating…" : "Generate Report"}</button>
          <Link href="/reports" className="self-center text-sm text-indigo-700 underline">Report History</Link>
          <label className="text-sm font-medium text-slate-700 sm:col-span-3">
            Your requirements (optional)
            <textarea maxLength={500} rows={2} value={form.requirements} placeholder="e.g. focus on security, compare versions, keep it for beginners" onChange={(e) => setForm({ ...form, requirements: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-normal" />
          </label>
          {msg && <p className="text-sm text-slate-700 sm:col-span-3" role="status">{msg}</p>}
        </div>
      )}
      {report && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} onClick={() => setShow(!show)}>{show ? "Hide report" : "View report"}</button>
            <button type="button" className={button} onClick={() => downloadReport(report.id, form.reportTitle, form.outputFormat).catch((e) => setMsg(e.message))}>
              Download {form.outputFormat.toUpperCase()}
            </button>
          </div>
          {show && <ReportView markdown={report.content} />}
        </div>
      )}
    </div>
  );
}