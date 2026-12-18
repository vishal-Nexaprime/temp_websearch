export class AppError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
    public retryAfter?: number
  ) {
    super(message);
  }
}

const g = globalThis as any;
const blocked: Record<string, number> = (g.__blocked ??= {});

const LABELS: Record<string, string> = { groq: "Groq" };

// key examples: "groq", "tavily", "exa", "firecrawl" (short rate-limit block)
export function blockFor(key: string, seconds: number) {
  blocked[key] = Date.now() + seconds * 1000;
}

export function blockedFor(key: string): number {
  return Math.max(0, Math.ceil(((blocked[key] ?? 0) - Date.now()) / 1000));
}

export function assertNotBlocked(key: string) {
  const wait = blockedFor(key);
  if (wait > 0) {
    const who = LABELS[key] ?? "The search source";
    throw new AppError("RATE_LIMITED", 429, `${who} limit reached. Try again in ${wait}s.`, wait);
  }
}

export function retryAfterSeconds(e: any): number {
  const h = e?.headers;
  const v = h?.get?.("retry-after") ?? h?.["retry-after"];
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.ceil(n) : 60;
}