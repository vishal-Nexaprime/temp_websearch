import fs from "node:fs";
import path from "node:path";

export type ToolId = "tavily" | "exa" | "firecrawl";
export type Mode = "auto" | "manual";

// Auto mode uses the tools in this order, moving on when one has too few credits left
export const TOOL_ORDER: ToolId[] = ["tavily", "exa","firecrawl"];

// Every search uses exactly this many credits from the tool that served it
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
interface ToolState {
  limit: number; // monthly credits entered manually at the start (restored every month)
  used: number; // credits used in the current cycle
  resetDay: number; // day of month (1-28) when credits refresh
  cycleStart: string; // YYYY-MM-DD of the current cycle
  configuredByUser: boolean; // true once the starting credits were entered
  searches: number; // searches made this month
  lastUsedAt: string | null; // ISO time of the last search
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

const DEFAULT_LIMIT: Record<ToolId, number> = { tavily: 1000, exa: 2500, firecrawl: 2000 };

function freshTool(id: ToolId): ToolState {
  return {
    limit: DEFAULT_LIMIT[id],
    used: 0,
    resetDay: 1,
    cycleStart: cycleOf(1).start,
    configuredByUser: false,
    searches: 0,
    lastUsedAt: null,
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
          };
        }
      }
    } catch {
      /* no file yet */
    }
    g.__creditStore = s;
  }
  const s: Store = g.__creditStore;
  // A new month started for a tool -> credits are restored to the starting amount automatically
  let changed = false;
  for (const id of TOOL_ORDER) {
    const c = cycleOf(s.tools[id].resetDay).start;
    if (s.tools[id].cycleStart !== c) {
      s.tools[id].used = 0;
      s.tools[id].searches = 0;
      s.tools[id].cycleStart = c;
      changed = true;
    }
  }
  if (changed) save(s);
  return s;
}

// ---------- reading ----------
const remainingOf = (id: ToolId, s = load()) => Math.max(0, s.tools[id].limit - s.tools[id].used);
const hasCredits = (id: ToolId) => isConfigured(id) && remainingOf(id) >= CREDITS_PER_SEARCH;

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
  setupDone: boolean; // starting credits were entered
  limit: number;
  used: number;
  remaining: number;
  costPerSearch: number;
  searchesLeft: number;
  resetDay: number;
  cycleStart: string;
  refreshDate: string;
  daysToRefresh: number;
  exhausted: boolean;
  searches: number;
  lastUsedAt: string | null;
  low: boolean; // 20% or less of the credits are left
}

export function getStatus() {
  const s = load();
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  const tools: ToolStatus[] = TOOL_ORDER.map((id) => {
    const t = s.tools[id];
    const cyc = cycleOf(t.resetDay);
    const remaining = remainingOf(id, s);
    return {
      id,
      label: LABELS[id].label,
      configured: isConfigured(id),
      setupDone: t.configuredByUser,
      limit: t.limit,
      used: Math.min(t.used, t.limit),
      remaining,
      costPerSearch: CREDITS_PER_SEARCH,
      searchesLeft: Math.floor(remaining / CREDITS_PER_SEARCH),
      resetDay: t.resetDay,
      cycleStart: cyc.start,
      refreshDate: cyc.next,
      daysToRefresh: Math.max(0, Math.round((Date.parse(cyc.next) - today) / 86_400_000)),
      exhausted: remaining < CREDITS_PER_SEARCH,
      searches: t.searches,
      lastUsedAt: t.lastUsedAt,
      low: remaining >= CREDITS_PER_SEARCH && t.limit > 0 && remaining / t.limit <= 0.2,
    };
  });
  const active = s.settings.mode === "auto" ? autoCandidates()[0] ?? null : s.settings.selected;
  return { mode: s.settings.mode, selected: s.settings.selected, active, tools };
}

// ---------- writing ----------
/** Called after every successful search: takes 5 credits from the tool that served it */
export function recordSearch(id: ToolId) {
  const s = load();
  s.tools[id].used += CREDITS_PER_SEARCH;
  s.tools[id].searches += 1;
  s.tools[id].lastUsedAt = new Date().toISOString();
  save(s);
}

/** The provider said "no credits": mark the whole month as used */
export function markExhausted(id: ToolId) {
  const s = load();
  s.tools[id].used = Math.max(s.tools[id].used, s.tools[id].limit);
  save(s);
}

/** One-time starting values typed by the owner. After this the numbers only change through searches. */
export function setupTool(id: ToolId, limit: number, remaining: number, resetDay: number) {
  const s = load();
  const t = s.tools[id];
  if (t.configuredByUser) return false; // starting values can be entered only once
  t.limit = Math.max(0, Math.round(limit));
  t.used = Math.max(0, t.limit - Math.max(0, Math.round(remaining)));
  t.resetDay = Math.min(28, Math.max(1, Math.floor(resetDay)));
  t.cycleStart = cycleOf(t.resetDay).start;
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