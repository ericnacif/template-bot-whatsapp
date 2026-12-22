import { describe, expect, it } from 'vitest';
import { KeyedQueue } from '../src/utils/keyedQueue.ts';

describe('KeyedQueue', () => {
    it('runs tasks with the same key in arrival order', async () => {
        const queue = new KeyedQueue();
        const events: string[] = [];

        const first = queue.enqueue('user-1', async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            events.push('first');
        });
        const second = queue.enqueue('user-1', async () => {
            events.push('second');
        });

        await Promise.all([first, second]);

        expect(events).toEqual(['first', 'second']);
        expect(queue.size()).toBe(0);
    });

    it('keeps different keys independent', async () => {
        const queue = new KeyedQueue();
        const events: string[] = [];
        let releaseFirst = (): void => undefined;

        const first = queue.enqueue(
            'user-1',
            () =>
                new Promise<void>((resolve) => {
                    releaseFirst = () => {
                        events.push('user-1');
                        resolve();
                    };
                }),
        );
        const second = queue.enqueue('user-2', async () => {
            events.push('user-2');
        });

        await second;
        releaseFirst();
        await first;

        expect(events).toEqual(['user-2', 'user-1']);
    });

    it('keeps the queue going when a task fails', async () => {
        const queue = new KeyedQueue();
        const failure = queue.enqueue('user-1', async () => {
            throw new Error('falha esperada');
        });
        const success = queue.enqueue('user-1', async () => 'ok');

        await expect(failure).rejects.toThrow('falha esperada');
        await expect(success).resolves.toBe('ok');
    });

    it('resolves idle() after every task, including ones queued meanwhile', async () => {
        const queue = new KeyedQueue();
        const done: string[] = [];
        void queue.enqueue('a', async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
            done.push('a');
            void queue.enqueue('b', () => {
                done.push('b');
            });
        });

        await queue.idle();

        expect(done).toEqual(['a', 'b']);
        expect(queue.size()).toBe(0);
    });
});

describe('KeyedQueue sizes', () => {
    it('counts messages, not contacts', async () => {
        const queue = new KeyedQueue();
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const tasks = [
            queue.enqueue('a', () => gate),
            queue.enqueue('a', () => gate),
            queue.enqueue('b', () => gate),
        ];

        expect(queue.size()).toBe(3);
        expect(queue.keys()).toBe(2);
        release();
        await Promise.all(tasks);
        expect(queue.size()).toBe(0);
        expect(queue.keys()).toBe(0);
    });
});
