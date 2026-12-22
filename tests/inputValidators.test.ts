import { describe, expect, it } from 'vitest';
import { validateInput, isKnownValidator } from '../src/utils/inputValidators.ts';

describe('validateInput', () => {
    it('validates non-empty text', () => {
        expect(validateInput('Eric', 'non_empty')).toBe(true);
        expect(validateInput(' ', 'non_empty')).toBe(false);
        expect(validateInput('A', 'non_empty')).toBe(true);
    });

    it('validates positive integers within the limit', () => {
        expect(validateInput('3', 'positive_integer')).toBe(true);
        expect(validateInput('0', 'positive_integer')).toBe(false);
        expect(validateInput('51', 'positive_integer')).toBe(true);
        expect(validateInput('10000', 'positive_integer')).toBe(false);
        expect(validateInput('20', 'max:20')).toBe(true);
        expect(validateInput('21', 'max:20')).toBe(false);
        expect(validateInput('0', 'max:20')).toBe(false);
    });

    it('validates emails pragmatically', () => {
        expect(validateInput('ana.souza@exemplo.com.br', 'email')).toBe(true);
        expect(validateInput('contato@exemplo.com', 'email')).toBe(true);
        expect(validateInput('ana.souza@exemplo', 'email')).toBe(false);
        expect(validateInput('ana exemplo.com', 'email')).toBe(false);
        expect(validateInput('ana souza@exemplo.com', 'email')).toBe(false);
        expect(validateInput('ana@exem plo.com', 'email')).toBe(false);
        expect(validateInput('@exemplo.com', 'email')).toBe(false);
        expect(validateInput('ana@@exemplo.com', 'email')).toBe(false);
    });

    it('validates Brazilian phone numbers with 10 or 11 digits', () => {
        expect(validateInput('(11) 3456-7890', 'phone_br')).toBe(true);
        expect(validateInput('(11) 91234-5678', 'phone_br')).toBe(true);
        expect(validateInput('+55 (11) 91234-5678', 'phone_br')).toBe(true);
        expect(validateInput('11912345678', 'phone_br')).toBe(true);
        expect(validateInput('(11) 3456-789', 'phone_br')).toBe(false);
        expect(validateInput('(11) 91234-56789', 'phone_br')).toBe(false);
        expect(validateInput('+55', 'phone_br')).toBe(false);
        expect(validateInput('telefone', 'phone_br')).toBe(false);
    });

    it('recognizes email and phone_br by name', () => {
        expect(isKnownValidator('email')).toBe(true);
        expect(isKnownValidator('phone_br')).toBe(true);
    });

    it('validates real dates in the Brazilian format', () => {
        expect(validateInput('29/02/2028', 'date_br')).toBe(true);
        expect(validateInput('29/02/2027', 'date_br')).toBe(false);
        expect(validateInput('2027-02-28', 'date_br')).toBe(false);
        expect(validateInput('01/01/2020', 'date_br')).toBe(true);
    });

    it('future_date_br accepts today or later by the calendar in Brazil', () => {
        // 23:30 in São Paulo on 14/09/2026 is already the 15th in UTC.
        const now = Date.UTC(2026, 8, 15, 2, 30);
        expect(validateInput('14/09/2026', 'future_date_br', { now })).toBe(true);
        expect(validateInput('13/09/2026', 'future_date_br', { now })).toBe(false);
        expect(validateInput('31/02/2027', 'future_date_br', { now })).toBe(false);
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
        expect(isKnownValidator('future_date_br')).toBe(true);
        expect(isKnownValidator('max:20')).toBe(true);
        expect(isKnownValidator('max:0')).toBe(false);
        expect(isKnownValidator('max:')).toBe(false);
        expect(isKnownValidator('date_after:checkin')).toBe(true);
        expect(isKnownValidator('date_after:')).toBe(false);
        expect(isKnownValidator('toString')).toBe(false);
        expect(isKnownValidator(undefined)).toBe(false);
    });
});
