import { NextResponse } from "next/server";
import { z } from "zod";
import { discoverAndRank } from "../../lib/search";
import { getOrCompute } from "../../lib/cache";
import { AppError } from "../../lib/guard";
import { anyConfigured } from "../../lib/credits";
import { rankResults } from "../../lib/scoring";
import { demoResults } from "../../lib/demo";
import type { SearchMeta } from "../../types/search";

const Body = z.object({
  keyword: z.string().trim().min(2, "Enter at least 2 characters.").max(100, "Keyword is too long."),
  demo: z.boolean().optional(),
  refresh: z.boolean().optional(),
  limit: z.number().int().min(3).max(50).optional(), // how many results the person wants to see
  // focus keywords: at most 5 (one search each = the 5 credits one search costs)
  focus: z.array(z.string().trim().min(2, "Each focus keyword needs at least 2 characters.").max(60, "A focus keyword is too long.")).max(15, "Use at most 15 focus keywords.").optional(),
  purpose: z.string().trim().max(80).optional(), // e.g. "LinkedIn post"
});

const fail = (error: string, status: number, retryAfter?: number) =>
  NextResponse.json({ error, retryAfter }, { status });

export async function POST(req: Request) {
  const t0 = Date.now();
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return fail(body.error.issues[0]?.message ?? "Invalid request.", 400);
  const { keyword, demo, refresh } = body.data;
  // remove duplicates (ignoring upper/lower case) and keep the person's order
  const focus = Array.from(new Map((body.data.focus ?? []).map((f) => [f.toLowerCase(), f])).values());
  const purpose = body.data.purpose || undefined;
  // the same topic with other focus keywords is a different search, so it gets its own cache entry
  const cacheKey = focus.length
    ? `${keyword}||${[...focus].map((f) => f.toLowerCase()).sort().join("|")}||${(purpose ?? "").toLowerCase()}`
    : keyword;
  const limit = body.data.limit ?? 10; // <-- this line was the missing one

  if (demo) {
    const results = demoResults(keyword).slice(0, limit);
    const meta: SearchMeta = { source: "demo", durationMs: Date.now() - t0, found: results.length, groqCalls: 0 };
    return NextResponse.json({ keyword, demo: true, results, meta });
  }

  if (!process.env.GROQ_API_KEY) return fail("The server is missing GROQ_API_KEY.", 500);
  if (!anyConfigured())
    return fail("The server has no search API key. Add TAVILY_API_KEY, EXA_API_KEY or FIRECRAWL_API_KEY.", 500);

  try {
    // Refresh: new results are scored and merged with the ones already held; the best-ranked are kept
    const { payload, cached, cachedAt } = await getOrCompute(cacheKey, Boolean(refresh), (previous) =>
      discoverAndRank(keyword, { limit, previous, focus, purpose })
    );
    const results = rankResults(payload.pool, limit, focus); // the list is cut to the requested count here, at no credit cost
    const meta: SearchMeta = {
      source: cached ? "cached" : "live",
      durationMs: Date.now() - t0,
      found: payload.found,
      groqCalls: cached ? 0 : payload.groqCalls,
      tokens: cached ? undefined : payload.tokens,
      cachedAt,
      provider: payload.provider,
      round: payload.round,
      added: payload.added,
      noNew: payload.noNew,
      poolSize: payload.pool.length,
      ...(payload.plan
        ? { planner: payload.plan.planner, queries: payload.plan.queries.map((q) => ({ q: q.q, focus: q.focus })) }
        : {}),
    };
    console.log(`[search] "${keyword}" source=${meta.source} round=${payload.round} provider=${meta.provider ?? "-"} groqCalls=${meta.groqCalls} added=${payload.added} ms=${meta.durationMs}`);
    return NextResponse.json({ keyword, results, meta });
  } catch (e: any) {
    if (e instanceof AppError) return fail(e.message, e.status, e.retryAfter);
    console.error("search failed:", e?.status, e?.message); // never log keys
    return fail("Search failed. Please retry.", 502);
  }
}