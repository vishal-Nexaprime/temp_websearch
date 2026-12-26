export async function register() {
  // local timer only; on Vercel an external cron calls /api/tick
  if (process.env.NEXT_RUNTIME === "nodejs" && !process.env.VERCEL) {
    const { runDue } = await import("./app/lib/scheduler");
    const g = globalThis as unknown as { __timer?: ReturnType<typeof setInterval> };
    g.__timer ??= setInterval(() => void runDue().catch(console.error), 30_000);
  }
}