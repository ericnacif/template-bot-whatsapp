/**
 * Serializa tarefas pela chave informada, mantendo usuários diferentes em paralelo.
 * Evita que duas mensagens do mesmo usuário alterem a mesma sessão ao mesmo tempo.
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

    size(): number {
        return this.pending.size;
    }
}
