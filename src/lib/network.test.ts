import { afterEach, describe, expect, it, vi } from "vitest";
import { createTimedFetch } from "./network";
afterEach(() => vi.useRealTimers());
describe("bounded network requests", () => {
  it("aborts a hung request without retrying a write", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
    );
    const result = createTimedFetch(fetcher, 100)(
      "https://example.test/rest/v1/posts",
      { method: "POST" },
    );
    const rejected = expect(result).rejects.toThrow("aborted");
    await vi.advanceTimersByTimeAsync(100);
    await rejected;
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("retains caller cancellation and cleans completed timers", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    controller.abort();
    const fetcher = vi.fn(async (_input, init) => {
      expect(init.signal.aborted).toBe(true);
      return new Response("{}");
    });
    await createTimedFetch(fetcher)("https://example.test", {
      signal: controller.signal,
    });
    expect(vi.getTimerCount()).toBe(0);
  });
});
