import type { ResultType } from "../types/search";

export interface Job {
  id: string;
  max: number; // candidates fetched from this platform search
  hostCap: number; // max candidates from the same website
  query: (keyword: string) => string;
  include?: string[];
  exclude?: string[];
}

const ARTICLE_HOSTS = [
  "medium.com", "dev.to", "freecodecamp.org", "geeksforgeeks.org",
  "hashnode.com", "towardsdatascience.com", "infoq.com", "smashingmagazine.com", "substack.com",
];
const RESEARCH_HOSTS = ["arxiv.org", "researchgate.net", "semanticscholar.org"];

const num = (name: string, dflt: number) => {
  const raw = process.env[name];
  const v = Number(raw);
  return raw !== undefined && raw.trim() !== "" && Number.isFinite(v) ? v : dflt;
};
// Each refresh asks a little differently so the search tools return results we have not seen yet
const variants = () => ["", "alternatives", "top rated", "free open source", "popular recommended", `${new Date().getFullYear()} latest`];

export function getJobs(variant = 0): Job[] {
  const list = variants();
  const mod = list[variant % list.length];
  const q = (base: string) => (mod ? `${base} ${mod}` : base);
  const jobs: Job[] = [
    {
      query: (k) => q(`best ${k} websites tools and applications`),   // websites job
      id: "websites",
      max: num("SEARCH_MAX_RESULTS", 12),
      hostCap: 1,
      
    },
    {
      id: "docs",
      max: num("DOCS_COUNT", 4),
      hostCap: 2,
      query: (k) => `${k} official documentation tutorial guide`,
      exclude: [...ARTICLE_HOSTS, ...RESEARCH_HOSTS, "linkedin.com", "youtube.com", "wikipedia.org"],
    },
    {
      id: "reference",
      max: num("REFERENCE_COUNT", 2),
      hostCap: 2,
      query: (k) => k,
      include: ["wikipedia.org", ...RESEARCH_HOSTS],
    },
    {
      id: "articles",
      max: num("ARTICLES_COUNT", 4),
      hostCap: 2,
      query:(k) => q(`${k} guide explained`), 
      include: ARTICLE_HOSTS,
    },
    {
      id: "linkedin",
      max: num("LINKEDIN_COUNT", 3),
      hostCap: 3,
      query: (k) => q(`${k} article guide`),
      include: ["linkedin.com"],
    },
  ];
  return jobs.filter((j) => j.max > 0);
}

const HOSTS: [string[], ResultType][] = [
  [["wikipedia.org"], "Encyclopedia"],
  [["arxiv.org", "researchgate.net", "semanticscholar.org", "ieee.org", "acm.org", "nature.com", "sciencedirect.com"], "Research"],
  [["linkedin.com"], "LinkedIn"],
  [["github.com", "gitlab.com"], "Code"],
  [["youtube.com", "youtu.be", "vimeo.com"], "Video"],
  [["stackoverflow.com", "stackexchange.com", "quora.com", "reddit.com"], "Discussion"],
  [["npmjs.com", "pypi.org", "crates.io", "packagist.org", "rubygems.org"], "Package"],
  [ARTICLE_HOSTS, "Article"],
];

// Label from the URL alone (no Groq tokens)
export function classify(url: string): ResultType {
  let host = "";
  let path = "";
  try {
    const u = new URL(url);
    host = u.hostname.replace(/^www\./, "");
    path = u.pathname.toLowerCase();
  } catch {
    return "Website";
  }
  if (path.endsWith(".pdf")) return "PDF";
  for (const [list, type] of HOSTS) {
    if (list.some((h) => host === h || host.endsWith("." + h))) return type;
  }
  if (
    /^(docs|developer|developers|learn)\./.test(host) ||
    host === "developer.mozilla.org" ||
    /\/(docs|documentation|tutorial|tutorials|guide|guides|learn|reference)(\/|$)/.test(path)
  )
    return "Documentation";
  if (/\/(blog|article|articles|news|post|posts)(\/|$)/.test(path)) return "Article";
  return "Website";
}