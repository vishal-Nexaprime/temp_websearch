import { normalizeUrl } from "./url-validation";
import { AppError, assertNotBlocked, blockFor, blockedFor, retryAfterSeconds } from "./guard";
import { getJobs, classify, type Job } from "./sources";
import type { ResultType, SearchProvider } from "../types/search";

export interface RawResult {
  url: string;
  title: string;
  snippet: string;
  type: ResultType;
  order: number; // interleaved position (0 = best); used only for tie-breaks
}

interface Hit {
  url: string;
  title: string;
  snippet: string;
}

type ProviderId = Exclude<SearchProvider, "auto">;

// Auto mode tries them in this order; when one runs out of credits it moves to the next
const AUTO_ORDER: ProviderId[] = ["tavily", "exa", "brave"];

const META: Record<ProviderId, { label: string; env: string }> = {
  tavily: { label: "Tavily", env: "TAVILY_API_KEY" },
  exa: { label: "Exa", env: "EXA_API_KEY" },
  brave: { label: "Brave", env: "BRAVE_API_KEY" },
};

const QUOTA_BLOCK_SECONDS = 3600; // Auto mode skips a provider this long after its credits end
const quotaKey = (id: ProviderId) => `${id}:quota`;

// Brave's free plan allows 1 request per second. All Brave calls are queued through this gate.
const BRAVE_GAP_MS = Number(process.env.BRAVE_MIN_INTERVAL_MS ?? 1100);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function braveSlot() {
  const g = globalThis as any;
  const now = Date.now();
  const at = Math.max(now, g.__braveNext ?? 0);
  g.__braveNext = at + BRAVE_GAP_MS;
  if (at > now) await sleep(at - now);
}

function readKey(id: ProviderId): string | null {
  const { env } = META[id];
  const key = process.env[env]?.trim();
  if (!key) return null;
  if (/[\s=\"']/.test(key))
    throw new AppError("MALFORMED_SEARCH_KEY", 500, `${env} on the server is malformed. Use only the key value.`);
  return key;
}

// Brave has no include/exclude parameters, so domains go into the query as site: operators.
// Brave limits queries to 400 characters, so exclusions are added only while they fit.
function braveQuery(job: Job, keyword: string): string {
  let q = job.query(keyword);
  if (job.include?.length) q += ` (${job.include.map((d) => `site:${d}`).join(" OR ")})`;
  for (const d of job.exclude ?? []) {
    const next = `${q} -site:${d}`;
    if (next.length > 390) break;
    q = next;
  }
  return q.slice(0, 400);
}

function build(id: ProviderId, key: string, job: Job, keyword: string): { url: string; init: RequestInit } {
  const n = Math.min(job.max + 4, 20); // spare results for duplicates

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
          ...(job.include ? { includeDomains: job.include } : {}),
          ...(job.exclude ? { excludeDomains: job.exclude } : {}),
        }),
      },
    };
  }

  const params = new URLSearchParams({
    q: braveQuery(job, keyword),
    count: String(n),
    text_decorations: "false",
  });
  return {
    url: `https://api.search.brave.com/res/v1/web/search?${params.toString()}`,
    init: { method: "GET", headers: { Accept: "application/json", "X-Subscription-Token": key } },
  };
}

function parse(id: ProviderId, json: any): { url: any; title: any; snippet: any }[] {
  if (id === "tavily")
    return (json?.results ?? []).map((r: any) => ({ url: r?.url, title: r?.title, snippet: r?.content }));
  if (id === "exa")
    return (json?.results ?? []).map((r: any) => ({
      url: r?.url,
      title: r?.title,
      snippet: Array.isArray(r?.highlights) ? r.highlights.join(" ") : r?.text ?? r?.summary,
    }));
  return (json?.web?.results ?? []).map((r: any) => ({ url: r?.url, title: r?.title, snippet: r?.description }));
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

  const braveMonthlyLeft = id === "brave" ? (res.headers.get("x-ratelimit-remaining") ?? "").split(",")[1]?.trim() : undefined;
  const quota =
    res.status === 402 ||
    res.status === 432 || // Tavily: plan usage limit
    res.status === 433 || // Tavily: pay-as-you-go limit
    (res.status === 429 &&
      (/credit|quota|billing|usage limit|plan.s (set )?usage|insufficient/i.test(text) || braveMonthlyLeft === "0"));

  if (quota) {
    blockFor(quotaKey(id), QUOTA_BLOCK_SECONDS);
    throw new AppError("QUOTA_EXHAUSTED", 402, `${label} credits are finished. Switch the search source to another tool.`);
  }

  if (res.status === 429) {
    const reset = id === "brave" ? Number((res.headers.get("x-ratelimit-reset") ?? "").split(",")[0]) : NaN;
    const s = Number.isFinite(reset) && reset > 0 ? Math.ceil(reset) : retryAfterSeconds({ headers: res.headers });
    blockFor(id, s);
    throw new AppError("RATE_LIMITED", 429, `${label} limit reached. Try again in ${s}s.`, s);
  }

  throw new AppError("SEARCH_FAILED", 502, `${label} returned an error.`);
}

async function searchOne(id: ProviderId, key: string, job: Job, keyword: string): Promise<Hit[]> {
  const { url, init } = build(id, key, job, keyword);
  let res: Response;
  try {
    if (id === "brave") await braveSlot();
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
    out.push({ url: u, title: clean(r.title), snippet: clean(r.snippet).slice(0, 200) });
  }
  return out;
}

// One full search (all platform jobs) on ONE provider
async function runProvider(id: ProviderId, key: string, keyword: string): Promise<RawResult[]> {
  const jobs = getJobs();
  // All platform searches run in parallel; one failing search does not break the others
  const settled = await Promise.allSettled(jobs.map((j) => searchOne(id, key, j, keyword)));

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
  }));
}

/**
 * provider = "tavily" | "exa" | "brave"  -> use only that tool (errors are shown to the user)
 * provider = "auto"                      -> Tavily first; when its credits end, Exa; then Brave
 */
export async function searchWeb(
  keyword: string,
  provider: SearchProvider = "auto"
): Promise<{ results: RawResult[]; provider: ProviderId }> {
  const auto = provider === "auto";
  const chain: ProviderId[] = auto ? AUTO_ORDER : [provider];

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

      const results = await runProvider(id, key, keyword);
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
    throw new AppError("MISSING_SEARCH_KEY", 500, "The server has no search API key. Add TAVILY_API_KEY, EXA_API_KEY or BRAVE_API_KEY.");
  const w = Math.min(...waits);
  throw new AppError("RATE_LIMITED", 429, `All search sources are limited right now. Try again in ${w}s.`, w);
}