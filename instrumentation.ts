export async function register() {
  if (
    process.env.NEXT_RUNTIME !== "nodejs" ||
    process.env.NEXT_PHASE === "phase-production-build" ||
    process.env.DAYFRAME_WORKER === "off"
  )
    return
  const { tick } = await import("./server/jobs")
  const g = globalThis as typeof globalThis & { dayframe?: NodeJS.Timeout }
  if (g.dayframe) clearInterval(g.dayframe)
  const run = () =>
    tick().catch(() =>
      console.error(
        "Dayframe worker could not complete a scan. Verify storage and server configuration.",
      ),
    )
  g.dayframe = setInterval(run, 5000)
  g.dayframe.unref()
  void run()
}
