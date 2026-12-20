export type ResultType =
  | "Documentation"
  | "Article"
  | "Encyclopedia"
  | "Research"
  | "PDF"
  | "Code"
  | "LinkedIn"
  | "Video"
  | "Discussion"
  | "Package"
  | "Website";


export type SearchProvider = "auto" | "tavily" | "exa" | "firecrawl";
export interface PublicResult {
  rank: number; // single overall rank
  url: string;
  description: string;
  type: string;
  score?: number; // only present when SHOW_SCORES=true
}

export interface SearchMeta {
  source: "live" | "cached" | "demo";
  durationMs: number;
  found: number;
  groqCalls: number;
  tokens?: number;
  cachedAt?: number;
  provider?: string;
  round?: number; // 0 = first search, 1+ = number of refreshes
  added?: number; // results of the latest refresh that entered the list
  noNew?: boolean; // the latest refresh found nothing new
  poolSize?: number; // results held for this keyword (the list shows the best of them
}

export interface SearchResponse {
  keyword: string;
  demo?: boolean;
  results: PublicResult[];
  meta?: SearchMeta;
}

// Kept so url-validation.ts still compiles
export interface Evidence {
  url: string;
  https: boolean;
  fetched: boolean;
  title: string;
  metaDescription: string;
  headings: string[];
  snippet: string;
}