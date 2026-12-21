import dotenv from 'dotenv';

dotenv.config({ quiet: true });

/** Lê uma variável de ambiente, tratando texto vazio como ausente. */
export function optionalEnv(name: string): string | undefined {
    const raw = process.env[name];
    return raw === undefined || raw === '' ? undefined : raw;
}

export function stringFromEnv(name: string, fallback: string): string {
    return optionalEnv(name) ?? fallback;
}

export function intFromEnv(name: string, fallback: number, { min = 1 } = {}): number {
    const raw = process.env[name];
    if (raw === undefined || raw === '') return fallback;
    const parsed = Number.parseInt(raw, 10);
    if (!/^\d+$/.test(raw) || Number.isNaN(parsed) || parsed < min) {
        throw new Error(`${name} deve ser um número inteiro maior ou igual a ${min}.`);
    }
    return parsed;
}

export function boolFromEnv(name: string, fallback: boolean): boolean {
    const raw = process.env[name];
    if (raw === undefined || raw === '') return fallback;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    throw new Error(`${name} deve ser "true" ou "false".`);
}

export function enumFromEnv<const T extends string>(
    name: string,
    fallback: NoInfer<T>,
    allowed: readonly T[],
): T {
    const value = stringFromEnv(name, fallback).toLowerCase();
    if (!isOneOf(value, allowed)) {
        throw new Error(`${name} deve ser um destes valores: ${allowed.join(', ')}.`);
    }
    return value;
}

function isOneOf<T extends string>(value: string, allowed: readonly T[]): value is T {
    return (allowed as readonly string[]).includes(value);
}

export const LOG_LEVELS = ['error', 'warn', 'info', 'debug'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export const config = {
    bot: {
        flowFile: stringFromEnv('BOT_FLOW_FILE', 'config/flows/default.json'),
    },
    session: {
        ttlMs: intFromEnv('SESSION_TTL_MINUTES', 30) * 60 * 1000,
        driver: enumFromEnv('SESSION_DRIVER', 'memory', ['memory', 'redis']),
        redisUrl: stringFromEnv('REDIS_URL', 'redis://127.0.0.1:6379'),
    },
    rateLimit: {
        windowMs: intFromEnv('RATE_LIMIT_WINDOW_SECONDS', 10) * 1000,
        maxMessages: intFromEnv('RATE_LIMIT_MAX_MESSAGES', 5),
    },
    logging: {
        level: enumFromEnv('LOG_LEVEL', 'info', LOG_LEVELS),
        includeMessageBody: boolFromEnv('LOG_MESSAGE_BODY', false),
        hashSecret: stringFromEnv('LOG_HASH_SECRET', ''),
    },
    leads: {
        driver: enumFromEnv('LEAD_STORE_DRIVER', 'file', ['file', 'memory', 'postgres']),
        filePath: stringFromEnv('LEAD_STORE_PATH', 'data/leads.ndjson'),
        /** Usado quando LEAD_STORE_DRIVER=postgres. */
        databaseUrl: optionalEnv('DATABASE_URL'),
    },
    http: {
        /** Porta do servidor de /health, /ready e do webhook. HEALTH_PORT é o nome antigo. */
        port: intFromEnv('HTTP_PORT', intFromEnv('HEALTH_PORT', 3000, { min: 0 }), { min: 0 }),
    },
    messaging: {
        provider: enumFromEnv('MESSAGING_PROVIDER', 'wwebjs', ['wwebjs', 'cloud']),
    },
    whatsapp: {
        /** Em containers, aponta para o Chromium do sistema. */
        browserPath: optionalEnv('PUPPETEER_EXECUTABLE_PATH'),
    },
    cloud: {
        accessToken: optionalEnv('CLOUD_API_ACCESS_TOKEN'),
        phoneNumberId: optionalEnv('CLOUD_API_PHONE_NUMBER_ID'),
        appSecret: optionalEnv('CLOUD_API_APP_SECRET'),
        verifyToken: optionalEnv('CLOUD_API_VERIFY_TOKEN'),
        graphApiVersion: stringFromEnv('CLOUD_API_GRAPH_VERSION', 'v26.0'),
        webhookPath: stringFromEnv('CLOUD_API_WEBHOOK_PATH', '/webhook'),
    },
    admin: {
        /** Liga a API de leitura e o painel em /admin. Vazio: desligados. */
        apiToken: optionalEnv('ADMIN_API_TOKEN'),
    },
    ai: {
        /** Vazia: o passo `ai_reply` avisa o contato e o fluxo segue sem IA. */
        apiKey: optionalEnv('ANTHROPIC_API_KEY'),
        model: stringFromEnv('AI_MODEL', 'claude-opus-5-5'),
        timeoutMs: intFromEnv('AI_TIMEOUT_SECONDS', 20) * 1000,
    },
    reconnect: {
        initialDelayMs: intFromEnv('RECONNECT_INITIAL_SECONDS', 5) * 1000,
        maxDelayMs: intFromEnv('RECONNECT_MAX_SECONDS', 60) * 1000,
    },
} as const;

export type Config = typeof config;
