type Job = () => Promise<unknown>;

/** Run after the first frame. Its completion must never gate navigation or rendering. */
export async function warmHomeInBackground(
  jobs: Job[],
  isActive: () => boolean,
) {
  const run = async (job: Job) => {
    if (!isActive()) return;
    try { await job(); } catch { /* Each destination keeps its retry/error handling. */ }
  };
  // Two workers prevent every tab from flooding the connection at once.
  let next = 0;
  const worker = async () => {
    while (isActive() && next < jobs.length) await run(jobs[next++]);
  };
  await Promise.all([worker(), worker()]);
}
