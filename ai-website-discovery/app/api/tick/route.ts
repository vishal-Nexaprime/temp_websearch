import { after, NextResponse } from "next/server";
import { runDue } from "../../lib/scheduler";

export const maxDuration = 300;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  after(runDue); // reply at once, work afterwards
  return NextResponse.json({ ok: true });
}