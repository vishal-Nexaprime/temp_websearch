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
});
export type Scored = z.infer<typeof ScoreSchema>;

export function finalScore(s: Scored): number {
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

export function rankResults(items: Scored[]): PublicResult[] {
  const showScore = process.env.SHOW_SCORES === "true";
  const minScore = envNum("MIN_SCORE", 2);
  const maxFinal = envNum("MAX_FINAL_RESULTS", 20);
  const MIN_KEEP = 5; // a niche keyword never returns an empty page

  const sorted = items
    .map((i) => ({ ...i, score: finalScore(i) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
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
    ...(showScore ? { score: i.score } : {}),
  }));
}