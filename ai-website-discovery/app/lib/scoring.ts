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
  date: z.string().optional(), // publish date, YYYY-MM-DD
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

// 5 = published in the last month; if there is no date, use the AI's freshness estimate
export function recency(s: Scored): number {
  const days = (Date.now() - Date.parse(s.date ?? "")) / 86_400_000;
  if (!Number.isFinite(days)) return s.freshness ?? 2.5;
  return days <= 30 ? 5 : days <= 90 ? 4 : days <= 180 ? 3 : days <= 365 ? 2 : 1;
}

// score out of 5: quality 40%, keyword coverage 35%, latest 25%
export function cardScore(s: Scored, matched: number, total: number) {
  const quality = finalScore(s);
  const value = total
    ? quality * 0.4 + (matched / total) * 5 * 0.35 + recency(s) * 0.25
    : quality * 0.7 + recency(s) * 0.3;
  return Math.round(value * 10) / 10;
}

/** Results matching ALL keywords come first, then by score, then newest. */
export function rankResults(items: Scored[], limit?: number, keywords: string[] = []): PublicResult[] {
  const all = items
    .map((i) => {
      const matched = matchKeywords(`${i.title ?? ""} ${i.description} ${i.url}`, keywords, i.matched);
      const full = keywords.length > 0 && matched.length === keywords.length;
      return { ...i, matched, full, score: cardScore(i, matched.length, keywords.length) };
    })
    .filter((i) => i.score > 1)
    .sort((a, b) => Number(b.full) - Number(a.full) || b.score - a.score || (b.date ?? "").localeCompare(a.date ?? ""));

  return all.slice(0, limit ?? envNum("MAX_FINAL_RESULTS", 20)).map((i, idx) => ({
    rank: idx + 1, url: i.url, title: i.title, date: i.date, description: i.description,
    type: i.type, matched: i.matched, score: i.score,
  }));
}