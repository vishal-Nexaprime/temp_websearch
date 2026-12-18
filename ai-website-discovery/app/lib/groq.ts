import Groq from "groq-sdk";

export const MODEL = process.env.GROQ_MODEL ?? "openai/gpt-oss-120b";

let client: Groq | null = null;

export function getGroq(): Groq {
  if (!process.env.GROQ_API_KEY) throw new Error("MISSING_API_KEY");
  // maxRetries: 0 means we never silently hammer the API after a rate limit
  client ??= new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 0, timeout: 45_000 });
  return client;
}