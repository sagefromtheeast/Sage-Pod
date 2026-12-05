/**
 * One run at a time per key. A second call while the first is running gets
 * the same promise if it asks for the same thing (`tag`), so two screens
 * refreshing a podcast at once fetch and write it once. A call asking for
 * something different (a full refresh, a new feed address) waits for the
 * running one to finish, then runs: runs for one key never overlap.
 */
export class SingleFlight<K, T> {
  private readonly running = new Map<K, { tag: string; promise: Promise<T> }>();

  run(key: K, tag: string, task: () => Promise<T>): Promise<T> {
    const current = this.running.get(key);
    if (current && current.tag === tag) return current.promise;
    const previous = current?.promise;
    const entry: { tag: string; promise: Promise<T> } = { tag, promise: Promise.resolve() as Promise<T> };
    entry.promise = (async () => {
      try {
        if (previous) await previous.catch(() => undefined);
        return await task();
      } finally {
        // Cleared before callers see the result, so a retry starts afresh.
        if (this.running.get(key) === entry) this.running.delete(key);
      }
    })();
    this.running.set(key, entry);
    const promise = entry.promise;
    return promise;
  }

  isRunning(): boolean {
    return this.running.size > 0;
  }
}
