import { TOOL_ORDER, applyBalance, applySync, applySyncError, isConfigured, type ToolId } from "./credits";

// Reads the real credit numbers from each provider's own account API (server side only, keys never reach the browser).
// Tavily and Firecrawl work with the normal API key. Exa only exposes its balance through a separate
// "service key" (Team Management API); without EXA_SERVICE_KEY, Exa keeps the one-time typed numbers.

const TTL_MS = 60_000; // normal minimum gap between reads of the same tool (Tavily allows 10 reads / 10 min)
const FORCE_GAP_MS = 10_000; // minimum gap even when the Refresh button is pressed

const g = globalThis as any;
const lastRun: Record<string, number> = (g.__creditSyncAt ??= {});
const running: Record<string, Promise<void> | undefined> = (g.__creditSyncRun ??= {});

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

async function getJson(url: string, headers: Record<string, string>): Promise<any> {
  const res = await fetch(url, {
    headers: { Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(8_000),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(
      res.status === 401 || res.status === 403
        ? "key rejected by the provider"
        : res.status === 429
        ? "provider rate limit, will retry"
        : `provider returned HTTP ${res.status}`
    );
  }
  return res.json();
}

const resetDayFromEnv = (name: string) => Math.min(28, Math.max(1, Math.floor(Number(process.env[name])) || 1));

// Tavily: GET /usage -> account.plan_usage / account.plan_limit. No renewal date is returned, so the monthly
// refresh is assumed on TAVILY_RESET_DAY (default: the 1st).
async function syncTavily(key: string) {
  const j = await getJson("https://api.tavily.com/usage", { Authorization: `Bearer ${key}` });
  const limit = num(j?.account?.plan_limit) ?? num(j?.key?.limit);
  const used = num(j?.account?.plan_usage) ?? num(j?.key?.usage);
  if (limit === null || used === null) throw new Error("unexpected usage response");
  applySync("tavily", { limit, used, refreshAt: null, refreshKind: "assumed", resetDay: resetDayFromEnv("TAVILY_RESET_DAY") });
}

// Firecrawl: GET /v2/team/credit-usage -> remainingCredits, planCredits, billingPeriodEnd (null on the free plan)
async function syncFirecrawl(key: string) {
  const j = await getJson("https://api.firecrawl.dev/v2/team/credit-usage", { Authorization: `Bearer ${key}` });
  const d = j?.data ?? j;
  const remaining = num(d?.remainingCredits ?? d?.remaining_credits);
  const plan = num(d?.planCredits ?? d?.plan_credits);
  if (remaining === null) throw new Error("unexpected credit response");
  const limit = Math.max(plan ?? remaining, remaining); // coupons / packs can push remaining above the plan
  const end = d?.billingPeriodEnd ?? d?.billing_period_end;
  const refreshAt = typeof end === "string" && end.length >= 10 ? end.slice(0, 10) : null;
  applySync("firecrawl", {
    limit,
    used: limit - remaining,
    refreshAt,
    refreshKind: refreshAt ? "api" : "none", // no billing period = free plan credits do not renew
  });
}

// Exa: team balance in USD, needs the separate service key
async function syncExa(serviceKey: string) {
  const j = await getJson("https://admin-api.exa.ai/team-management/credits", { "x-api-key": serviceKey });
  const usd = num(j?.credits_usd);
  if (usd === null) throw new Error("unexpected balance response");
  applyBalance("exa", usd);
}

export async function syncTool(id: ToolId, force = false): Promise<void> {
  if (!isConfigured(id)) return;
  const exaService = process.env.EXA_SERVICE_KEY?.trim();
  if (id === "exa" && !exaService) return;

  if (running[id]) return running[id];
  if (Date.now() - (lastRun[id] ?? 0) < (force ? FORCE_GAP_MS : TTL_MS)) return;
  lastRun[id] = Date.now(); // set first, so a failing provider is not hammered either

  running[id] = (async () => {
    try {
      if (id === "tavily") await syncTavily(process.env.TAVILY_API_KEY!.trim());
      else if (id === "firecrawl") await syncFirecrawl(process.env.FIRECRAWL_API_KEY!.trim());
      else await syncExa(exaService!);
    } catch (e: any) {
      applySyncError(id, `Could not read credits: ${e?.message ?? "unknown error"}`);
    } finally {
      running[id] = undefined;
    }
  })();
  return running[id];
}

export async function syncAll(force = false): Promise<void> {
  await Promise.all(TOOL_ORDER.map((id) => syncTool(id, force)));
}