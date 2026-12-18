import { NextResponse } from "next/server";
import { z } from "zod";
import { TOOL_ORDER, getStatus, nextTool, selectTool, setMode, setUsed } from "../../lib/credits";

const Tool = z.enum(TOOL_ORDER as [string, ...string[]]);

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }),
  z.object({ action: z.literal("next") }), // Switch button on the first page
  z.object({ action: z.literal("mode"), mode: z.enum(["auto", "manual"]) }),
  z.object({ action: z.literal("select"), tool: Tool }), // choose a tool (switches to manual mode)
  z.object({ action: z.literal("setUsed"), tool: Tool, used: z.number().min(0).max(1_000_000) }),
]);

// POST only: it always runs on the server, never prerendered
export async function POST(req: Request) {
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const b = body.data;

  let changed: boolean | undefined;
  if (b.action === "next") changed = nextTool().changed;
  else if (b.action === "mode") setMode(b.mode);
  else if (b.action === "select") selectTool(b.tool as any);
  else if (b.action === "setUsed") setUsed(b.tool as any, b.used);

  return NextResponse.json({ ...getStatus(), changed });
}