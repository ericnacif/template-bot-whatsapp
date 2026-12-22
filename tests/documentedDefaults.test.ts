import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRAIN_TIMEOUT_MS } from '../src/bot.ts';
import { FORCE_CLOSE_AFTER_MS } from '../src/http/server.ts';
import { SHUTDOWN_DEADLINE_MS } from '../src/lifecycle.ts';
import { DEFAULT_RETRY_POLICY } from '../src/messaging/cloudApiProvider.ts';
import { DEFAULT_TTL_SECONDS } from '../src/messaging/deduplicator.ts';
import { POSTGRES_TIMEOUTS } from '../src/utils/postgresLeadStore.ts';

const readme = fs.readFileSync('README.md', 'utf8');
const readmePt = fs.readFileSync('README.pt-BR.md', 'utf8');

/** Each default the docs state, with the words that state it, so the two cannot drift apart. */
describe('documented defaults', () => {
    it.each([
        ['drain on shutdown', DEFAULT_DRAIN_TIMEOUT_MS, 8000, 'up to 8 seconds', 'até 8 segundos'],
        [
            'shutdown deadline',
            SHUTDOWN_DEADLINE_MS,
            15_000,
            '15-second deadline',
            'prazo de 15 segundos',
        ],
        [
            'slow connections',
            FORCE_CLOSE_AFTER_MS,
            5000,
            'cut after 5 seconds',
            'depois de 5 segundos',
        ],
        [
            'Graph API attempt',
            DEFAULT_RETRY_POLICY.timeoutMs,
            10_000,
            'each attempt times out after 10 seconds',
            'cada tentativa tem timeout de 10 segundos',
        ],
        [
            'Postgres connection',
            POSTGRES_TIMEOUTS.connectionMs,
            5000,
            '(5 s, 10 s and 30 s)',
            '(5 s, 10 s e 30 s)',
        ],
        [
            'Postgres query',
            POSTGRES_TIMEOUTS.queryMs,
            10_000,
            '(5 s, 10 s and 30 s)',
            '(5 s, 10 s e 30 s)',
        ],
        [
            'Postgres idle',
            POSTGRES_TIMEOUTS.idleMs,
            30_000,
            '(5 s, 10 s and 30 s)',
            '(5 s, 10 s e 30 s)',
        ],
    ])('%s', (_name, actual, expected, english, portuguese) => {
        expect(actual).toBe(expected);
        expect(readme).toContain(english);
        expect(readmePt).toContain(portuguese);
    });

    it('Graph API attempts and webhook deduplication', () => {
        expect(DEFAULT_RETRY_POLICY.attempts).toBe(3);
        expect(readme).toContain('up to 3 attempts');
        expect(readmePt).toContain('até 3 tentativas');
        expect(DEFAULT_TTL_SECONDS).toBe(24 * 60 * 60);
        expect(readme).toContain('by message id for 24 hours');
        expect(readmePt).toContain('pelo id da mensagem por 24 horas');
    });
});
