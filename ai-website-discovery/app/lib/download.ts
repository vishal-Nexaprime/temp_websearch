"use client";
import { getUserId } from "./useSchedule";

export async function downloadReport(id: string, title: string, format: string) {
  const res = await fetch(`/api/reports/${id}?format=${format}`, { headers: { "x-user-id": getUserId() } });
  if (!res.ok) throw new Error("Download failed.");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await res.blob());
  a.download = `${title.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "report"}.${format}`;
  a.click();
  URL.revokeObjectURL(a.href);
}