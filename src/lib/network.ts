/** Bound weak-network waits; never retry writes (uploads/payment-like requests may have succeeded). */
export function createTimedFetch(
  fetcher: typeof fetch,
  timeoutMs = 15000,
): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const upstream = init?.signal;
    const abort = () => controller.abort();
    if (upstream?.aborted) abort();
    else upstream?.addEventListener("abort", abort);
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const timeout = setTimeout(
      abort,
      url.includes("/storage/v1/") ? 30000 : timeoutMs,
    );
    try {
      return await fetcher(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
      upstream?.removeEventListener("abort", abort);
    }
  };
}
