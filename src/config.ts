/**
 * Typed configuration read from environment variables.
 *
 * `loadConfig` is a pure function of the environment it receives: nothing is read at import
 * time, so tests build a config from a plain object and the composition root decides when
 * `.env` is loaded.
 */

export type Env = Readonly<Record<string, string | undefined>>;

/** Reads an environment variable, treating an empty string as missing. */
export function optionalEnv(name: string, env: Env = process.env): string | undefined {
    const raw = env[name];
    return raw === undefined || raw === '' ? undefined : raw;
}

export function stringFromEnv(name: string, fallback: string, env: Env = process.env): string {
    return optionalEnv(name, env) ?? fallback;
}

export function intFromEnv(
    name: string,
    fallback: number,
    {
        min = 1,
        max = Number.MAX_SAFE_INTEGER,
        env = process.env,
    }: { min?: number; max?: number; env?: Env } = {},
): number {
    const raw = optionalEnv(name, env);
    if (raw === undefined) return fallback;
    const parsed = Number.parseInt(raw, 10);
    if (!/^\d+$/.test(raw) || Number.isNaN(parsed) || parsed < min) {
        throw new Error(`${name} must be an integer greater than or equal to ${String(min)}.`);
    }
    if (parsed > max) {
        throw new Error(`${name} must be an integer less than or equal to ${String(max)}.`);
    }
    return parsed;
}

export function boolFromEnv(name: string, fallback: boolean, env: Env = process.env): boolean {
    const raw = optionalEnv(name, env);
    if (raw === undefined) return fallback;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    throw new Error(`${name} must be "true" or "false".`);
}

export function enumFromEnv<const T extends string>(
    name: string,
    fallback: NoInfer<T>,
    allowed: readonly T[],
    env: Env = process.env,
): T {
    const value = stringFromEnv(name, fallback, env).toLowerCase();
    if (!isOneOf(value, allowed)) {
        throw new Error(`${name} must be one of: ${allowed.join(', ')}.`);
    }
    return value;
}

function isOneOf<T extends string>(value: string, allowed: readonly T[]): value is T {
    return (allowed as readonly string[]).includes(value);
}

/** Paths the bot serves itself; the webhook may not take one of them. */
const RESERVED_PATHS = ['/health', '/ready', '/metrics', '/admin', '/api/leads', '/api/handoffs'];

/** CLOUD_API_WEBHOOK_PATH: a URL path that does not hide one of the bot's own routes. */
export function webhookPathFromEnv(env: Env = process.env): string {
    const value = stringFromEnv('CLOUD_API_WEBHOOK_PATH', '/webhook', env);
    if (!/^\/[\w\-./~]*$/.test(value) || value.includes('//')) {
        throw new Error(
            `CLOUD_API_WEBHOOK_PATH must be a URL path starting with "/" (such as /webhook); got "${value}".`,
        );
    }
    if (RESERVED_PATHS.includes(value)) {
        throw new Error(`CLOUD_API_WEBHOOK_PATH cannot be ${value}, which the bot already serves.`);
    }
    return value;
}

export const LOG_LEVELS = ['error', 'warn', 'info', 'debug'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Builds the bot configuration from `env`. Invalid values throw with the variable name. */
export function loadConfig(env: Env = process.env) {
    const int = (name: string, fallback: number, min = 1) =>
        intFromEnv(name, fallback, { min, env });
    const optional = (name: string) => optionalEnv(name, env);
    const string = (name: string, fallback: string) => stringFromEnv(name, fallback, env);

    return {
        bot: {
            flowFile: string('BOT_FLOW_FILE', 'config/flows/default.json'),
        },
        session: {
            ttlMs: int('SESSION_TTL_MINUTES', 30) * 60 * 1000,
            /** With `redis`, sessions, webhook deduplication and rate limiting share Redis. */
            driver: enumFromEnv('SESSION_DRIVER', 'memory', ['memory', 'redis'], env),
            redisUrl: string('REDIS_URL', 'redis://127.0.0.1:6379'),
            /** Prepended to every Redis key, so several bots can share one Redis. */
            redisKeyPrefix: string('REDIS_KEY_PREFIX', ''),
        },
        rateLimit: {
            windowMs: int('RATE_LIMIT_WINDOW_SECONDS', 10) * 1000,
            maxMessages: int('RATE_LIMIT_MAX_MESSAGES', 5),
        },
        logging: {
            level: enumFromEnv('LOG_LEVEL', 'info', LOG_LEVELS, env),
            includeMessageBody: boolFromEnv('LOG_MESSAGE_BODY', false, env),
            hashSecret: string('LOG_HASH_SECRET', ''),
        },
        leads: {
            driver: enumFromEnv('LEAD_STORE_DRIVER', 'file', ['file', 'memory', 'postgres'], env),
            filePath: string('LEAD_STORE_PATH', 'data/leads.ndjson'),
            /** Used when LEAD_STORE_DRIVER=postgres. */
            databaseUrl: optional('DATABASE_URL'),
        },
        http: {
            /** Interface for the HTTP server; `::` listens on IPv6 too. */
            host: string('HTTP_HOST', '0.0.0.0'),
            /** Port for /health, /ready, /metrics, the webhook and the panel. HEALTH_PORT is the old name. */
            port:
                optional('HTTP_PORT') === undefined
                    ? intFromEnv('HEALTH_PORT', 3000, { min: 0, max: 65_535, env })
                    : intFromEnv('HTTP_PORT', 3000, { min: 0, max: 65_535, env }),
        },
        messaging: {
            provider: enumFromEnv('MESSAGING_PROVIDER', 'wwebjs', ['wwebjs', 'cloud'], env),
        },
        whatsapp: {
            /** Points to the system Chromium inside containers. */
            browserPath: optional('PUPPETEER_EXECUTABLE_PATH'),
        },
        cloud: {
            accessToken: optional('CLOUD_API_ACCESS_TOKEN'),
            phoneNumberId: optional('CLOUD_API_PHONE_NUMBER_ID'),
            appSecret: optional('CLOUD_API_APP_SECRET'),
            verifyToken: optional('CLOUD_API_VERIFY_TOKEN'),
            graphApiVersion: string('CLOUD_API_GRAPH_VERSION', 'v26.0'),
            webhookPath: webhookPathFromEnv(env),
        },
        admin: {
            /** Turns on the read API and the panel at /admin. Empty: both are off. */
            apiToken: optional('ADMIN_API_TOKEN'),
        },
        metrics: {
            /** When set, `/metrics` requires `Authorization: Bearer <token>`. Empty: public. */
            token: optional('METRICS_TOKEN'),
        },
        ai: {
            /** Empty: `ai_reply` steps warn the contact and the flow carries on without AI. */
            apiKey: optional('ANTHROPIC_API_KEY'),
            model: string('AI_MODEL', 'claude-opus-5-5'),
            timeoutMs: int('AI_TIMEOUT_SECONDS', 20) * 1000,
        },
        reconnect: {
            initialDelayMs: int('RECONNECT_INITIAL_SECONDS', 5) * 1000,
            maxDelayMs: int('RECONNECT_MAX_SECONDS', 60) * 1000,
        },
    } as const;
}

export type Config = ReturnType<typeof loadConfig>;

/** Defaults only, ignoring the environment: what tests and factories fall back to. */
export const defaultConfig: Config = loadConfig({});
