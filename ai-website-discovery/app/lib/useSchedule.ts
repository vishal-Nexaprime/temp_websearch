"use client";
import { useEffect, useState } from "react";
import type { PublicResult } from "../types/search";

interface Job {
  topic: string; done: number; total: number; nextAt: number;
  finished: boolean; errors: string[]; results: PublicResult[];
  keywords: string[]; startAt: number; intervalMs: number;
  mail?:{status:string;error?:string};
}

export function getSchedule() {
  try {
    const s = JSON.parse(localStorage.getItem("discoverly:schedule") ?? "null");
    if (!s?.on) return null;
    const at = new Date();
    if (s.time) {
      const [h, m] = s.time.split(":").map(Number);
      at.setHours(h, m, 0, 0);
      if (at.getTime() < Date.now() - 60_000) at.setDate(at.getDate() + 1);
    }
    const unit = s.unit === "weeks" ? 168 : s.unit === "days" ? 24 : 1;
    return { email: s.email?.trim() || undefined,startAt: at.getTime(), intervalHours: Number(s.value ?? s.hours) * unit, total: Number(s.count) };

} catch { return null; }
}

export function useSchedule() {
  const [job, setJob] = useState<Job | null>(null);

  async function send(body?: object): Promise<string> {
    try {
      const res = await fetch("/api/schedule", body ? { method: "POST", body: JSON.stringify(body) } : undefined);
      const json = await res.json();
      if (!res.ok) return json.error;
      setJob(json.job);
      return "";
    } catch { return "Could not reach the server."; }
  }

  useEffect(() => {
    send();
    const t = setInterval(() => send(), 15_000);
    return () => clearInterval(t);
  }, []);

  return { job, send };
}