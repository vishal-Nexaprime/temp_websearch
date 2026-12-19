import { NextResponse } from "next/server";
import { z } from "zod";
import { discoverAndRank } from "../../lib/search";
import { getOrCompute } from "../../lib/cache";
import { AppError } from "../../lib/guard";
import { anyConfigured } from "../../lib/credits";
import { demoResults } from "../../lib/demo";
import type { SearchMeta } from "../../types/search";

const Body = z.object({
  keyword: z.string().trim().min(2, "Enter at least 2 characters.").max(100, "Keyword is too long."),
  demo: z.boolean().optional(),
  refresh: z.boolean().optional(),
});

const fail = (error: string, status: number, retryAfter?: number) =>
  NextResponse.json({ error, retryAfter }, { status });

export async function POST(req: Request) {
  const t0 = Date.now();
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return fail(body.error.issues[0]?.message ?? "Invalid request.", 400);
  const { keyword, demo, refresh } = body.data;

  if (demo) {
    const results = demoResults(keyword);
    const meta: SearchMeta = { source: "demo", durationMs: Date.now() - t0, found: results.length, groqCalls: 0 };
    return NextResponse.json({ keyword, demo: true, results, meta });
  }

  if (!process.env.GROQ_API_KEY) return fail("The server is missing GROQ_API_KEY.", 500);
  if (!anyConfigured())
    return fail("The server has no search API key. Add TAVILY_API_KEY, EXA_API_KEY or FIRECRAWL_API_KEY.", 500);

  try {
    // the search tool is chosen inside discoverAndRank from the Credits-page settings (Auto / Manual)
    const { payload, cached, cachedAt } = await getOrCompute(keyword, Boolean(refresh), () => discoverAndRank(keyword));
    const meta: SearchMeta = {
      source: cached ? "cached" : "live",
      durationMs: Date.now() - t0,
      found: payload.found,
      groqCalls: cached ? 0 : payload.groqCalls,
      tokens: cached ? undefined : payload.tokens,
      cachedAt,
      provider: payload.provider,
    };
    console.log(`[search] "${keyword}" source=${meta.source} provider=${meta.provider ?? "-"} groqCalls=${meta.groqCalls} tokens=${meta.tokens ?? "-"} ms=${meta.durationMs}`);
    return NextResponse.json({ keyword, results: payload.results, meta });
  } catch (e: any) {
    if (e instanceof AppError) return fail(e.message, e.status, e.retryAfter);
    console.error("search failed:", e?.status, e?.message); // never log keys
        return fail("The server has no search API key. Add TAVILY_API_KEY, EXA_API_KEY or BRAVE_API_KEY.", 500);
  }
}