import type { LeadData } from '../domain/types.ts';

type Validator = (value: string) => boolean;

export const validators = {
    non_empty(value) {
        return value.trim().length >= 2;
    },
    positive_integer(value) {
        return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 50;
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

export type ValidatorName = keyof typeof validators | `date_after:${string}`;

const DATE_AFTER_PREFIX = 'date_after:';

function hasValidator(name: string): name is keyof typeof validators {
    return Object.hasOwn(validators, name);
}

/** Converte `DD/MM/AAAA` em timestamp UTC, ou `null` se a data não existir. */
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
 * Informa se o nome corresponde a um validador conhecido.
 * Aceita os validadores fixos e a forma `date_after:<campo>`.
 */
export function isKnownValidator(name: unknown): name is ValidatorName {
    if (typeof name !== 'string') return false;
    if (name.startsWith(DATE_AFTER_PREFIX)) return name.length > DATE_AFTER_PREFIX.length;
    return hasValidator(name);
}

export function validateInput(
    value: string,
    validatorName = 'non_empty',
    context: { lead?: LeadData } = {},
): boolean {
    const normalizedValue = value.trim();

    if (validatorName.startsWith(DATE_AFTER_PREFIX)) {
        const field = validatorName.slice(DATE_AFTER_PREFIX.length);
        const timestamp = dateBrToTimestamp(normalizedValue);
        const referenceTimestamp = dateBrToTimestamp(context.lead?.[field]);
        return timestamp !== null && referenceTimestamp !== null && timestamp > referenceTimestamp;
    }

    if (!hasValidator(validatorName)) throw new Error(`Validador desconhecido: ${validatorName}`);
    return validators[validatorName](normalizedValue);
}
