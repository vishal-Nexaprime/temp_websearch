import { NextResponse } from "next/server";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { anyConfigured, CREDITS_PER_SEARCH } from "../../lib/credits";
import { startScheduler, tick } from "../../lib/interval-scheduler";
import {
  DURATIONS,
  MAX_ACTIVE,
  MAX_KEYWORDS,
  SEARCH_COUNTS,
  addCampaign,
  loadAll,
  removeCampaign,
  toPublic,
  updateCampaign,
  type Campaign,
} from "../../lib/interval-store";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({
    action: z.literal("create"),
    keywords: z
      .array(z.string().trim().min(2, "Each keyword needs at least 2 characters.").max(100, "A keyword is too long."))
      .min(1, "Add at least one keyword.")
      .max(MAX_KEYWORDS, `Use at most ${MAX_KEYWORDS} keywords.`),
    duration: z.enum(Object.keys(DURATIONS) as [keyof typeof DURATIONS, ...(keyof typeof DURATIONS)[]]),
    searches: z.number().int().refine((n) => (SEARCH_COUNTS as readonly number[]).includes(n), "Choose 4, 5 or 10 searches."),
    startAt: z.number().int().optional(), // epoch ms computed in the browser from the chosen time (e.g. 8:00 am)
    startNow: z.boolean().optional(),
  }),
  z.object({ action: z.literal("stop"), id: z.string() }),
  z.object({ action: z.literal("delete"), id: z.string() }),
]);

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const snapshot = () => ({
  now: Date.now(),
  campaigns: loadAll()
    .map(toPublic)
    .sort((a, b) => b.createdAt - a.createdAt),
});

// POST only: it always runs on the server, never prerendered
export async function POST(req: Request) {
  startScheduler(); // makes sure the timer runs even if instrumentation did not start it
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return fail(body.error.issues[0]?.message ?? "Invalid request.");
  const b = body.data;

  if (b.action === "create") {
    if (!process.env.GROQ_API_KEY) return fail("The server is missing GROQ_API_KEY.", 500);
    if (!anyConfigured()) return fail("The server has no search API key. Add TAVILY_API_KEY, EXA_API_KEY or FIRECRAWL_API_KEY.", 500);
    if (loadAll().filter((c) => c.status === "active").length >= MAX_ACTIVE)
      return fail(`${MAX_ACTIVE} intervals are already running. Stop one first.`, 409);

    const now = Date.now();
    const startAt = b.startNow || b.startAt === undefined ? now : b.startAt;
    if (startAt < now - 60_000) return fail("The start time is in the past.");
    if (startAt > now + 31 * 24 * 3_600_000) return fail("The start time is too far away (31 days at most).");

    const keywords = Array.from(new Map(b.keywords.map((k) => [k.toLowerCase(), k.replace(/\s+/g, " ")])).values());
    const durationMs = DURATIONS[b.duration];
    const c: Campaign = {
      id: randomUUID(),
      createdAt: now,
      keywords,
      durationKey: b.duration,
      durationMs,
      searches: b.searches,
      gapMs: Math.floor(durationMs / b.searches),
      startAt,
      endAt: startAt + durationMs,
      status: "active",
      nextIndex: 0,
      attempts: 0,
      skipped: 0,
      runs: [],
      pools: {},
    };
    addCampaign(c);
    void tick(); // a campaign that starts now runs its first search at once
    return NextResponse.json({ ...snapshot(), estimatedCredits: b.searches * keywords.length * CREDITS_PER_SEARCH });
  }

  if (b.action === "stop") {
    const found = updateCampaign(b.id, (c) => {
      if (c.status !== "active") return;
      c.status = "stopped";
      c.stoppedAt = Date.now();
      c.retryAt = undefined;
    });
    if (!found) return fail("That interval no longer exists.", 404);
  }

  if (b.action === "delete") removeCampaign(b.id);

  return NextResponse.json(snapshot());
}
