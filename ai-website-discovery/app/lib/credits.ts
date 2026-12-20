import fs from "node:fs";
import path from "node:path";

export type ToolId = "tavily" | "exa" | "firecrawl";
export type Mode = "auto" | "manual";

// Auto mode uses the tools in this order, moving on when one has too few credits left
export const TOOL_ORDER: ToolId[] = ["tavily", "exa", "firecrawl"];

// Every search uses exactly this many credits from the tool that served it (local estimate between syncs)
export const CREDITS_PER_SEARCH = 5;

const LABELS: Record<ToolId, { label: string; env: string }> = {
  tavily: { label: "Tavily", env: "TAVILY_API_KEY" },
  exa: { label: "Exa", env: "EXA_API_KEY" },
  firecrawl: { label: "Firecrawl", env: "FIRECRAWL_API_KEY" },
};

export const isConfigured = (id: ToolId) => Boolean(process.env[LABELS[id].env]?.trim());
export const anyConfigured = () => TOOL_ORDER.some(isConfigured);
export const costPerSearch = (_id?: ToolId) => CREDITS_PER_SEARCH;

// ---------- storage (JSON file; falls back to memory if the disk is read-only) ----------
export type RefreshKind = "api" | "assumed" | "none";

interface ToolState {
  limit: number; // credits for the cycle (from the provider when synced, otherwise typed once)
  used: number; // credits used in the current cycle
  resetDay: number; // day of month (1-28) used when the provider gives no refresh date
  cycleStart: string; // YYYY-MM-DD of the current local cycle
  configuredByUser: boolean; // true once the starting credits were typed (only needed when no API sync exists)
  searches: number; // searches made this month
  lastUsedAt: string | null; // ISO time of the last search
  source: "api" | "local"; // where limit/used come from
  syncedAt: string | null; // ISO time of the last successful read from the provider
  syncError: string | null; // last sync problem (never contains keys)
  refreshAt: string | null; // YYYY-MM-DD refresh date reported by the provider
  refreshKind: RefreshKind; // api = from provider, assumed = monthly on resetDay, none = does not refresh
  balanceUsd: number | null; // Exa team balance in USD (only with EXA_SERVICE_KEY)
}
interface Store {
  settings: { mode: Mode; selected: ToolId };
  tools: Record<ToolId, ToolState>;
}

const filePath = () => process.env.CREDITS_FILE ?? path.join(process.cwd(), ".data", "credits.json");

function cycleOf(resetDay: number, now = new Date()) {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const start = new Date(Date.UTC(y, now.getUTCDate() >= resetDay ? m : m - 1, resetDay));
  const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, resetDay));
  return { start: start.toISOString().slice(0, 10), next: next.toISOString().slice(0, 10) };
}

const DEFAULT_LIMIT: Record<ToolId, number> = { tavily: 1000, exa: 1000, firecrawl: 500 };

function freshTool(id: ToolId): ToolState {
  return {
    limit: DEFAULT_LIMIT[id],
    used: 0,
    resetDay: 1,
    cycleStart: cycleOf(1).start,
    configuredByUser: false,
    searches: 0,
    lastUsedAt: null,
    source: "local",
    syncedAt: null,
    syncError: null,
    refreshAt: null,
    refreshKind: "assumed",
    balanceUsd: null,
  };
}

function fresh(): Store {
  return {
    settings: { mode: "auto", selected: "tavily" },
    tools: { tavily: freshTool("tavily"), exa: freshTool("exa"), firecrawl: freshTool("firecrawl") },
  };
}

function save(s: Store) {
  try {
    const file = filePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
    fs.renameSync(tmp, file);
  } catch {
    /* read-only disk: keep working from memory */
  }
}

