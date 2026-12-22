import { z } from "zod";
import type { PublicResult } from "../types/search";

const score = z.number().min(0).max(5);

export const ScoreSchema = z.object({
  url: z.string().url(),
  type: z.string(),
  order: z.number(),
  description: z.string().trim().min(1).max(220),
  keywordRelevance: score,
  semanticRelevance: score,
  sourceReliability: score,
  resourceTypeMatch: score,
  // only set when the person gave focus keywords
  focusMatch: score.optional(),
  freshness: score.optional(),
  matched: z.array(z.string()).optional(),
});
export type Scored = z.infer<typeof ScoreSchema>;

export function finalScore(s: Scored): number {
  // Focus keywords given: how well a result covers them and how fresh it is count too
  if (s.focusMatch !== undefined) {
    const t =
      s.keywordRelevance * 0.2 +
      s.focusMatch * 0.25 +
      s.semanticRelevance * 0.25 +
      (s.freshness ?? 2.5) * 0.1 +
      s.sourceReliability * 0.12 +
      s.resourceTypeMatch * 0.08;
    return Math.round(t * 100) / 100;
  }
  const total =
    s.keywordRelevance * 0.4 +
    s.semanticRelevance * 0.35 +
    s.sourceReliability * 0.15 +
    s.resourceTypeMatch * 0.1;
  return Math.round(total * 100) / 100;
}

const envNum = (name: string, dflt: number) => {
  const raw = process.env[name];
  const v = Number(raw);
  return raw !== undefined && raw.trim() !== "" && Number.isFinite(v) ? v : dflt;
};

/**
 * Joins the results already held for a keyword with newly scored ones.
 * The same URL is kept once, with its HIGHER score. Only the best `cap` entries are remembered.
 */
export function mergePool(previous: Scored[], incoming: Scored[], cap = 100): Scored[] {
  const best = new Map<string, Scored>();
  for (const item of [...previous, ...incoming]) {
    const old = best.get(item.url);
    if (!old || finalScore(item) > finalScore(old)) best.set(item.url, item);
  }
  return [...best.values()].sort((a, b) => finalScore(b) - finalScore(a)).slice(0, cap);
}

/** limit = how many results the person asked to see (3-50). Without it the MAX_FINAL_RESULTS setting is used. */
export function rankResults(items: Scored[], limit?: number): PublicResult[] {
  const showScore = process.env.SHOW_SCORES === "true";
  const minScore = envNum("MIN_SCORE", 2);
  const maxFinal = limit ?? envNum("MAX_FINAL_RESULTS", 20);
  const MIN_KEEP = Math.min(5, maxFinal); // a niche keyword never returns an empty page

  const sorted = items
    .map((i) => ({ ...i, score: finalScore(i) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.focusMatch ?? 0) - (a.focusMatch ?? 0) ||
        b.keywordRelevance - a.keywordRelevance ||
        b.sourceReliability - a.sourceReliability ||
        a.order - b.order ||
        a.url.localeCompare(b.url)
    );

  const good = sorted.filter((i) => i.score >= minScore);
  const kept = (good.length >= MIN_KEEP ? good : sorted.slice(0, MIN_KEEP)).slice(0, maxFinal);

  return kept.map((i, idx) => ({
    rank: idx + 1, // one overall ranking
    url: i.url,
    description: i.description,
    type: i.type,
    ...(i.matched && i.matched.length ? { matched: i.matched } : {}),
    ...(showScore ? { score: i.score } : {}),
  }));
}