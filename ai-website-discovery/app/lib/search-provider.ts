import { normalizeUrl } from "./url-validation";
import { AppError, assertNotBlocked, blockFor, blockedFor, retryAfterSeconds } from "./guard";
import { getJobs, classify, type Job } from "./sources";
import { autoCandidates, markExhausted, recordSearch } from "./credits";
import type { ResultType, SearchProvider } from "../types/search";
import { syncTool } from "./credit-sync";

export interface RawResult {
  url: string;
  title: string;
  snippet: string;
  type: ResultType;
  order: number; // interleaved position (0 = best); used only for tie-breaks
  focus?: string; // the focus keyword whose search found it
  date?: string; // publish date (YYYY-MM-DD) when the search tool gives one
}

interface Hit {
  url: string;
  title: string;
  snippet: string;
  date?: string;
}

const RECENCY_DAYS: Record<string, number> = { week: 7, month: 30, year: 365 };
const FIRECRAWL_TBS: Record<string, string> = { week: "qdr:w", month: "qdr:m", year: "qdr:y" };

type ProviderId = Exclude<SearchProvider, "auto">;

// Auto mode tries them in this order; when one runs out of credits it moves to the next
const AUTO_ORDER: ProviderId[] = ["tavily", "exa", "firecrawl"];

const META: Record<ProviderId, { label: string; env: string }> = {
  tavily: { label: "Tavily", env: "TAVILY_API_KEY" },
  exa: { label: "Exa", env: "EXA_API_KEY" },
  firecrawl: { label: "Firecrawl", env: "FIRECRAWL_API_KEY" },
};

const QUOTA_BLOCK_SECONDS = 3600; // Auto mode skips a provider this long after its credits end
const quotaKey = (id: ProviderId) => `${id}:quota`;

function readKey(id: ProviderId): string | null {
  const { env } = META[id];
  const key = process.env[env]?.trim();
  if (!key) return null;
  if (/[\s=\"']/.test(key))
    throw new AppError("MALFORMED_SEARCH_KEY", 500, `${env} on the server is malformed. Use only the key value.`);
  return key;
}

function build(id: ProviderId, key: string, job: Job, keyword: string): { url: string; init: RequestInit } {
  const n = Math.min(job.max + 4, 20); // spare results for duplicates
  const rec = job.recency && job.recency !== "any" ? job.recency : null; // focus searches ask for fresh results

  if (id === "tavily") {
    return {
      url: "https://api.tavily.com/search",
      init: {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          query: job.query(keyword),
          search_depth: "basic", // 1 credit per request
          max_results: n,
          include_answer: false,
          include_images: false,
          ...(rec ? { time_range: rec } : {}),
          ...(job.include ? { include_domains: job.include } : {}),
          ...(job.exclude ? { exclude_domains: job.exclude } : {}),
        }),
      },
    };
  }

  if (id === "exa") {
    return {
      url: "https://api.exa.ai/search",
      init: {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": key },
        body: JSON.stringify({
          query: job.query(keyword),
          type: "auto",
          numResults: n,
          contents: { highlights: { maxCharacters: 400 } }, // short snippet used for AI ranking
          ...(rec ? { startPublishedDate: new Date(Date.now() - RECENCY_DAYS[rec] * 86_400_000).toISOString() } : {}),
          ...(job.include ? { includeDomains: job.include } : {}),
          ...(job.exclude ? { excludeDomains: job.exclude } : {}),
        }),
      },
    };
  }

  // Firecrawl v2 search: titles, descriptions and URLs only (no page scraping, so no extra credits)
  return {
    url: "https://api.firecrawl.dev/v2/search",
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        query: job.query(keyword),
        limit: n,
        sources: ["web"],
        ...(rec ? { tbs: FIRECRAWL_TBS[rec] } : {}),
        ...(job.include ? { includeDomains: job.include } : {}),
        ...(job.exclude ? { excludeDomains: job.exclude } : {}),
      }),
    },
  };
}

