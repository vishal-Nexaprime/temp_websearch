import { lookup } from "node:dns/promises";
import net from "node:net";
import type { Evidence } from "../types/search";

export function normalizeUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim().replace(/[).,;\]]+$/, ""));
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    u.hash = "";
    ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"].forEach((p) =>
      u.searchParams.delete(p)
    );
    return u.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

function isPrivateIp(ip: string): boolean {
  return (
    /^(10\.|127\.|0\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) ||
    ip === "::1" ||
    /^f[cd]/i.test(ip) ||
    /^fe80/i.test(ip)
  );
}

async function isSafeHost(hostname: string): Promise<boolean> {
  try {
    const ip = net.isIP(hostname) ? hostname : (await lookup(hostname)).address;
    return !isPrivateIp(ip);
  } catch {
    return false;
  }
}

const pick = (html: string, re: RegExp) => html.match(re)?.[1]?.replace(/\s+/g, " ").trim() ?? "";

// Loads the page and extracts title, meta description and headings.
// Returns null if the URL is unsafe, unreachable, not HTML, or returns an error status.
export async function fetchEvidence(url: string, snippet = ""): Promise<Evidence | null> {
  const parsed = new URL(url);
  if (!(await isSafeHost(parsed.hostname))) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; DiscoveryBot/1.0)" },
    });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.includes("text/html")) return null;

    const html = (await res.text()).slice(0, 200_000);
    return {
      url: normalizeUrl(res.url) ?? url,
      https: res.url.startsWith("https:"),
      fetched: true,
      title: pick(html, /<title[^>]*>([^<]*)<\/title>/i),
      metaDescription:
        pick(html, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
        pick(html, /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i),
      headings: [...html.matchAll(/<h[12][^>]*>([^<]{3,120})<\/h[12]>/gi)]
        .slice(0, 6)
        .map((m) => m[1].trim()),
      snippet: snippet.slice(0, 500),
    };
  } catch {
    // Some real sites block bots. Keep them only if Groq's own search results supplied text.
    if (snippet) {
      return {
        url,
        https: url.startsWith("https:"),
        fetched: false,
        title: "",
        metaDescription: "",
        headings: [],
        snippet: snippet.slice(0, 500),
      };
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}