function load(): Store {
  const g = globalThis as any;
  if (!g.__creditStore) {
    const s = fresh();
    try {
      const raw = JSON.parse(fs.readFileSync(filePath(), "utf8"));
      if (raw?.settings?.mode === "manual") s.settings.mode = "manual";
      if (TOOL_ORDER.includes(raw?.settings?.selected)) s.settings.selected = raw.settings.selected;
      for (const id of TOOL_ORDER) {
        const t = raw?.tools?.[id];
        if (t && Number.isFinite(t.limit) && Number.isFinite(t.used) && typeof t.cycleStart === "string") {
          s.tools[id] = {
            limit: Math.max(0, t.limit),
            used: Math.max(0, t.used),
            resetDay: Math.min(28, Math.max(1, Math.floor(Number(t.resetDay) || 1))),
            cycleStart: t.cycleStart,
            configuredByUser: Boolean(t.configuredByUser),
            searches: Math.max(0, Math.floor(Number(t.searches) || 0)),
            lastUsedAt: typeof t.lastUsedAt === "string" ? t.lastUsedAt : null,
            source: t.source === "api" ? "api" : "local",
            syncedAt: typeof t.syncedAt === "string" ? t.syncedAt : null,
            syncError: typeof t.syncError === "string" ? t.syncError : null,
            refreshAt: typeof t.refreshAt === "string" ? t.refreshAt : null,
            refreshKind: t.refreshKind === "api" || t.refreshKind === "none" ? t.refreshKind : "assumed",
            balanceUsd: Number.isFinite(t.balanceUsd) ? t.balanceUsd : null,
          };
        }
      }
    } catch {
      /* no file yet */
    }
    g.__creditStore = s;
  }
  const s: Store = g.__creditStore;
  // Local monthly reset, only for tools whose numbers are NOT read from the provider
  let changed = false;
  for (const id of TOOL_ORDER) {
    const t = s.tools[id];
    if (t.source === "api") continue;
    const c = cycleOf(t.resetDay).start;
    if (t.cycleStart !== c) {
      t.used = 0;
      t.searches = 0;
      t.cycleStart = c;
      changed = true;
    }
  }
  if (changed) save(s);
  return s;
}

// ---------- reading ----------
const remainingOf = (id: ToolId, s = load()) => Math.max(0, s.tools[id].limit - s.tools[id].used);
const hasCredits = (id: ToolId) => {
  const t = load().tools[id];
  if (!isConfigured(id)) return false;
  if (id === "exa" && t.balanceUsd !== null && t.balanceUsd <= 0) return false; // real balance says empty
  return remainingOf(id) >= CREDITS_PER_SEARCH;
};

export function getSettings() {
  return { ...load().settings };
}

/** Tools Auto mode may use right now, in priority order */
export function autoCandidates(): ToolId[] {
  return TOOL_ORDER.filter(hasCredits);
}

/** The tool a search should use now, or null if none has credits */
export function pickTool(): ToolId | null {
  const s = load();
  return s.settings.mode === "auto" ? autoCandidates()[0] ?? null : s.settings.selected;
}

export interface ToolStatus {
  id: ToolId;
  label: string;
  configured: boolean;
  setupDone: boolean; // numbers known: read from the provider or typed once
  needsSetup: boolean; // no API sync possible and nothing typed yet
  source: "api" | "local";
  syncedAt: string | null;
  syncError: string | null;
  limit: number;
  used: number;
  remaining: number;
  costPerSearch: number;
  searchesLeft: number;
  resetDay: number;
  cycleStart: string;
  refreshKind: RefreshKind;
  refreshDate: string | null;
  daysToRefresh: number | null;
  exhausted: boolean;
  searches: number;
  lastUsedAt: string | null;
  low: boolean; // 20% or less of the credits are left
  balanceUsd: number | null;
}

export function getStatus() {
  const s = load();
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  const tools: ToolStatus[] = TOOL_ORDER.map((id) => {
    const t = s.tools[id];
    const remaining = remainingOf(id, s);
    const refreshDate =
      t.refreshKind === "none" ? null : t.refreshKind === "api" && t.refreshAt ? t.refreshAt : cycleOf(t.resetDay).next;
    const exhaustedByBalance = id === "exa" && t.balanceUsd !== null && t.balanceUsd <= 0;
    return {
      id,
      label: LABELS[id].label,
      configured: isConfigured(id),
      setupDone: t.source === "api" || t.configuredByUser,
      needsSetup: t.source !== "api" && !t.configuredByUser,
      source: t.source,
      syncedAt: t.syncedAt,
      syncError: t.syncError,
      limit: t.limit,
      used: Math.min(t.used, t.limit),
      remaining,
      costPerSearch: CREDITS_PER_SEARCH,
      searchesLeft: Math.floor(remaining / CREDITS_PER_SEARCH),
      resetDay: t.resetDay,
      cycleStart: cycleOf(t.resetDay).start,
      refreshKind: t.refreshKind,
      refreshDate,
      daysToRefresh: refreshDate ? Math.max(0, Math.round((Date.parse(refreshDate) - today) / 86_400_000)) : null,
      exhausted: remaining < CREDITS_PER_SEARCH || exhaustedByBalance,
      searches: t.searches,
      lastUsedAt: t.lastUsedAt,
      low: remaining >= CREDITS_PER_SEARCH && t.limit > 0 && remaining / t.limit <= 0.2,
      balanceUsd: t.balanceUsd,
    };
  });
  const active = s.settings.mode === "auto" ? autoCandidates()[0] ?? null : s.settings.selected;
  return { mode: s.settings.mode, selected: s.settings.selected, active, tools };
}

