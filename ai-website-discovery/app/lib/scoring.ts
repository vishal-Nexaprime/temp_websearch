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
  title: z.string().optional(),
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

export function matchKeywords(text: string, keywords: string[], known: string[] = []) {
  const split = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}+#]+/u).filter(Boolean);
  const words = new Set(split(text));
  return keywords.filter((k) => known.includes(k) || split(k).every((w) => words.has(w)));
}

// score out of 5: 70% quality, 30% keywords covered (5 matches = full marks)
export function cardScore(quality: number, matched: number, total: number) {
  const score = total ? quality * 0.7 + Math.min(1, matched / Math.min(total, 5)) * 1.5 : quality;
  return Math.round(score * 10) / 10;
}

/** limit = how many results the person asked to see. Results scoring 1 or less are hidden. */
export function rankResults(items: Scored[], limit?: number, keywords: string[] = []): PublicResult[] {
  const all = items
    .map((i) => {
      const matched = matchKeywords(`${i.title ?? ""} ${i.description} ${i.url}`, keywords, i.matched);
      return { ...i, matched, score: cardScore(finalScore(i), matched.length, keywords.length) };
    })
    .filter((i) => i.score > 1)
    .sort((a, b) => b.score - a.score || b.matched.length - a.matched.length || a.order - b.order);

  return all.slice(0, limit ?? envNum("MAX_FINAL_RESULTS", 20)).map((i, idx) => ({
    rank: idx + 1, url: i.url, title: i.title, description: i.description,
    type: i.type, matched: i.matched, score: i.score,
  }));
}