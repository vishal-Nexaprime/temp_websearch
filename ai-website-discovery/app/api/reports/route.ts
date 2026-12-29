import { NextResponse } from "next/server";
import { z } from "zod";
import { database } from "../../lib/db";
import { collect, write, type Source, type Usage } from "../../lib/report";

export const maxDuration = 300;

const Body = z.object({
  reportTitle: z.string().trim().min(2).max(150),
  searchKeyword: z.string().trim().min(1).max(100),
  selectedFormat: z.enum(["technology", "general", "detailed", "news"]),
  writingStyle: z.enum(["Professional", "Technical", "Concise"]),
  outputFormat: z.enum(["pdf", "docx", "md"]),
  requirements: z.string().trim().max(500).optional(),
  sources: z.array(z.object({
    title: z.string().max(300),
    url: z.url({ protocol: /^https?$/ }),
    published: z.string().max(40).optional(),
    score: z.number(),
  })).min(1).max(10),
});
const userId = (req: Request) => z.uuid().safeParse(req.headers.get("x-user-id")).data;
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function GET(req: Request) {
  const user = userId(req);
  if (!user) return fail("Missing user id.");
  const col = (await database()).collection("reports");
  const reports = await col.find({ userId: user, status: "completed" }, { projection: { generatedContent: 0, findings: 0, sources: 0 } })
    .sort({ createdAt: -1 }).limit(50).toArray();
  return NextResponse.json({ reports });
}

export async function POST(req: Request) {
  const user = userId(req);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!user || !body.success) return fail("Check the title, options and sources (at most 10 valid URLs).");
  const { sources: picked, ...info } = body.data;
  const col = (await database()).collection("reports");
  if (await col.findOne({ userId: user, status: "generating", createdAt: { $gt: new Date(Date.now() - 6 * 60_000) } }))
    return fail("A report is already being generated.", 409);

  const input: Source[] = picked.map((s) => ({ ...s, site: new URL(s.url).hostname.replace(/^www\./, "") }));
  const sourcesKey = input.map((s) => s.url).sort().join("|");
  const cached = await col.findOne({ userId: user, sourcesKey, findings: { $exists: true } });
  const { insertedId } = await col.insertOne({ ...info, userId: user, sourcesKey, status: "generating", createdAt: new Date() });

  const stream = new ReadableStream({
    async start(controller) {
      // keeps working (and saving) even if the browser disconnects
      const send = (data: object) => { try { controller.enqueue(new TextEncoder().encode(JSON.stringify(data) + "\n")); } catch {} };
      const usage: Usage = { prompt: 0, completion: 0, total: 0 };
      try {
        const got = cached
          ? { findings: cached.findings as unknown[], sources: cached.sources as Source[] }
          : await collect(input, usage, (progress) => send({ progress }));
        await col.updateOne({ _id: insertedId }, { $set: { ...got, sourceCount: got.sources.length } });
        send({ progress: "Writing the report" });
        const generatedContent = await write(info.reportTitle, info.selectedFormat, info.writingStyle, got.findings, got.sources, usage, info.requirements);
        await col.updateOne({ _id: insertedId }, { $set: { generatedContent, tokens: usage, status: "completed" } });
        send({ id: insertedId.toString(), tokens: usage.total, used: got.sources.length });
      } catch (e) {
        const error = e instanceof Error ? e.message : "Report generation failed.";
        await col.updateOne({ _id: insertedId }, { $set: { status: "failed", error, tokens: usage } });
        send({ error });
      }
      try { controller.close(); } catch {}
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson" } });
}