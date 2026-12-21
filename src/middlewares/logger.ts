/**
 * Logger estruturado com níveis: cada linha sai como JSON, pronta para coleta.
 */
import crypto from 'node:crypto';
import type { Config, LogLevel } from '../config.ts';
import type { IncomingMessage } from '../domain/types.ts';

export type LogMeta = Record<string, unknown>;
export type LoggerSettings = Config['logging'];

const LEVELS: Record<LogLevel, number> = { error: 0, warn: 1, info: 2, debug: 3 };

let settings: LoggerSettings = { level: 'info', includeMessageBody: false, hashSecret: '' };
let runtimeHashSecret = crypto.randomBytes(32).toString('hex');

/** Applies the logging settings. Called once by the composition root, before anything logs. */
export function configureLogger(next: LoggerSettings): void {
    settings = next;
    if (next.hashSecret) runtimeHashSecret = next.hashSecret;
}

function shouldLog(level: LogLevel): boolean {
    return LEVELS[level] <= LEVELS[settings.level];
}

function emit(level: LogLevel, message: string, meta: LogMeta = {}): void {
    if (!shouldLog(level)) return;
    const line = JSON.stringify({ ts: new Date().toISOString(), level, message, ...meta });
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
}

export const logInfo = (message: string, meta?: LogMeta): void => emit('info', message, meta);
export const logWarn = (message: string, meta?: LogMeta): void => emit('warn', message, meta);
export const logError = (message: string, meta?: LogMeta): void => emit('error', message, meta);
export const logDebug = (message: string, meta?: LogMeta): void => emit('debug', message, meta);

/** Registra uma mensagem recebida sem expor o número e, por padrão, sem o conteúdo. */
export function logMessage(message: Pick<IncomingMessage, 'from' | 'body'>): void {
    const { body } = message;
    const meta: LogMeta = {
        userHash: anonymizeUserId(message.from),
        bodyLength: Buffer.byteLength(body, 'utf8'),
    };

    if (settings.includeMessageBody) {
        meta.body = body;
    }

    logInfo('message_received', meta);
}

/** HMAC curto e estável do identificador, para correlacionar logs sem guardar o telefone. */
export function anonymizeUserId(userId: string, secret = runtimeHashSecret): string {
    return crypto.createHmac('sha256', secret).update(userId).digest('hex').slice(0, 16);
}
