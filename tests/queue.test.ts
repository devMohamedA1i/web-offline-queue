import { describe, expect, it } from "vitest";
import { MemoryQueueStorage, OfflineQueue, backoffDelay } from "../src/queue";

describe("OfflineQueue", () => {
  it("backs off exponentially", () => {
    expect(backoffDelay(1, 100)).toBe(100);
    expect(backoffDelay(2, 100)).toBe(200);
    expect(backoffDelay(10, 100, 500)).toBe(500);
  });

  it("dedupes by key and flushes in order", async () => {
    const queue = new OfflineQueue(new MemoryQueueStorage());
    queue.enqueue("save", { v: 1 }, { dedupeKey: "doc-1" });
    queue.enqueue("save", { v: 2 }, { dedupeKey: "doc-1" });
    expect(queue.size).toBe(1);
    expect(queue.list()[0]?.payload).toEqual({ v: 2 });
    const result = await queue.flush(async () => undefined);
    expect(result.succeeded).toBe(1);
  });

  it("schedules retries instead of hot-looping", async () => {
    let now = 1000;
    const queue = new OfflineQueue(new MemoryQueueStorage(), { now: () => now, baseDelayMs: 100 });
    queue.enqueue("save", {}, { id: "a" });
    const first = await queue.flush(async () => { throw new Error("offline"); });
    expect(first.failed).toBe(1);
    expect(queue.list()[0]?.nextRetryAt).toBe(1100);
    const second = await queue.flush(async () => undefined);
    expect(second.succeeded).toBe(0);
    now = 1100;
    expect((await queue.flush(async () => undefined)).succeeded).toBe(1);
  });
});