// ---------- writing ----------
/** Called after every successful search: takes 5 credits locally until the next sync corrects it */
export function recordSearch(id: ToolId) {
  const s = load();
  s.tools[id].used += CREDITS_PER_SEARCH;
  s.tools[id].searches += 1;
  s.tools[id].lastUsedAt = new Date().toISOString();
  save(s);
}

/** The provider said "no credits": mark the whole cycle as used */
export function markExhausted(id: ToolId) {
  const s = load();
  s.tools[id].used = Math.max(s.tools[id].used, s.tools[id].limit);
  save(s);
}

/** Real numbers read from the provider (see credit-sync.ts) */
export function applySync(
  id: ToolId,
  d: { limit: number; used: number; refreshAt: string | null; refreshKind: RefreshKind; resetDay?: number }
) {
  const s = load();
  const t = s.tools[id];
  t.limit = Math.max(0, Math.round(d.limit));
  t.used = Math.min(t.limit, Math.max(0, Math.round(d.used)));
  t.source = "api";
  t.syncedAt = new Date().toISOString();
  t.syncError = null;
  t.refreshAt = d.refreshAt;
  t.refreshKind = d.refreshKind;
  if (d.resetDay) t.resetDay = Math.min(28, Math.max(1, Math.floor(d.resetDay)));
  save(s);
}

/** Exa only: the team balance in USD */
export function applyBalance(id: ToolId, usd: number) {
  const s = load();
  s.tools[id].balanceUsd = usd;
  s.tools[id].syncedAt = new Date().toISOString();
  s.tools[id].syncError = null;
  save(s);
}

export function applySyncError(id: ToolId, message: string) {
  const s = load();
  s.tools[id].syncError = message.slice(0, 160);
  save(s);
}

/** One-time typed values. Only for tools that cannot be read from the provider (Exa without a service key). */
export function setupTool(id: ToolId, limit: number, remaining: number, resetDay: number) {
  const s = load();
  const t = s.tools[id];
  if (t.configuredByUser || t.source === "api") return false;
  t.limit = Math.max(0, Math.round(limit));
  t.used = Math.max(0, t.limit - Math.max(0, Math.round(remaining)));
  t.resetDay = Math.min(28, Math.max(1, Math.floor(resetDay)));
  t.cycleStart = cycleOf(t.resetDay).start;
  t.refreshKind = "assumed";
  t.configuredByUser = true;
  save(s);
  return true;
}

export function setMode(mode: Mode) {
  const s = load();
  s.settings.mode = mode;
  save(s);
}

export function selectTool(id: ToolId) {
  const s = load();
  s.settings.selected = id;
  s.settings.mode = "manual";
  save(s);
}

/** Switch button on the first page: go to the next tool that has a key and credits, cyclic. */
export function nextTool(): { changed: boolean } {
  const s = load();
  const base: ToolId = s.settings.mode === "auto" ? autoCandidates()[0] ?? s.settings.selected : s.settings.selected;
  const start = TOOL_ORDER.indexOf(base);
  for (let step = 1; step < TOOL_ORDER.length; step++) {
    const id = TOOL_ORDER[(start + step) % TOOL_ORDER.length];
    if (hasCredits(id)) {
      s.settings.selected = id;
      s.settings.mode = "manual";
      save(s);
      return { changed: true };
    }
  }
  return { changed: false };
}