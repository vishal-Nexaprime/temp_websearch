import { after,NextResponse } from "next/server";
import { z } from "zod";
import { publicJob, runDue } from "../../lib/scheduler";
import { jobs } from "../../lib/db";




export const maxDuration = 300;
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

const userId = (req: Request) => z.uuid().safeParse(req.headers.get("x-user-id")).data;
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function GET(req: Request) {
  after(runDue); // start due searches in the background
  const _id = userId(req);
  if (!_id) return fail("Missing user id.");
  return NextResponse.json({ job: publicJob(await (await jobs()).findOne({ _id })) });
}

export async function POST(req: Request) {
  const _id = userId(req);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!_id || !body.success) return fail("Check the topic, keywords, email and schedule settings.");
  const b = body.data;
  const col = await jobs();

  if (b.action === "cancel") await col.deleteOne({ _id });
  if (b.action === "keywords") await col.updateOne({ _id }, { $set: { keywords: b.keywords } });
  if (b.action === "start") {
    if ((await col.countDocuments({ status: "running", _id: { $ne: _id } })) >= 20) {
      return fail("Server is busy. Try again later.", 429);
    }
    const intervalMs = b.intervalHours * 3_600_000;
    await col.replaceOne(
      { _id },
      {
        id: crypto.randomUUID(), topic: b.topic, keywords: b.keywords, purpose: b.purpose, email: b.email,
        startAt: b.startAt, intervalMs, total: b.total, done: 0, nextAt: b.startAt + intervalMs / b.total,
        fails: 0, errors: [], status: "running", lockUntil: 0, found: [],
      },
      { upsert: true }
    );
  }
  return NextResponse.json({ job: publicJob(await col.findOne({ _id })) });
}