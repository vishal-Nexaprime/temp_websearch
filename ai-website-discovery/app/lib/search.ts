import { searchWeb } from "./search-provider";
import { evaluateBatch } from "./evaluation";
import { rankResults } from "./scoring";
import { assertNotBlocked } from "./guard";
import { getSettings } from "./credits";
import type { PublicResult } from "../types/search";

export interface SearchPayload {
  results: PublicResult[];
  found: number;
  groqCalls: number;
  tokens?: number;
  provider?: string; // which search tool actually served this search
}

export async function discoverAndRank(keyword: string): Promise<SearchPayload> {
  assertNotBlocked("groq");

  // which search tool is used (and its credits) is handled inside searchWeb()
  const { mode, selected } = getSettings();
  const { results: raw, provider: used } = await searchWeb(keyword, mode === "auto" ? "auto" : selected);
  if (raw.length === 0) return { results: [], found: 0, groqCalls: 0, provider: used };

  const { scored, tokens } = await evaluateBatch(keyword, raw); // 1 Groq request for ALL results
  return { results: rankResults(scored), found: raw.length, groqCalls: 1, tokens, provider: used };
}