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