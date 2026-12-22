/**
 * Serializes tasks by key, while different users run in parallel.
 * Keeps two messages from the same user from changing the same session at once.
 */
export class KeyedQueue {
    private readonly pending = new Map<string, Promise<unknown>>();
    private tasks = 0;

    enqueue<T>(key: string, task: () => T | Promise<T>): Promise<T> {
        const previous = this.pending.get(key) ?? Promise.resolve();
        const next = previous.catch(() => undefined).then(task);

        this.pending.set(key, next);
        this.tasks += 1;

        return next.finally(() => {
            this.tasks -= 1;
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

    /** Tasks waiting or running, across all keys. */
    size(): number {
        return this.tasks;
    }

    /** Keys (contacts) with at least one task waiting or running. */
    keys(): number {
        return this.pending.size;
    }
}
