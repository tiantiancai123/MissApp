import { afterEach, describe, expect, it, vi } from "vitest";
import { createPollingTask } from "./polling";
afterEach(() => vi.useRealTimers());
describe("foreground polling", () => {
  it("does not overlap slow requests and coalesces manual refreshes into a fresh follow-up", async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const task = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((r) => {
            release = r;
          }),
      )
      .mockResolvedValue(undefined);
    const worker = createPollingTask(task, 1000);
    worker.setActive(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(task).toHaveBeenCalledTimes(1);
    const a = worker.refresh(),
      b = worker.refresh();
    release();
    await Promise.all([a, b]);
    expect(task).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(999);
    expect(task).toHaveBeenCalledTimes(2);
    worker.dispose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(task).toHaveBeenCalledTimes(2);
  });
  it("pauses in background, refreshes on return and survives request errors", async () => {
    vi.useFakeTimers();
    const onError = vi.fn(),
      task = vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue(undefined);
    const worker = createPollingTask(task, 1000, onError);
    worker.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledTimes(1);
    worker.setActive(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(task).toHaveBeenCalledTimes(1);
    worker.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(task).toHaveBeenCalledTimes(2);
    worker.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
