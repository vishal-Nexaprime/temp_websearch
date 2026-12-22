import { discoverAndRank, type SearchPayload } from "./search";
import { AppError } from "./guard";
import {
  POOL_KEEP,
  bestOf,
  getCampaign,
  loadAll,
  topOf,
  updateCampaign,
  type RunKeyword,
} from "./interval-store";

const TICK_MS = 20_000; // how often the scheduler looks for a search that is due
const RETRY_MS = 5 * 60_000; // a search that failed completely is tried again after this
const MAX_TRIES = 3;

const g = globalThis as any;

/** Starts the timer once per server process. Called from instrumentation.ts and from the API. */
export function startScheduler() {
  if (g.__intervalTimer) return;
  g.__intervalTimer = setInterval(() => void tick(), TICK_MS);
  g.__intervalTimer.unref?.();
  void tick(); // after a restart, anything that became due while the server was off runs now
}

/** One look at all running campaigns: run the search that is due, or finish the interval that has ended */
export async function tick() {
  if (g.__intervalBusy) return; // a search is already running
  g.__intervalBusy = true;
  try {
    for (const c of loadAll()) {
      if (c.status !== "active") continue;
      const now = Date.now();
      const dueAt = c.retryAt ?? c.startAt + c.nextIndex * c.gapMs;
      if (c.nextIndex < c.searches && now >= dueAt && now < c.endAt) await executeRun(c.id);
      else if (now >= c.endAt) finalize(c.id);
    }
  } catch (e: any) {
    console.error("[interval] tick failed:", e?.message);
  } finally {
    g.__intervalBusy = false;
  }
}

async function executeRun(id: string) {
  const c = getCampaign(id);
  if (!c || c.status !== "active") return;
  const slot = c.nextIndex;
  const results: RunKeyword[] = [];
  const pools: Record<string, SearchPayload> = {};

  for (const keyword of c.keywords) {
    const prev = c.pools[keyword];
    const before = new Set(topOf(prev?.pool ?? []).map((x) => x.url));
    try {
      // previous = what is already held: only NEW urls go to Groq, scores merge, the higher score wins
      const payload = await discoverAndRank(keyword, { limit: 10, previous: prev });
      const pool = payload.pool.slice(0, POOL_KEEP); // only the highest ranked are kept
      pools[keyword] = { ...payload, pool, plan: undefined };
      const top = topOf(pool).map((i) => ({ ...i, isNew: Boolean(prev) && !before.has(i.url) }));
      results.push({
        keyword,
        ok: true,
        provider: payload.provider,
        found: payload.found,
        top,
        entered: top.filter((t) => t.isNew).length,
      });
    } catch (e: any) {
      results.push({
        keyword,
        ok: false,
        error: e instanceof AppError ? e.message : "Search failed.",
        top: [],
        entered: 0,
      });
    }
  }

  const ok = results.some((r) => r.ok);
  const firstError = results.find((r) => !r.ok)?.error;
  console.log(`[interval] ${id.slice(0, 6)} search ${slot + 1}/${c.searches} ok=${results.filter((r) => r.ok).length}/${results.length}`);

  // Apply to the newest copy, so a Stop or Delete pressed during the search is respected
  updateCampaign(id, (cur) => {
    const now = Date.now();
    if (!ok) {
      cur.attempts += 1;
      cur.lastError = firstError;
      if (cur.attempts < MAX_TRIES && now + RETRY_MS < cur.endAt) {
        cur.retryAt = now + RETRY_MS; // try this same search again soon
        return;
      }
    } else {
      cur.lastError = undefined;
    }
    Object.assign(cur.pools, pools);
    cur.runs.push({
      index: slot,
      plannedAt: cur.startAt + slot * cur.gapMs,
      ranAt: now,
      tries: cur.attempts + 1,
      keywords: results,
    });
    // next planned search; planned times that already passed (server was off) are skipped, never run in a burst
    const next = Math.min(cur.searches, Math.max(slot + 1, Math.floor((now - cur.startAt) / cur.gapMs) + 1));
    cur.skipped += next - (slot + 1);
    cur.nextIndex = next;
    cur.retryAt = undefined;
    cur.attempts = 0;
  });
}

function finalize(id: string) {
  updateCampaign(id, (cur) => {
    if (cur.status !== "active" || Date.now() < cur.endAt) return;
    cur.status = "completed";
    cur.completedAt = Date.now();
    cur.final = { at: cur.completedAt, best: bestOf(cur) }; // the final, properly ranked list
    cur.pools = {}; // nothing more to compare, free the space
  });
}
