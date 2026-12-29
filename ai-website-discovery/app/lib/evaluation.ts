import { z } from "zod";
import { getGroq, MODEL } from "./groq";
import { AppError, blockFor, retryAfterSeconds } from "./guard";
import type { RawResult } from "./search-provider";
import type { Scored } from "./scoring";

const n = z.number().min(0).max(5);
const Row = z.object({
  i: z.number().int().min(0),
  k: n,
  s: n,
  r: n,
  t: n,
  d: z.string().optional(),
  en: z.string().optional(), // English title for non-English pages
  // focus-keyword mode only
  f: n.optional(),
  n: n.optional(),
  m: z.array(z.number().int()).optional(),
});

// Used when the person set focus keywords
const FOCUS_SYSTEM = `You rank web search results for a TOPIC that someone researches through specific FOCUS KEYWORDS, optionally for a stated PURPOSE (for example writing a LinkedIn post). Input lines: id|type|found for keyword|date|title|site/path|snippet.
Judge each result by how much usable, current material it gives on the topic through the focus keywords.
Score each result 0-5 (halves allowed):
k = topic relevance: is it really about the topic, not a lookalike
f = focus fit: how directly and in how much depth it covers one or more focus keywords; a passing mention scores 1, a main subject scores 4-5
s = information value: specific, accurate and in depth beats thin, promotional, listicle-spam or off-topic
n = freshness: use the date, or any year or version in the title, path or snippet; recent scores high for keywords like new, latest, versions and trends; outdated scores 0-1; unknown = 2.5; for evergreen keywords (definitions, basics, ideas) do not score a good page below 2.5
r = source reliability: official sites, release notes, maintainers, established publications and experts are high; unknown or content-farm sources are 2 or lower
t = type fit for the purpose: sources a writer can cite or learn from (official docs, release notes, repositories, quality articles) score high
m = list of the focus keyword numbers (as given) that the result genuinely covers; [] if none
d = factual description from the snippet, max 110 characters
Always write d in English. If the title is not in English, add "en": its English translation; otherwise omit en.\nReply with JSON only: {"r":[{"i":0,"k":0,"f":0,"s":0,"n":0,"r":0,"t":0,"m":[],"d":""}]} with one entry per id. Do not repeat titles or URLs.`;

const SYSTEM = `You rank web search results for a keyword the way a search engine would, by usefulness to the searcher. Input lines: id|type|title|site/path|snippet.
First infer what a person searching this keyword wants: to learn the topic, to find tools or products, or both. Judge every result against that same intent, whatever its source.
Score each result 0-5 (halves allowed):
k = keyword relevance (title and snippet match the keyword)
s = information value: does the page actually inform or deliver what the searcher needs; in-depth, specific and accurate beats thin, promotional, listicle-spam or off-topic
r = source reliability: official, established or expert sources are high; unknown or content-farm sources are lower; unsure = 2 or lower; HTTPS adds nothing
t = resource type fit for the inferred intent: if the searcher wants to learn, docs, tutorials, guides, encyclopedia and papers score highest and plain tool pages lower; if they want tools, real applications and platforms score highest and articles lower; if both, both kinds can score high
d = factual description from the snippet, max 110 characters.
Always write d in English. If the title is not in English, add "en": its English translation; otherwise omit en.\nReply with JSON only: {"r":[{"i":0,"k":0,"s":0,"r":0,"t":0,"d":""}]} with one entry per id. Do not repeat titles or URLs.`;

const short = (u: string) => {
  try {
    const x = new URL(u);
    return (x.hostname.replace(/^www\./, "") + x.pathname).slice(0, 60);
  } catch {
    return u.slice(0, 60);
  }
};

export interface FocusContext {
  focus: string[];
  purpose?: string;
}

export async function evaluateBatch(keyword: string, items: RawResult[], ctx?: FocusContext) {
  const focus = ctx?.focus ?? [];
  const useFocus = focus.length > 0;
  const lines = items
    .map((x, i) =>
      useFocus
        ? `${i}|${x.type}|${x.focus ?? "-"}|${x.date ?? "?"}|${x.title.slice(0, 70)}|${short(x.url)}|${x.snippet.slice(0, 150)}`
        : `${i}|${x.type}|${x.title.slice(0, 70)}|${short(x.url)}|${x.snippet.slice(0, 150)}`
    )
    .join("\n");
  const userText = useFocus
    ? `Topic: ${keyword}\n${ctx?.purpose ? `Purpose: ${ctx.purpose}\n` : ""}Focus keywords:\n${focus
        .map((k, i) => `${i + 1}. ${k}`)
        .join("\n")}\n\nResults:\n${lines}`
    : `Keyword: ${keyword}\n${lines}`;

  const params: any = {
    model: MODEL,
    temperature: 0.1,
    max_completion_tokens: useFocus ? 3500 : 2500,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: useFocus ? FOCUS_SYSTEM : SYSTEM },
      { role: "user", content: userText },
    ],
  };
  if (MODEL.includes("gpt-oss")) params.reasoning_effort = "low";

  let res: any;
  try {
    res = await getGroq().chat.completions.create(params); // the ONLY Groq request per search
  } catch (e: any) {
    if (e?.status === 429) {
      const s = retryAfterSeconds(e);
      blockFor("groq", s);
      throw new AppError("RATE_LIMITED", 429, `Groq limit reached. Try again in ${s} seconds.`, s);
    }
    if (e?.status === 401) throw new AppError("BAD_GROQ_KEY", 502, "The Groq API key was rejected. Check GROQ_API_KEY.");
    if (e?.name?.includes("Timeout")) throw new AppError("TIMEOUT", 504, "Groq took too long to respond. Please retry.");
    throw e;
  }

  const usage = res.usage ?? {};
  console.log(`[groq] items=${items.length} prompt=${usage.prompt_tokens} completion=${usage.completion_tokens} total=${usage.total_tokens}`);

  const raw: string = res.choices?.[0]?.message?.content ?? "";
  let parsed: any;
  try {
    parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
  } catch {
    throw new AppError("INVALID_AI_RESPONSE", 502, "The AI returned an unreadable response. Please retry.");
  }

  const seen = new Set<number>();
  const scored: Scored[] = [];
  for (const row of Array.isArray(parsed?.r) ? parsed.r : []) {
    const p = Row.safeParse(row);
    if (!p.success || seen.has(p.data.i)) continue;
    const item = items[p.data.i];
    if (!item) continue;
    seen.add(p.data.i);
    scored.push({
      url: item.url, // always our own URL, never the model's
      type: item.type,
      title: p.data.en?.trim() || item.title,
      date: item.date,
      order: item.order,
      description: (p.data.d?.trim() || item.snippet.slice(0, 140) || item.title || "Website").slice(0, 200),
      keywordRelevance: p.data.k,
      semanticRelevance: p.data.s,
      sourceReliability: p.data.r,
      resourceTypeMatch: p.data.t,
      ...(useFocus
        ? {
            focusMatch: p.data.f ?? 0,
            freshness: p.data.n ?? 2.5,
            matched: Array.from(new Set((p.data.m ?? []).map((x) => focus[x - 1]).filter(Boolean))),
          }
        : {}),
    });
  }
  if (scored.length === 0) throw new AppError("INVALID_AI_RESPONSE", 502, "The AI returned an unreadable response. Please retry.");

  return { scored, tokens: usage.total_tokens as number | undefined };
}