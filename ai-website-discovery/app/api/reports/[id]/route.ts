import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { database } from "../../../lib/db";
import { toDocx, toPdf } from "../../../lib/export";

type Ctx = { params: Promise<{ id: string }> };

async function find(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const userId = req.headers.get("x-user-id");
  const col = (await database()).collection("reports");
  return { col, filter: ObjectId.isValid(id) && userId ? { _id: new ObjectId(id), userId } : null };
}
const missing = () => NextResponse.json({ error: "Report not found." }, { status: 404 });

export async function GET(req: Request, ctx: Ctx) {
  const { col, filter } = await find(req, ctx);
  const report = filter && (await col.findOne(filter, { projection: { findings: 0 } }));
  if (!report?.generatedContent) return missing();
  const format = new URL(req.url).searchParams.get("format");
  if (!format) return NextResponse.json({ report });
  const md = report.generatedContent as string;
  const file = format === "pdf" ? await toPdf(md) : format === "docx" ? await toDocx(md) : md;
  return new Response(file as BodyInit, { headers: { "Content-Type": "application/octet-stream" } });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const { col, filter } = await find(req, ctx);
  if (!filter || !(await col.deleteOne(filter)).deletedCount) return missing();
  return NextResponse.json({ ok: true });
}