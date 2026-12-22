// Runs once when the Next.js server starts. It starts the interval scheduler,
// so running campaigns continue after a restart and no page has to be open.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startScheduler } = await import("./app/lib/interval-scheduler");
    startScheduler();
  }
}
