"use client";
import { useEffect, useState } from "react";
import Navbar from "../components/Navbar";
import ReportView from "../components/ReportView";
import { getUserId } from "../lib/useSchedule";
import { downloadReport } from "../lib/download";

interface Report { _id: string; reportTitle: string; outputFormat: string; sourceCount: number; createdAt: string; generatedContent?: string }

export default function ReportsPage() {
  const [list, setList] = useState<Report[]>([]);
  const [open, setOpen] = useState<Report | null>(null);
  const [msg, setMsg] = useState("Loading…");

  async function api(path: string, method = "GET") {
    const res = await fetch(`/api/reports${path}`, { method, headers: { "x-user-id": getUserId() } });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error ?? "Request failed.");
    return json;
  }
  const run = (task: () => Promise<unknown>) => task().catch((e) => setMsg(e.message));
  const load = () => run(async () => {
    const { reports } = await api("");
    setList(reports);
    setMsg(reports.length ? "" : "No reports yet.");
  });
  useEffect(() => { load(); }, []);

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />
      <main className="mx-auto max-w-3xl space-y-3 px-4 py-10">
        <h1 className="text-2xl font-bold text-slate-900">Report History</h1>
        {msg && <p className="text-sm text-slate-600">{msg}</p>}
        {list.map((r) => (
          <div key={r._id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4">
            <div>
              <p className="font-semibold text-slate-900">{r.reportTitle}</p>
              <p className="text-xs text-slate-500">{new Date(r.createdAt).toLocaleString()} · {r.sourceCount} sources</p>
            </div>
            <div className="flex gap-3 text-sm text-indigo-700">
              <button onClick={() => run(async () => setOpen((await api(`/${r._id}`)).report))}>View</button>
              <button onClick={() => run(() => downloadReport(r._id, r.reportTitle, r.outputFormat))}>Download</button>
              <button className="text-red-600" onClick={() => run(async () => { await api(`/${r._id}`, "DELETE"); if (open?._id === r._id) setOpen(null); await load(); })}>Delete</button>
            </div>
          </div>
        ))}
        {open && <ReportView markdown={open.generatedContent ?? ""} />}
      </main>
    </div>
  );
}