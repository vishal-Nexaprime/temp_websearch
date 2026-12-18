import fs from "node:fs";
import path from "node:path";
import { getJobs } from "./sources";

export type ToolId = "tavily" | "exa" | "firecrawl";
export type Mode = "auto" | "manual";

// Auto mode uses the tools in this order, moving on when one has no credits left this month
export const TOOL_ORDER: ToolId[] = ["tavily", "exa", "firecrawl"];

const num = (name: string, dflt: number) => {
  const raw = process.env[name];
  const v = Number(raw);
  return raw !== undefined && raw.trim() !== "" && Number.isFinite(v) && v >= 0 ? v : dflt;
};

interface ToolDef {
  label: string;
  env: string; // API key variable
  limit: number; // free credits per month
  requestCost: number; // credits one API request uses
  resetDay: number; // day of month (1-28) when the credits refresh
}

// Every value can be changed in .env.local, e.g. TAVILY_MONTHLY_CREDITS=1000, TAVILY_RESET_DAY=15
export function toolDef(id: ToolId): ToolDef {
  const P = id.toUpperCase();
  const base = {
    tavily: { label: "Tavily", env: "TAVILY_API_KEY", limit: 1000, requestCost: 1 },
    exa: { label: "Exa", env: "EXA_API_KEY", limit: 2500, requestCost: 1 },
    firecrawl: { label: "Firecrawl", env: "FIRECRAWL_API_KEY", limit: 1000, requestCost: 2 },
  }[id];
  return {
    ...base,
    limit: num(`${P}_MONTHLY_CREDITS`, base.limit),
    requestCost: num(`${P}_REQUEST_COST`, base.requestCost),
    resetDay: Math.min(28, Math.max(1, Math.floor(num(`${P}_RESET_DAY`, 1)))),
  };
}

export const isConfigured = (id: ToolId) => Boolean(process.env[toolDef(id).env]?.trim());
export const anyConfigured = () => TOOL_ORDER.some(isConfigured);

// One user search = one request per platform job (websites, docs, reference, articles, linkedin)
export const costPerSearch = (id: ToolId) => Math.max(1, getJobs().length * toolDef(id).requestCost);

// ---------- monthly cycle (UTC) ----------
function cycleOf(resetDay: number, now = new Date()) {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const start = new Date(Date.UTC(y, now.getUTCDate() >= resetDay ? m : m - 1, resetDay));
  const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, resetDay));
  return { start: start.toISOString().slice(0, 10), next: next.toISOString().slice(0, 10) };
}

// ---------- storage (JSON file; falls back to memory if the disk is read-only) ----------
interface Store {
  settings: { mode: Mode; selected: ToolId };
  usage: Record<ToolId, { used: number; cycleStart: string }>;
}

const filePath = () => process.env.CREDITS_FILE ?? path.join(process.cwd(), ".data", "credits.json");

function fresh(): Store {
  const mk = (id: ToolId) => ({ used: 0, cycleStart: cycleOf(toolDef(id).resetDay).start });
  return {
    settings: { mode: "auto", selected: "tavily" },
    usage: { tavily: mk("tavily"), exa: mk("exa"), firecrawl: mk("firecrawl") },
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
    let s = fresh();
    try {
      const raw = JSON.parse(fs.readFileSync(filePath(), "utf8"));
      s = {
        settings: {
          mode: raw?.settings?.mode === "manual" ? "manual" : "auto",
          selected: TOOL_ORDER.includes(raw?.settings?.selected) ? raw.settings.selected : "tavily",
        },
        usage: { ...s.usage },
      };
      for (const id of TOOL_ORDER) {
        const u = raw?.usage?.[id];
        if (u && Number.isFinite(u.used) && typeof u.cycleStart === "string") s.usage[id] = { used: u.used, cycleStart: u.cycleStart };
      }
    } catch {
      /* no file yet */
    }
    g.__creditStore = s;
  }
  const s: Store = g.__creditStore;
  // a new month started for a tool -> its credits are restored
  let changed = false;
  for (const id of TOOL_ORDER) {
    const c = cycleOf(toolDef(id).resetDay).start;
    if (s.usage[id].cycleStart !== c) {
      s.usage[id] = { used: 0, cycleStart: c };
      changed = true;
    }
  }
  if (changed) save(s);
  return s;
}

// ---------- reading ----------
const remainingOf = (id: ToolId, s = load()) => Math.max(0, toolDef(id).limit - s.usage[id].used);
const hasCredits = (id: ToolId) => isConfigured(id) && remainingOf(id) >= costPerSearch(id);

export function getSettings() {
  return { ...load().settings };
}

/** Tools Auto mode may use right now, in priority order */
export function autoCandidates(): ToolId[] {
  return TOOL_ORDER.filter(hasCredits);
}

export function earliestRefresh(): string {
  return TOOL_ORDER.map((id) => cycleOf(toolDef(id).resetDay).next).sort()[0];
}

export interface ToolStatus {
  id: ToolId;
  label: string;
  configured: boolean;
  limit: number;
  used: number;
  remaining: number;
  costPerSearch: number;
  searchesLeft: number;
  cycleStart: string;
  refreshDate: string;
  daysToRefresh: number;
  exhausted: boolean;
}

export function getStatus() {
  const s = load();
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  const tools: ToolStatus[] = TOOL_ORDER.map((id) => {
    const d = toolDef(id);
    const cyc = cycleOf(d.resetDay);
    const remaining = remainingOf(id, s);
    const cps = costPerSearch(id);
    return {
      id,
      label: d.label,
      configured: isConfigured(id),
      limit: d.limit,
      used: Math.min(s.usage[id].used, d.limit),
      remaining,
      costPerSearch: cps,
      searchesLeft: Math.floor(remaining / cps),
      cycleStart: cyc.start,
      refreshDate: cyc.next,
      daysToRefresh: Math.max(0, Math.round((Date.parse(cyc.next) - today) / 86_400_000)),
      exhausted: remaining < cps,
    };
  });
  const active = s.settings.mode === "auto" ? autoCandidates()[0] ?? null : s.settings.selected;
  return { mode: s.settings.mode, selected: s.settings.selected, active, tools };
}

// ---------- writing ----------
export function recordUsage(id: ToolId, credits: number) {
  if (!(credits > 0)) return;
  const s = load();
  s.usage[id].used += credits;
  save(s);
}

/** The provider said "no credits": mark the whole month as used */
export function markExhausted(id: ToolId) {
  const s = load();
  s.usage[id].used = Math.max(s.usage[id].used, toolDef(id).limit);
  save(s);
}

export function setUsed(id: ToolId, used: number) {
  const s = load();
  s.usage[id].used = Math.max(0, Math.round(used));
  save(s);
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