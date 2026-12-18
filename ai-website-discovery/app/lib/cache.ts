import type { SearchPayload } from "./search";

const TTL_MS = Number(process.env.CACHE_TTL_MINUTES ?? 60) * 60_000;
const MAX_ENTRIES = 200;

const g = globalThis as any;
const store: Map<string, { at: number; payload: SearchPayload }> = (g.__searchCache ??= new Map());
const inflight: Map<string, Promise<SearchPayload>> = (g.__searchInflight ??= new Map());

const norm = (k: string) => k.trim().toLowerCase().replace(/\s+/g, " ");

export async function getOrCompute(
  keyword: string,
  refresh: boolean,
  compute: () => Promise<SearchPayload>
): Promise<{ payload: SearchPayload; cached: boolean; cachedAt?: number }> {
  const key = norm(keyword);

  if (!refresh) {
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return { payload: hit.payload, cached: true, cachedAt: hit.at };
  }

  const running = inflight.get(key);
  if (running) return { payload: await running, cached: false }; // same keyword already in progress

  const p = compute().finally(() => inflight.delete(key));
  inflight.set(key, p);
  const payload = await p;

  if (TTL_MS > 0 && payload.results.length > 0) {
    store.set(key, { at: Date.now(), payload });
    if (store.size > MAX_ENTRIES) store.delete(store.keys().next().value as string);
  }
  return { payload, cached: false };
}