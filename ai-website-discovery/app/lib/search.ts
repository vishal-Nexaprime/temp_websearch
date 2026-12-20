import { searchWeb } from "./search-provider";
import { evaluateBatch } from "./evaluation";
import { mergePool, rankResults, type Scored } from "./scoring";
import { assertNotBlocked } from "./guard";
import { getSettings } from "./credits";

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
}

export async function discoverAndRank(
  keyword: string,
  opts: { limit: number; previous?: SearchPayload }
): Promise<SearchPayload> {
  assertNotBlocked("groq");
  const prev = opts.previous;
  const round = prev ? prev.round + 1 : 0;

  // which search tool is used (and its credits) is handled inside searchWeb(); each round asks a little differently
  const { mode, selected } = getSettings();
  const { results: raw, provider } = await searchWeb(keyword, mode === "auto" ? "auto" : selected, round);

  // results we already hold are not sent to Groq again
  const known = new Set((prev?.pool ?? []).map((p) => p.url));
  const fresh = raw.filter((r) => !known.has(r.url));

  if (fresh.length === 0) {
    return {
      pool: prev?.pool ?? [],
      found: raw.length,
      groqCalls: 0,
      provider,
      round,
      added: 0,
      noNew: Boolean(prev),
    };
  }

  const { scored, tokens } = await evaluateBatch(keyword, fresh); // 1 Groq request for the NEW results only
  const pool = mergePool(prev?.pool ?? [], scored); // same URL keeps its higher score

  let added = 0;
  if (prev) {
    const before = new Set(rankResults(prev.pool, opts.limit).map((r) => r.url));
    added = rankResults(pool, opts.limit).filter((r) => !before.has(r.url)).length;
  }
  return { pool, found: raw.length, groqCalls: 1, tokens, provider, round, added, noNew: false };
}