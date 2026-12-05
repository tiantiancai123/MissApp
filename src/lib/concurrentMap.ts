/** Ordered results, bounded concurrency. Stop starting work after the first failure. */
export async function concurrentMap<T, R>(
  items: T[],
  limit: number,
  work: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0,
    failed = false,
    error: unknown;
  await Promise.all(
    Array.from(
      { length: Math.min(Math.max(1, limit), items.length) },
      async () => {
        while (!failed && next < items.length) {
          const index = next++;
          try {
            results[index] = await work(items[index], index);
          } catch (e) {
            if (!failed) error = e;
            failed = true;
          }
        }
      },
    ),
  );
  if (failed) throw error;
  return results;
}
