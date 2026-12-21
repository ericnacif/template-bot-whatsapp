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
} satisfies Record<string, Validator>;

export type ValidatorName = keyof typeof validators | `date_after:${string}`;

const DATE_AFTER_PREFIX = 'date_after:';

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

    if (!hasValidator(validatorName)) throw new Error(`Unknown validator: ${validatorName}`);
    return validators[validatorName](normalizedValue);
}
