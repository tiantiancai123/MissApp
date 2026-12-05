/** At most one request at a time. Manual refreshes during a request coalesce into one follow-up. */
export function createPollingTask(
  task: () => Promise<void>,
  interval: number | (() => number),
  onError: (e: unknown) => void = () => {},
) {
  let active = false,
    disposed = false,
    queued = false;
  let running: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancelTimer = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
  };
  const refresh = (): Promise<void> => {
    if (disposed) return Promise.resolve();
    cancelTimer();
    if (running) {
      queued = true;
      return running;
    }
    running = Promise.resolve()
      .then(async () => {
        do {
          queued = false;
          if (disposed) break;
          try {
            await task();
          } catch (error) {
            onError(error);
          }
        } while (queued && !disposed);
      })
      .finally(() => {
        running = null;
        if (active && !disposed)
          timer = setTimeout(() => {
            void refresh();
          }, typeof interval === "function" ? interval() : interval);
      });
    return running;
  };
  return {
    refresh,
    setActive(value: boolean) {
      if (disposed || active === value) return;
      active = value;
      if (active) void refresh();
      else {
        cancelTimer();
        queued = false;
      }
    },
    dispose() {
      disposed = true;
      active = false;
      queued = false;
      cancelTimer();
    },
  };
}
