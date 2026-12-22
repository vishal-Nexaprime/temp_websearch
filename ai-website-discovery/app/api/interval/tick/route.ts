import { NextResponse } from "next/server";
import { tick } from "../../../lib/interval-scheduler";

// Optional: for hosting where the server does not stay on (serverless), call this every minute from a cron service.
// With a long-running server (npm run dev / npm start) the built-in timer already does this.
// If CRON_SECRET is set, send:  Authorization: Bearer <CRON_SECRET>
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  await tick();
  return NextResponse.json({ ok: true });
}
