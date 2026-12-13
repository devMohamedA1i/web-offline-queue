export interface MutationAction<T = unknown> {
  id: string;
  type: string;
  payload: T;
  attempts: number;
  createdAt: number;
  nextRetryAt?: number;
  lastError?: string;
}

export interface QueueStorage {
  load(): MutationAction[];
  save(actions: MutationAction[]): void;
}

export class MemoryQueueStorage implements QueueStorage {
  constructor(private actions: MutationAction[] = []) {}
  load() { return [...this.actions]; }
  save(actions: MutationAction[]) { this.actions = [...actions]; }
}

export class LocalStorageQueueStorage implements QueueStorage {
  constructor(private key = "web-offline-queue") {}
  load(): MutationAction[] {
    try {
      const raw = globalThis.localStorage?.getItem(this.key);
      return raw ? (JSON.parse(raw) as MutationAction[]) : [];
    } catch { return []; }
  }
  save(actions: MutationAction[]) {
    try { globalThis.localStorage?.setItem(this.key, JSON.stringify(actions)); } catch { /* unavailable */ }
  }
}

export type MutationExecutor = (action: MutationAction) => Promise<void> | void;

export function backoffDelay(attempt: number, baseMs = 250, maxMs = 30_000): number {
  return Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
}

export class OfflineQueue {
  private actions: MutationAction[];
  private flushing = false;

  constructor(
    private storage: QueueStorage = new MemoryQueueStorage(),
    private options: { baseDelayMs?: number; maxDelayMs?: number; now?: () => number } = {},
  ) {
    this.actions = storage.load();
  }

  get size() { return this.actions.length; }
  list() { return [...this.actions]; }
  private persist() { this.storage.save([...this.actions]); }
  private now() { return (this.options.now ?? Date.now)(); }

  enqueue(type: string, payload: unknown, opts: { id?: string; dedupeKey?: string } = {}): MutationAction {
    const id = opts.id ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    if (opts.dedupeKey) {
      const existing = this.actions.find((a) => a.id === opts.dedupeKey);
      if (existing) {
        existing.payload = payload as never;
        existing.attempts = 0;
        existing.nextRetryAt = undefined;
        this.persist();
        return existing;
      }
    }
    const action: MutationAction = { id: opts.dedupeKey ?? id, type, payload, attempts: 0, createdAt: this.now() };
    this.actions.push(action);
    this.persist();
    return action;
  }

  remove(id: string) {
    this.actions = this.actions.filter((a) => a.id !== id);
    this.persist();
  }

  clear() { this.actions = []; this.persist(); }

  due(now = this.now()) {
    return this.actions.filter((a) => a.nextRetryAt === undefined || a.nextRetryAt <= now);
  }

  async flush(executor: MutationExecutor): Promise<{ succeeded: number; failed: number; remaining: number }> {
    if (this.flushing) return { succeeded: 0, failed: 0, remaining: this.actions.length };
    this.flushing = true;
    let succeeded = 0;
    let failed = 0;
    try {
      for (let index = 0; index < this.actions.length;) {
        const action = this.actions[index]!;
        if (action.nextRetryAt !== undefined && action.nextRetryAt > this.now()) { index += 1; continue; }
        try {
          await executor(action);
          this.actions.splice(index, 1);
          succeeded += 1;
          this.persist();
        } catch (err) {
          action.attempts += 1;
          action.lastError = err instanceof Error ? err.message : String(err);
          action.nextRetryAt = this.now() + backoffDelay(action.attempts, this.options.baseDelayMs, this.options.maxDelayMs);
          failed += 1;
          this.persist();
          index += 1;
        }
      }
    } finally {
      this.flushing = false;
    }
    return { succeeded, failed, remaining: this.actions.length };
  }

  attachOnlineListener(onOnline: () => void): () => void {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return () => undefined;
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }
}
