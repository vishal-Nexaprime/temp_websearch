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
// How recent the results for one focus keyword should be
export type Recency = "week" | "month" | "year" | "any";

// One search query that Groq wrote for one focus keyword
export interface PlanQuery {
  q: string; // the query sent to the search tool
  focus: string; // the focus keyword it serves
  recency: Recency;
}

export interface FocusPlan {
  topic: string;
  focus: string[];
  purpose?: string;
  queries: PlanQuery[];
  planner: "groq" | "fallback"; // fallback = Groq could not plan, simple queries were built instead
}

export interface PublicResult {
  rank: number; // single overall rank
  url: string;
  title?: string;
  date?: string;
  description: string;
  type: string;
  score?: number; // only present when SHOW_SCORES=true
  matched?: string[]; // focus keywords this result really covers (only when focus keywords were set)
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
  planner?: "groq" | "fallback"; // only when focus keywords were set
  queries?: { q: string; focus: string }[]; // the searches Groq wrote from the focus keywords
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