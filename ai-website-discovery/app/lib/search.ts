import { searchWeb } from "./search-provider";
import { evaluateBatch } from "./evaluation";
import { mergePool, rankResults, type Scored } from "./scoring";
import { assertNotBlocked } from "./guard";
import { getSettings } from "./credits";
import { planQueries } from "./query-planner";
import { getFocusJobs } from "./sources";
import type { FocusPlan } from "../types/search";

// What is remembered for a keyword. `pool` holds every scored result (best 100); the list shown is ranked from it.
export interface SearchPayload {
  pool: Scored[];
  found: number; // candidates the search tool returned in the latest round
  groqCalls: number;
  tokens?: number;
  provider?: string; // which search tool served the latest round
  round: number; // 0 = first search, 1 = first refresh, ...
  added: number; // results of the latest refresh that entered the shown list
  noNew: boolean; // the latest refresh found nothing new
  plan?: FocusPlan; // the searches Groq wrote from the focus keywords; reused by Refresh (no extra Groq call)
}

export async function discoverAndRank(
  keyword: string,
  opts: { limit: number; previous?: SearchPayload; focus?: string[]; purpose?: string }
): Promise<SearchPayload> {
  assertNotBlocked("groq");
  const prev = opts.previous;
  const round = prev ? prev.round + 1 : 0;
  const focus = opts.focus ?? [];

  // Focus keywords: Groq writes one search per keyword (once; Refresh reuses the plan)
  let plan = prev?.plan;
  let groqCalls = 0;
  let tokens = 0;
  if (focus.length > 0 && !plan) {
    const planned = await planQueries(keyword, groupKeywords(focus), opts.purpose);
    plan = planned.plan;
    groqCalls += 1;
    tokens += planned.tokens ?? 0;
  }
  const jobs = focus.length > 0 && plan ? getFocusJobs(plan, round) : undefined;

  // which search tool is used (and its credits) is handled inside searchWeb(); each round asks a little differently
  const { mode, selected } = getSettings();
  const { results: raw, provider } = await searchWeb(keyword, mode === "auto" ? "auto" : selected, round, jobs);

  // results we already hold are not sent to Groq again
  const known = new Set((prev?.pool ?? []).map((p) => p.url));
  const fresh = raw.filter((r) => !known.has(r.url));

  if (fresh.length === 0) {
    return {
      pool: prev?.pool ?? [],
      found: raw.length,
      groqCalls,
      tokens: tokens || undefined,
      provider,
      round,
      added: 0,
      noNew: Boolean(prev),
      plan,
    };
  }

  const ev = await evaluateBatch(keyword, fresh, focus.length > 0 ? { focus, purpose: opts.purpose } : undefined); // 1 Groq request for the NEW results only
  groqCalls += 1;
  tokens += ev.tokens ?? 0;
  const pool = mergePool(prev?.pool ?? [], ev.scored); // same URL keeps its higher score

  let added = 0;
  if (prev) {
    const before = new Set(rankResults(prev.pool, opts.limit).map((r) => r.url));
    added = rankResults(pool, opts.limit).filter((r) => !before.has(r.url)).length;
  }
  return { pool, found: raw.length, groqCalls, tokens: tokens || undefined, provider, round, added, noNew: false, plan };
}

// up to 15 keywords become at most 5 searches
function groupKeywords(list: string[]) {
  const size = Math.ceil(list.length / 5);
  const groups: string[] = [];
  for (let i = 0; i < list.length; i += size) groups.push(list.slice(i, i + size).join(", "));
  return groups;
}