function parse(id: ProviderId, json: any): { url: any; title: any; snippet: any; date?: any }[] {
  if (id === "tavily")
    return (json?.results ?? []).map((r: any) => ({ url: r?.url, title: r?.title, snippet: r?.content, date: r?.published_date }));
  if (id === "exa")
    return (json?.results ?? []).map((r: any) => ({
      url: r?.url,
      title: r?.title,
      snippet: Array.isArray(r?.highlights) ? r.highlights.join(" ") : r?.text ?? r?.summary,
      date: r?.publishedDate,
    }));
  // firecrawl: data.web[] with url, title, description
  const web = Array.isArray(json?.data?.web) ? json.data.web : Array.isArray(json?.data) ? json.data : [];
  return web.map((r: any) => ({ url: r?.url, title: r?.title, snippet: r?.description ?? r?.snippet }));
}

const clean = (v: unknown) =>
  String(v ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

// Turns a non-OK response into the right error and records the block
async function failFrom(id: ProviderId, res: Response): Promise<never> {
  const { label, env } = META[id];
  const text = await res.text().catch(() => "");

  if (res.status === 401 || res.status === 403)
    throw new AppError("BAD_SEARCH_KEY", 502, `The ${label} API key was rejected. Check ${env}.`);

  const quota =
    res.status === 402 || // Firecrawl: payment required / out of credits
    res.status === 432 || // Tavily: plan usage limit
    res.status === 433 || // Tavily: pay-as-you-go limit
    (res.status === 429 &&
      /credit|quota|billing|usage limit|plan.s (set )?usage|insufficient/i.test(text));

  if (quota) {
    blockFor(quotaKey(id), QUOTA_BLOCK_SECONDS);
    markExhausted(id); // the provider itself says credits are over -> show 0 left on the Credits page
    throw new AppError("QUOTA_EXHAUSTED", 402, `${label} credits are finished. Switch the search source to another tool.`);
  }

  if (res.status === 429) {
    const s = retryAfterSeconds({ headers: res.headers });
    blockFor(id, s);
    throw new AppError("RATE_LIMITED", 429, `${label} limit reached. Try again in ${s}s.`, s);
  }

  throw new AppError("SEARCH_FAILED", 502, `${label} returned an error.`);
}

async function searchOne(id: ProviderId, key: string, job: Job, keyword: string): Promise<Hit[]> {
  const { url, init } = build(id, key, job, keyword);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000), cache: "no-store" });
  } catch (e: any) {
    throw new AppError(
      "SEARCH_UNREACHABLE",
      504,
      e?.name === "TimeoutError" ? `${META[id].label} timed out. Please retry.` : `Could not reach ${META[id].label}.`
    );
  }

  if (!res.ok) return failFrom(id, res);

  const json: any = await res.json().catch(() => null);
  const out: Hit[] = [];
  for (const r of parse(id, json)) {
    const u = r.url ? normalizeUrl(String(r.url)) : null;
    if (!u) continue;
    const date = /^\d{4}-\d{2}-\d{2}/.exec(String(r.date ?? ""))?.[0];
    out.push({ url: u, title: clean(r.title), snippet: clean(r.snippet).slice(0, 200), ...(date ? { date } : {}) });
  }
  return out;
}

// A date-limited search that finds nothing is repeated once without the date limit
async function searchJob(id: ProviderId, key: string, job: Job, keyword: string): Promise<Hit[]> {
  const hits = await searchOne(id, key, job, keyword);
  if (hits.length === 0 && job.recency && job.recency !== "any")
    return searchOne(id, key, { ...job, recency: undefined }, keyword);
  return hits;
}

