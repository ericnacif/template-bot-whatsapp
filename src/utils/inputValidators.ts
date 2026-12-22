import type { LeadData } from '../domain/types.ts';

type Validator = (value: string) => boolean;

/** Upper bound of `positive_integer`: anything larger is a typo, not a real quantity. */
const MAX_POSITIVE_INTEGER = 9999;

export const validators = {
    non_empty(value) {
        return value.trim() !== '';
    },
    positive_integer(value) {
        return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= MAX_POSITIVE_INTEGER;
    },
    date_br(value) {
        return parseDateBr(value) !== null;
    },
    email(value) {
        // Pragmatic check, not RFC 5322: one `@`, no spaces, a dotted domain.
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    },
    phone_br(value) {
        // Spaces, dashes and parentheses are formatting only; the country code is optional.
        const digits = value.replace(/[\s()-]/g, '');
        const national = digits.startsWith('+55') ? digits.slice(3) : digits;
        return /^\d{10,11}$/.test(national);
    },
} satisfies Record<string, Validator>;

export type ValidatorName =
    keyof typeof validators | 'future_date_br' | `date_after:${string}` | `max:${number}`;

const DATE_AFTER_PREFIX = 'date_after:';
const MAX_PREFIX = 'max:';

/** Today at 00:00 UTC, by the calendar in Brazil (where the `DD/MM/YYYY` answers come from). */
function todayInBrazil(now: number): number {
    const [day, month, year] = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    })
        .format(now)
        .split('/')
        .map(Number) as [number, number, number];
    return Date.UTC(year, month - 1, day);
}

function hasValidator(name: string): name is keyof typeof validators {
    return Object.hasOwn(validators, name);
}

/** Converts `DD/MM/YYYY` to a UTC timestamp, or `null` when the date does not exist. */
function parseDateBr(value: string): number | null {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
    if (!match) return null;
    const [day, month, year] = [match[1], match[2], match[3]].map(Number) as [
        number,
        number,
        number,
    ];
    const date = new Date(Date.UTC(year, month - 1, day));
    const isRealDate =
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day;
    return isRealDate ? date.getTime() : null;
}

export function dateBrToTimestamp(value: string | undefined): number | null {
    return value === undefined ? null : parseDateBr(value);
}

/**
 * Tells whether the name matches a known validator.
 * Accepts the fixed validators and the `date_after:<field>` form.
 */
export function isKnownValidator(name: unknown): name is ValidatorName {
    if (typeof name !== 'string') return false;
    if (name.startsWith(DATE_AFTER_PREFIX)) return name.length > DATE_AFTER_PREFIX.length;
    if (name.startsWith(MAX_PREFIX)) return /^max:[1-9]\d*$/.test(name);
    return name === 'future_date_br' || hasValidator(name);
}

export function validateInput(
    value: string,
    validatorName = 'non_empty',
    context: { lead?: LeadData; now?: number } = {},
): boolean {
    const normalizedValue = value.trim();

    if (validatorName === 'future_date_br') {
        const timestamp = parseDateBr(normalizedValue);
        return timestamp !== null && timestamp >= todayInBrazil(context.now ?? Date.now());
    }

    if (validatorName.startsWith(MAX_PREFIX)) {
        const max = Number(validatorName.slice(MAX_PREFIX.length));
        return (
            /^\d+$/.test(normalizedValue) &&
            Number(normalizedValue) >= 1 &&
            Number(normalizedValue) <= max
        );
    }

    if (validatorName.startsWith(DATE_AFTER_PREFIX)) {
        const field = validatorName.slice(DATE_AFTER_PREFIX.length);
        const timestamp = dateBrToTimestamp(normalizedValue);
        const referenceTimestamp = dateBrToTimestamp(context.lead?.[field]);
        return timestamp !== null && referenceTimestamp !== null && timestamp > referenceTimestamp;
    }

    if (!hasValidator(validatorName)) throw new Error(`Unknown validator: ${validatorName}`);
    return validators[validatorName](normalizedValue);
}
