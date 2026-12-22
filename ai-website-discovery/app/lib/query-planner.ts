import { z } from "zod";
import { getGroq, MODEL } from "./groq";
import { AppError, blockFor, retryAfterSeconds } from "./guard";
import type { FocusPlan, PlanQuery, Recency } from "../types/search";

const RECENCY = ["week", "month", "year", "any"] as const;

const Row = z.object({
  f: z.number().int().min(1),
  q: z.string().trim().min(3).max(140),
  t: z.enum(RECENCY).optional(),
});

const SYSTEM = `You turn a topic and focus keywords into web search queries for a search engine.
Write exactly one query per focus keyword. Each query:
- names the topic and expresses what the keyword really asks for (for "new versions" write something like "<topic> latest release version what's new")
- is 3 to 9 plain words, with no quotes, no operators and no site: filters
- fixes obvious typos in the keyword and drops filler words
- never adds a year unless the keyword itself asks for one
- if a purpose is given (for example a LinkedIn post), prefers wording that finds sources a writer can cite
Also set t = how recent the results must be: "week" only for breaking news, "month" for new, latest, releases, versions and trends, "year" for recent but not urgent, "any" for evergreen keywords (definitions, basics, history).
Reply with JSON only: {"q":[{"f":1,"q":"...","t":"month"}]} where f is the focus keyword number as given.`;

// Used when Groq cannot plan: the topic plus the keyword, with recency guessed from the words
const FRESH = /\b(new|latest|recent|release|released|version|versions|update|updates|trend|trends|trending|launch|announce\w*|upcoming|2\d{3})\b/i;
const guessRecency = (kw: string): Recency => (FRESH.test(kw) ? "month" : "any");

export function fallbackPlan(topic: string, focus: string[], purpose?: string): FocusPlan {
  return {
    topic,
    focus,
    purpose,
    planner: "fallback",
    queries: focus.map((kw) => ({ q: `${topic} ${kw}`, focus: kw, recency: guessRecency(kw) })),
  };
}

export async function planQueries(
  topic: string,
  focus: string[],
  purpose?: string
): Promise<{ plan: FocusPlan; tokens?: number }> {
  const params: any = {
    model: MODEL,
    temperature: 0.2,
    max_completion_tokens: 700,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM },
      {
        role: "user",
        content:
          `Topic: ${topic}\n` +
          (purpose ? `Purpose: ${purpose}\n` : "") +
          `Focus keywords:\n${focus.map((k, i) => `${i + 1}. ${k}`).join("\n")}`,
      },
    ],
  };
  if (MODEL.includes("gpt-oss")) params.reasoning_effort = "low";

  let res: any;
  try {
    res = await getGroq().chat.completions.create(params);
  } catch (e: any) {
    // A limit or a bad key would also stop the ranking step, so report them now
    if (e?.status === 429) {
      const s = retryAfterSeconds(e);
      blockFor("groq", s);
      throw new AppError("RATE_LIMITED", 429, `Groq limit reached. Try again in ${s} seconds.`, s);
    }
    if (e?.status === 401) throw new AppError("BAD_GROQ_KEY", 502, "The Groq API key was rejected. Check GROQ_API_KEY.");
    console.warn(`[planner] Groq failed (${e?.status ?? e?.name}); using simple queries`);
    return { plan: fallbackPlan(topic, focus, purpose) };
  }

  const tokens: number | undefined = res.usage?.total_tokens;
  const raw: string = res.choices?.[0]?.message?.content ?? "";
  let parsed: any = null;
  try {
    parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
  } catch {}

  // One query per keyword, in the order the person gave them; any keyword Groq skipped gets a simple query
  const byKeyword = new Map<number, PlanQuery>();
  for (const row of Array.isArray(parsed?.q) ? parsed.q : []) {
    const p = Row.safeParse(row);
    if (!p.success || p.data.f > focus.length || byKeyword.has(p.data.f)) continue;
    const kw = focus[p.data.f - 1];
    byKeyword.set(p.data.f, { q: p.data.q.replace(/["']/g, "").trim(), focus: kw, recency: p.data.t ?? guessRecency(kw) });
  }
  const base = fallbackPlan(topic, focus, purpose);
  const queries = focus.map((_, i) => byKeyword.get(i + 1) ?? base.queries[i]);
  const planner = byKeyword.size > 0 ? "groq" : "fallback";

  console.log(`[planner] ${planner} queries=${queries.map((x) => `"${x.q}"(${x.recency})`).join(", ")}`);
  return { plan: { topic, focus, purpose, planner, queries }, tokens };
}