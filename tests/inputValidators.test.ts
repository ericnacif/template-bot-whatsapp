import { describe, expect, it } from 'vitest';
import { validateInput, isKnownValidator } from '../src/utils/inputValidators.ts';

describe('validateInput', () => {
    it('validates non-empty text', () => {
        expect(validateInput('Eric', 'non_empty')).toBe(true);
        expect(validateInput(' ', 'non_empty')).toBe(false);
    });

    it('validates positive integers within the limit', () => {
        expect(validateInput('3', 'positive_integer')).toBe(true);
        expect(validateInput('0', 'positive_integer')).toBe(false);
        expect(validateInput('51', 'positive_integer')).toBe(false);
    });

    it('validates real dates in the Brazilian format', () => {
        expect(validateInput('29/02/2028', 'date_br')).toBe(true);
        expect(validateInput('29/02/2027', 'date_br')).toBe(false);
        expect(validateInput('2027-02-28', 'date_br')).toBe(false);
    });

    it('compares a date with another lead field', () => {
        const context = { lead: { checkin: '20/10/2026' } };
        expect(validateInput('23/10/2026', 'date_after:checkin', context)).toBe(true);
        expect(validateInput('20/10/2026', 'date_after:checkin', context)).toBe(false);
        expect(validateInput('19/10/2026', 'date_after:checkin', context)).toBe(false);
    });

    it('rejects unknown validators', () => {
        expect(() => validateInput('valor', 'desconhecido')).toThrow(/desconhecido/);
    });

    it('reconhece apenas validadores conhecidos', () => {
        expect(isKnownValidator('date_br')).toBe(true);
        expect(isKnownValidator('date_after:checkin')).toBe(true);
        expect(isKnownValidator('date_after:')).toBe(false);
        expect(isKnownValidator('toString')).toBe(false);
        expect(isKnownValidator(undefined)).toBe(false);
    });
});
