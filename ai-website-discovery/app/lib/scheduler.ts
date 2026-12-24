import fs from "node:fs";
import path from "node:path";
import { discoverAndRank, type SearchPayload } from "./search";
import { finalScore, type Scored } from "./scoring";
import { sendResultsMail } from "./mailer";

export interface Job {
  id: string; topic: string; keywords: string[]; purpose?: string; email?: string;
  startAt: number; intervalMs: number; total: number; done: number;
  nextAt: number; fails: number; errors: string[];
  found: (Scored & { run: number })[];
  payload?: SearchPayload;
  planKey?: string;
  final?: ReturnType<typeof rankAll>;
  mail?: { status: "pending" | "sent" | "failed"; tries: number; nextAt: number; error?: string };
}

const FILE = path.join(process.cwd(), ".data", "schedule.json");

export function readJob(): Job | null {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return null; }
}

export function writeJob(job: Job | null) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(job));
}

const urlKey = (u: string) =>
  u.replace(/#.*$/, "").replace(/[?&]utm_[^&]+/g, "")
    .replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

function rankAll(job: Job) {
  const groups = new Map<string, Job["found"]>();
  for (const item of job.found) {
    const key = urlKey(item.url);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  const ranked = [...groups.values()].map((items) => {
    const best = items.reduce((a, b) => (finalScore(b) > finalScore(a) ? b : a));
    const text = items.map((i) => `${i.url} ${i.description}`).join(" ").toLowerCase();
    const matched = job.keywords.filter(
      (k) => text.includes(k.toLowerCase()) || items.some((i) => i.matched?.includes(k))
    );
    const coverage = job.keywords.length ? (matched.length / job.keywords.length) * 0.5 : 0;
    const repeats = Math.min(0.3, (new Set(items.map((i) => i.run)).size - 1) * 0.1);
    return { best, matched, quality: finalScore(best), score: finalScore(best) + coverage + repeats };
  });
  ranked.sort((a, b) => b.score - a.score || b.quality - a.quality || a.best.order - b.best.order);

  const good = ranked.filter((r) => r.quality >= 2);
  return (good.length >= 5 ? good : ranked).slice(0, 50).map((r, i) => ({
    rank: i + 1,
    url: r.best.url,
    description: r.best.description,
    type: r.best.type,
    matched: r.matched,
  }));
}

export function publicJob(job: Job | null) {
  if (!job) return null;
  const { found, payload, planKey, email, final, ...rest } = job;
  const finished = job.done >= job.total;
  return { ...rest, finished, results: finished ? final ?? rankAll(job) : [] };
}

const g = globalThis as unknown as { __timer?: ReturnType<typeof setInterval>; __running?: boolean };

async function notify(job: Job) {
  const mail = job.mail;
  if (!job.email || !job.final || mail?.status !== "pending" || Date.now() < mail.nextAt) return;
  g.__running = true;
  let error = "";
  try {
    await sendResultsMail(job.email, job.topic, job.final);
  } catch (e) {
    error = e instanceof Error ? e.message : "Email failed";
  } finally {
    g.__running = false;
  }
  const now = readJob();
  if (!now || now.id !== job.id) return;
  const tries = mail.tries + 1;
  now.mail = error
    ? { status: tries < 3 ? "pending" : "failed", tries, nextAt: Date.now() + 5 * 60_000, error }
    : { status: "sent", tries, nextAt: 0 };
  writeJob(now);
}

async function tick() {
  const job = readJob();
  if (g.__running || !job) return;
  if (job.done >= job.total) return notify(job);
  if (Date.now() < job.nextAt) return;

  g.__running = true;
  const planKey = job.keywords.join("|").toLowerCase();
  let payload: SearchPayload | undefined;
  let error = "";
  try {
    const previous = job.payload && {
      ...job.payload,
      pool: [],
      plan: job.planKey === planKey ? job.payload.plan : undefined,
    };
    payload = await discoverAndRank(job.topic, { limit: 50, previous, focus: job.keywords, purpose: job.purpose });
  } catch (e) {
    error = e instanceof Error ? e.message : "Search failed";
  } finally {
    g.__running = false;
  }

  const now = readJob();
  if (!now || now.id !== job.id) return;
  if (payload) {
    now.found.push(...payload.pool.map((p) => ({ ...p, run: now.done })));
    now.payload = { ...payload, pool: [] };
    now.planKey = planKey;
  } else {
    now.errors.push(`Search ${now.done + 1}: ${error}`);
    if (++now.fails < 3) {
      now.nextAt = Date.now() + 5 * 60_000;
      return writeJob(now);
    }
  }
  now.fails = 0;
  now.done += 1;
  now.nextAt = Math.max(now.startAt + ((now.done + 1) * now.intervalMs) / now.total, Date.now() + 60_000);
  if (now.done >= now.total) {
    now.final = rankAll(now);
    if (now.email && now.final.length) now.mail = { status: "pending", tries: 0, nextAt: 0 };
  }
  writeJob(now);
}

export function startScheduler() {
  g.__timer ??= setInterval(() => void tick().catch(console.error), 30_000);
}