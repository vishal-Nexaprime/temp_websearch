import fs from "node:fs";
import path from "node:path";
import { finalScore, rankResults, type Scored } from "./scoring";
import type { SearchPayload } from "./search";

// ---------- settings ----------
export const DURATIONS = {
  "24h": 24 * 3_600_000,
  "1w": 7 * 24 * 3_600_000,
  "2w": 14 * 24 * 3_600_000,
} as const;
export type DurationKey = keyof typeof DURATIONS;
export const SEARCH_COUNTS = [4, 5, 10] as const; // searches per interval the person can choose
export const MAX_KEYWORDS = 5;
export const MAX_ACTIVE = 3; // campaigns running at the same time
export const POOL_KEEP = 25; // best results remembered per keyword (only the top 10 are shown)
export const TOP_N = 10; // rank is out of 10

// ---------- types ----------
export interface TopItem {
  rank: number; // 1-10
  url: string;
  type: string;
  description: string;
  score: number; // out of 10
}
export interface RunItem extends TopItem {
  isNew: boolean; // entered the best 10 in this search (it was not there after the previous search)
}
export interface RunKeyword {
  keyword: string;
  ok: boolean;
  error?: string;
  provider?: string;
  found?: number;
  top: RunItem[];
  entered: number; // how many results newly entered the best 10
}
export interface RunRecord {
  index: number; // which planned search this was (0-based)
  plannedAt: number;
  ranAt: number; // the time the results were displayed
  tries: number;
  keywords: RunKeyword[];
}
export interface BestItem extends TopItem {
  seen: number; // number of searches whose top 10 held this result
}
export interface KeywordBest {
  keyword: string;
  results: BestItem[];
}

export interface Campaign {
  id: string;
  createdAt: number;
  keywords: string[];
  durationKey: DurationKey;
  durationMs: number;
  searches: number; // planned number of searches in the interval
  gapMs: number; // durationMs / searches
  startAt: number; // when the timer starts (epoch ms)
  endAt: number; // startAt + durationMs
  status: "active" | "completed" | "stopped";
  nextIndex: number; // next planned search (0-based)
  retryAt?: number; // a failed search is tried again at this time
  attempts: number; // failed tries of the current search
  skipped: number; // planned searches missed (the server was off)
  lastError?: string;
  runs: RunRecord[];
  pools: Record<string, SearchPayload>; // best results held per keyword
  completedAt?: number;
  stoppedAt?: number;
  final?: { at: number; best: KeywordBest[] }; // frozen when the interval completes
}

// ---------- storage (JSON file; memory copy if the disk is read-only) ----------
const filePath = () => process.env.INTERVALS_FILE ?? path.join(process.cwd(), ".data", "intervals.json");

export function loadAll(): Campaign[] {
  const g = globalThis as any;
  try {
    const raw = JSON.parse(fs.readFileSync(filePath(), "utf8"));
    if (Array.isArray(raw?.campaigns)) {
      g.__intervalMem = raw.campaigns;
      return raw.campaigns as Campaign[];
    }
  } catch {
    /* no file yet */
  }
  return (g.__intervalMem ??= []) as Campaign[];
}

function saveAll(list: Campaign[]) {
  (globalThis as any).__intervalMem = list;
  try {
    const file = filePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ campaigns: list }));
    fs.renameSync(tmp, file);
  } catch {
    /* read-only disk: keep working from memory */
  }
}

export const getCampaign = (id: string) => loadAll().find((c) => c.id === id) ?? null;

export function addCampaign(c: Campaign) {
  saveAll([c, ...loadAll()]);
}

/** Reads the newest copy, lets `fn` change it, saves. Returns false when the campaign no longer exists. */
export function updateCampaign(id: string, fn: (c: Campaign) => void): boolean {
  const list = loadAll();
  const c = list.find((x) => x.id === id);
  if (!c) return false;
  fn(c);
  saveAll(list);
  return true;
}

export function removeCampaign(id: string) {
  saveAll(loadAll().filter((c) => c.id !== id));
}

// ---------- ranking helpers ----------
/** The best 10 of a pool, each with a score out of 10 */
export function topOf(pool: Scored[], n = TOP_N): TopItem[] {
  const byUrl = new Map(pool.map((p) => [p.url, p]));
  return rankResults(pool, n).map((r) => ({
    rank: r.rank,
    url: r.url,
    type: r.type,
    description: r.description,
    score: Math.round(finalScore(byUrl.get(r.url)!) * 2 * 10) / 10, // 0-5 score shown out of 10
  }));
}

/** Best 10 per keyword from what is held now, with the number of searches each result appeared in */
export function bestOf(c: Campaign): KeywordBest[] {
  return c.keywords.map((keyword) => {
    const seen = new Map<string, number>();
    for (const run of c.runs) {
      const k = run.keywords.find((x) => x.keyword === keyword);
      for (const item of k?.top ?? []) seen.set(item.url, (seen.get(item.url) ?? 0) + 1);
    }
    const results = topOf(c.pools[keyword]?.pool ?? []).map((i) => ({ ...i, seen: seen.get(i.url) ?? 0 }));
    return { keyword, results };
  });
}

/** What the browser receives: no raw pools */
export function toPublic(c: Campaign) {
  const { pools, final, ...rest } = c;
  return { ...rest, best: final?.best ?? bestOf(c), completedBest: Boolean(final) };
}
