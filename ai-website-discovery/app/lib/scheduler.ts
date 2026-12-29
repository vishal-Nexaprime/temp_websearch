import { discoverAndRank, type SearchPayload } from "./search";
import { finalScore, matchKeywords, cardScore, type Scored } from "./scoring";
import { sendResultsMail } from "./mailer";
import { jobs } from "./db";

export interface Job {
  _id: string; // browser id: one job per user
  id: string; topic: string; keywords: string[]; purpose?: string; email?: string;
  startAt: number; intervalMs: number; total: number; done: number;
  nextAt: number; fails: number; errors: string[];
  status: "running" | "mailing" | "done";
  lockUntil: number;
  found: (Scored & { run: number })[];
  payload?: SearchPayload;
  planKey?: string;
  final?: ReturnType<typeof rankAll>;
  mail?: { status: "pending" | "sent" | "failed"; tries: number; error?: string };
  expireAt?: Date;
}

const urlKey = (u: string) =>
  u.replace(/#.*$/, "").replace(/[?&]utm_[^&]+/g, "")
    .replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

function rankAll(job: Pick<Job, "found" | "keywords">) {
  const groups = new Map<string, Job["found"]>();
  for (const item of job.found) {
    const key = urlKey(item.url);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()]
    .map((items) => {
      const best = items.reduce((a, b) => (finalScore(b) > finalScore(a) ? b : a));
      const text = items.map((i) => `${i.title ?? ""} ${i.description} ${i.url}`).join(" ");
      const matched = matchKeywords(text, job.keywords, items.flatMap((i) => i.matched ?? []));
      const score = cardScore(best, matched.length, job.keywords.length);
      const repeats = Math.min(0.3, (new Set(items.map((i) => i.run)).size - 1) * 0.1);
      const full = job.keywords.length > 0 && matched.length === job.keywords.length;
      return { best, matched, score, full, order: score + repeats };
    })
    .filter((r) => r.score > 1)
    .sort((a, b) => Number(b.full) - Number(a.full) || b.order - a.order || (b.best.date ?? "").localeCompare(a.best.date ?? ""))
    .slice(0, 50)
    .map((r, i) => ({
      rank: i + 1, url: r.best.url, title: r.best.title, date: r.best.date, description: r.best.description,
      type: r.best.type, matched: r.matched, score: r.score,
    }));
}

export function publicJob(job: Job | null) {
  if (!job) return null;
  const { _id, found, payload, planKey, email, final, lockUntil, expireAt, ...rest } = job;
  return { ...rest, finished: job.done >= job.total, results: final ?? [] };
}

const DAY = 86_400_000;

async function mailJob(job: Job) {
  const tries = (job.mail?.tries ?? 0) + 1;
  let error = "";
  try {
    await sendResultsMail(job.email!, job.topic, job.final!);
  } catch (e) {
    error = e instanceof Error ? e.message : "Email failed";
  }
  const retry = !!error && tries < 3;
  await (await jobs()).updateOne({ _id: job._id, id: job.id }, {
    $set: {
      mail: { status: retry ? "pending" : error ? "failed" : "sent", tries, error },
      status: retry ? "mailing" : "done",
      nextAt: Date.now() + 5 * 60_000,
      lockUntil: 0,
      ...(retry ? {} : { expireAt: new Date(Date.now() + DAY) }),
    },
  });
}

async function searchJob(job: Job) {
  const col = await jobs();
  const match = { _id: job._id, id: job.id }; // no match if cancelled or replaced
  const planKey = job.keywords.join("|").toLowerCase();
  try {
    const previous = job.payload && {
      ...job.payload, pool: [], plan: job.planKey === planKey ? job.payload.plan : undefined,
    };
    const payload = await discoverAndRank(job.topic, { limit: 50, previous, focus: job.keywords, purpose: job.purpose });
    job.found.push(...payload.pool.map((p) => ({ ...p, run: job.done })));
    job.payload = { ...payload, pool: [] };
    job.planKey = planKey;
  } catch (e) {
    job.errors.push(`Search ${job.done + 1}: ${e instanceof Error ? e.message : "failed"}`);
    if (++job.fails < 3) {
      await col.updateOne(match, {
        $set: { fails: job.fails, errors: job.errors, nextAt: Date.now() + 5 * 60_000, lockUntil: 0 },
      });
      return;
    }
  }

  const done = job.done + 1;
  const base = { done, fails: 0, errors: job.errors, lockUntil: 0 };

  if (done < job.total) {
    const nextAt = Math.max(job.startAt + ((done + 1) * job.intervalMs) / job.total, Date.now() + 60_000);
    // keywords are not written here, so ones added during the search are kept
    await col.updateOne(match, {
      $set: { ...base, nextAt, found: job.found, payload: job.payload, planKey: job.planKey },
    });
    return;
  }

  const latest = await col.findOne(match);
  if (!latest) return;
  const final = rankAll({ found: job.found, keywords: latest.keywords });
  const needsMail = !!job.email && final.length > 0;
  await col.updateOne(match, {
    $set: {
      ...base, final, nextAt: Date.now(),
      status: needsMail ? "mailing" : "done",
      ...(needsMail ? { mail: { status: "pending", tries: 0 } } : { expireAt: new Date(Date.now() + DAY) }),
    },
    $unset: { found: "", payload: "", planKey: "" }, // delete raw data
  });
}

async function claim() {
  const now = Date.now();
  return (await jobs()).findOneAndUpdate(
    { status: { $in: ["running", "mailing"] }, nextAt: { $lte: now }, lockUntil: { $lt: now } },
    { $set: { lockUntil: now + 6 * 60_000 } }, // no two runs take the same job
    { sort: { nextAt: 1 }, returnDocument: "after" }
  );
}

export async function runDue() {
  const workers = Array.from({ length: 3 }, async () => {
    const job = await claim();
    if (job) await (job.status === "mailing" ? mailJob(job) : searchJob(job));
  });
  await Promise.allSettled(workers); // up to 3 users in parallel
}