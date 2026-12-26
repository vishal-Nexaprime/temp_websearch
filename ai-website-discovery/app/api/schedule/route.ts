import { NextResponse, connection } from "next/server";
import { z } from "zod";
import { publicJob, readJob, writeJob } from "../../lib/scheduler";

const Keywords = z.array(z.string().trim().min(2).max(60)).max(15);
const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    topic: z.string().trim().min(2).max(100),
    keywords: Keywords,
    purpose: z.string().max(80).optional(),
    email: z.email().optional(),
    startAt: z.number(),
    intervalHours: z.number().min(0.1).max(672),
    total: z.number().int().min(1).max(24),
  }),
  z.object({ action: z.literal("keywords"), keywords: Keywords }),
  z.object({ action: z.literal("cancel") }),
]);

export async function GET() {
  await connection(); // always read the latest state, never prerender
  return NextResponse.json({ job: publicJob(readJob()) });
}

export async function POST(req: Request) {
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json({ error: "Check the topic, keywords, email and schedule settings." }, { status: 400 });
  }
  const b = body.data;

  if (b.action === "cancel") writeJob(null);

  if (b.action === "keywords") {
    const job = readJob();
    if (job) writeJob({ ...job, keywords: b.keywords });
  }

  if (b.action === "start") {
    const intervalMs = b.intervalHours * 3_600_000;
    writeJob({
      id: crypto.randomUUID(),
      topic: b.topic,
      keywords: b.keywords,
      purpose: b.purpose,
      email: b.email,
      startAt: b.startAt,
      intervalMs,
      total: b.total,
      done: 0,
      nextAt: b.startAt + intervalMs / b.total,
      fails: 0,
      errors: [],
      found: [],
    });
  }

  return NextResponse.json({ job: publicJob(readJob()) });
}