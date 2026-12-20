import { NextResponse } from "next/server";
import { z } from "zod";
import { TOOL_ORDER, getStatus, nextTool, selectTool, setMode, setupTool } from "../../lib/credits";
import { syncAll } from "../../lib/credit-sync";

const Tool = z.enum(TOOL_ORDER as [string, ...string[]]);

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }), // returns the numbers (reads the providers at most once a minute)
  z.object({ action: z.literal("sync") }), // Refresh button: read the providers now
  z.object({ action: z.literal("next") }), // Switch button on the first page
  z.object({ action: z.literal("mode"), mode: z.enum(["auto", "manual"]) }),
  z.object({ action: z.literal("select"), tool: Tool }),
  // only for a tool that cannot be read from its provider (Exa without EXA_SERVICE_KEY)
  z.object({
    action: z.literal("setup"),
    tool: Tool,
    limit: z.number().min(0).max(10_000_000),
    remaining: z.number().min(0).max(10_000_000),
    resetDay: z.number().min(1).max(28),
  }),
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
  else if (b.action === "setup") {
    if (b.remaining > b.limit)
      return NextResponse.json({ error: "Credits left cannot be more than the monthly credits." }, { status: 400 });
    if (!setupTool(b.tool as any, b.limit, b.remaining, b.resetDay))
      return NextResponse.json({ error: "This tool is already set up or is read automatically." }, { status: 409 });
  }

  await syncAll(b.action === "sync"); // real numbers from Tavily / Firecrawl (and Exa when a service key exists)
  return NextResponse.json({ ...getStatus(), changed });
}