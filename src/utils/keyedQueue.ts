/**
 * Serializes tasks by key, while different users run in parallel.
 * Keeps two messages from the same user from changing the same session at once.
 */
export class KeyedQueue {
    private readonly pending = new Map<string, Promise<unknown>>();

    enqueue<T>(key: string, task: () => T | Promise<T>): Promise<T> {
        const previous = this.pending.get(key) ?? Promise.resolve();
        const next = previous.catch(() => undefined).then(task);

        this.pending.set(key, next);

        return next.finally(() => {
            if (this.pending.get(key) === next) {
                this.pending.delete(key);
            }
        });
    }

    /** Resolves once every queued task has settled, including tasks added meanwhile. */
    async idle(): Promise<void> {
        while (this.pending.size > 0) {
            await Promise.allSettled([...this.pending.values()]);
        }
    }

    size(): number {
        return this.pending.size;
    }
}
