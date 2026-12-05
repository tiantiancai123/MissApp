import { describe, expect, it, vi } from "vitest";
import { warmHomeInBackground } from "./warmHome";

describe("home background warm-up", () => {
  it("limits concurrency to two jobs and continues queued work", async () => {
    let finish!: () => void;
    const slow = new Promise<void>((resolve) => { finish = resolve; });
    const first = vi.fn(() => slow);
    const second = vi.fn(() => slow);
    const third = vi.fn(async () => {});
    const work = warmHomeInBackground([first, second, third], () => true);
    expect(first).toHaveBeenCalledOnce(); expect(second).toHaveBeenCalledOnce();
    expect(third).not.toHaveBeenCalled();
    finish(); await work;
    expect(third).toHaveBeenCalledOnce();
  });
  it("continues prefetching other screens when one request fails", async () => {
    const next = vi.fn(async () => {});
    await warmHomeInBackground([async () => { throw Error("offline"); }, async () => {}, next], () => true);
    expect(next).toHaveBeenCalledOnce();
  });
  it("does not start queued jobs after logout or backgrounding", async () => {
    let finish!: () => void;
    const wait = () => new Promise<void>((resolve) => { finish = resolve; });
    let active = true;
    const next = vi.fn(async () => {});
    const work = warmHomeInBackground([wait, async () => { active = false; }, next], () => active);
    await Promise.resolve(); finish(); await work;
    expect(next).not.toHaveBeenCalled();
  });
});