// One full search (all jobs) on ONE provider. `jobsOverride` = the focus-keyword searches written by Groq.
async function runProvider(id: ProviderId, key: string, keyword: string, variant: number, jobsOverride?: Job[]): Promise<RawResult[]> {
  const jobs = jobsOverride ?? getJobs(variant);
  // All searches run in parallel; one failing search does not break the others
  const settled = await Promise.allSettled(jobs.map((j) => searchJob(id, key, j, keyword)));

  if (settled.length > 0 && settled.every((r) => r.status === "rejected")) {
    const reason = (settled[0] as PromiseRejectedResult).reason;
    throw reason instanceof AppError ? reason : new AppError("SEARCH_FAILED", 502, `${META[id].label} returned an error.`);
  }

  const seenUrl = new Set<string>(); // the same URL is never sent twice, whichever search found it first
  const picked: (Hit & { pos: number; job: number })[] = [];

  jobs.forEach((job, jIdx) => {
    const r = settled[jIdx];
    if (r.status !== "fulfilled") {
      console.warn(`[search] ${id} "${job.id}" failed: ${(r.reason as AppError)?.message ?? "unknown error"}`);
      return;
    }
    const hostCount = new Map<string, number>();
    let kept = 0;
    for (const item of r.value) {
      if (kept >= job.max) break;
      if (seenUrl.has(item.url)) continue;
      const host = new URL(item.url).hostname.replace(/^www\./, "");
      if ((hostCount.get(host) ?? 0) >= job.hostCap) continue;
      seenUrl.add(item.url);
      hostCount.set(host, (hostCount.get(host) ?? 0) + 1);
      picked.push({ ...item, pos: kept, job: jIdx });
      kept++;
    }
  });

  // Mix the platforms: every platform's best result first, then every second-best, and so on
  picked.sort((a, b) => a.pos - b.pos || a.job - b.job);

  return picked.map((h, i) => ({
    url: h.url,
    title: h.title,
    snippet: h.snippet,
    type: classify(h.url),
    order: i,
    ...(jobs[h.job].focus ? { focus: jobs[h.job].focus } : {}),
    ...(h.date ? { date: h.date } : {}),
  }));
}

/**
 * provider = "tavily" | "exa" | "firecrawl"  -> use only that tool (errors are shown to the user)
 * provider = "auto"                          -> Tavily first; when its credits end, Exa; then Firecrawl
 */
export async function searchWeb(
  keyword: string,
  provider: SearchProvider = "auto",
  variant = 0, // 0 = normal search; 1, 2, ... = Refresh rounds that ask a little differently
  jobs?: Job[] // focus-keyword searches; without them the normal platform searches run
): Promise<{ results: RawResult[]; provider: ProviderId }> {
  const auto = provider === "auto";
  // Auto mode only tries tools that still have at least 5 credits (one search) left this month
  const chain: ProviderId[] = auto ? AUTO_ORDER.filter((id) => (autoCandidates() as string[]).includes(id)) : [provider];
  if (auto && chain.length === 0)
    throw new AppError("QUOTA_EXHAUSTED", 402, "No search credits left on any tool. They refresh automatically next month.");

  let configured = 0;
  let lastError: AppError | null = null;
  const waits: number[] = [];

  for (const id of chain) {
    try {
      const key = readKey(id);
      if (!key) {
        if (!auto) throw new AppError("MISSING_SEARCH_KEY", 500, `The server is missing ${META[id].env}.`);
        continue; // Auto mode silently skips tools without a key
      }
      configured++;

      if (auto) {
        const wait = Math.max(blockedFor(id), blockedFor(quotaKey(id)));
        if (wait > 0) {
          waits.push(wait);
          continue;
        }
      } else {
        assertNotBlocked(id); // a manual choice ignores the long "credits finished" block, so a topped-up key works at once
      }

            const results = await runProvider(id, key, keyword, variant, jobs);
     recordSearch(id); // every successful search uses 5 credits of the tool that served it
      void syncTool(id); // then read the real numbers from the provider (at most once a minute)
      return { results, provider: id };
    } catch (e) {
      if (!auto) throw e;
      lastError = e instanceof AppError ? e : new AppError("SEARCH_FAILED", 502, "The search provider returned an error.");
      console.warn(`[search] ${id} failed (${lastError.code}); trying the next provider`);
    }
  }

  if (lastError)
    throw new AppError(lastError.code, lastError.status, `All search sources failed. Last error: ${lastError.message}`, lastError.retryAfter);
  if (configured === 0)
    throw new AppError("MISSING_SEARCH_KEY", 500, "The server has no search API key. Add TAVILY_API_KEY, EXA_API_KEY or FIRECRAWL_API_KEY.");
  const w = Math.min(...waits);
  throw new AppError("RATE_LIMITED", 429, `All search sources are limited right now. Try again in ${w}s.`, w);
}