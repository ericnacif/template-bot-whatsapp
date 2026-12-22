import type http from 'node:http';
import { closeHttpServer } from './http/server.ts';
import { logError, logWarn } from './middlewares/logger.ts';
import { errorMessage } from './utils/errors.ts';

export interface ShutdownParts {
    server: http.Server;
    bot: { stop(): Promise<void> };
    redis?: { close(): Promise<void> } | undefined;
    exit: (code: number) => void;
    /** Past this, the process exits with 1 whatever is still pending. Defaults to 15 s. */
    deadlineMs?: number;
}

/** The whole shutdown must finish within this, or the process exits with 1 (README). */
export const SHUTDOWN_DEADLINE_MS = 15_000;

/**
 * The shutdown sequence: stop taking webhooks first (Meta retries them later), then finish
 * queued messages, then close the channel and the stores. Exits with 1 when a step fails or
 * the whole sequence passes the deadline, so the platform logs an unclean stop.
 */
export function createShutdown({
    server,
    bot,
    redis,
    exit,
    deadlineMs = SHUTDOWN_DEADLINE_MS,
}: ShutdownParts): (signal: NodeJS.Signals) => Promise<void> {
    let started = false;
    return async (signal) => {
        if (started) return;
        started = true;
        logWarn('shutting_down', { signal });
        const deadline = setTimeout(() => {
            logError('shutdown_deadline_exceeded', { deadlineMs });
            exit(1);
        }, deadlineMs);
        deadline.unref();
        let exitCode = 0;
        try {
            await closeHttpServer(server);
            await bot.stop();
            await redis?.close();
        } catch (error) {
            logError('shutdown_failed', { error: errorMessage(error) });
            exitCode = 1;
        } finally {
            clearTimeout(deadline);
            exit(exitCode);
        }
    };
}
