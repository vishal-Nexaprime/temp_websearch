import type { PublicResult } from "../types/search";

// Sample data only. These are NOT live search results.
export function demoResults(keyword: string): PublicResult[] {
  return [
    { rank: 1, url: "https://example.com/docs", type: "Documentation", description: `Sample: documentation for "${keyword}".` },
    { rank: 2, url: "https://example.com/app", type: "Website", description: "Sample: an application related to the keyword." },
    { rank: 3, url: "https://example.com/wiki", type: "Encyclopedia", description: "Sample: an encyclopedia-style overview." },
    { rank: 4, url: "https://example.com/article", type: "Article", description: "Sample: an in-depth article." },
    { rank: 5, url: "https://example.com/repo", type: "Code", description: "Sample: a learning repository." },
    { rank: 6, url: "https://example.com/post", type: "LinkedIn", description: "Sample: a LinkedIn-style post." },
  ];
}