import { describe, expect, it } from 'vitest';
import { validateInput, isKnownValidator } from '../src/utils/inputValidators.ts';

describe('validateInput', () => {
    it('valida textos não vazios', () => {
        expect(validateInput('Eric', 'non_empty')).toBe(true);
        expect(validateInput(' ', 'non_empty')).toBe(false);
    });

    it('valida inteiros positivos dentro do limite', () => {
        expect(validateInput('3', 'positive_integer')).toBe(true);
        expect(validateInput('0', 'positive_integer')).toBe(false);
        expect(validateInput('51', 'positive_integer')).toBe(false);
    });

    it('valida e-mails de forma pragmática', () => {
        expect(validateInput('ana.souza@exemplo.com.br', 'email')).toBe(true);
        expect(validateInput('contato@exemplo.com', 'email')).toBe(true);
        expect(validateInput('ana.souza@exemplo', 'email')).toBe(false);
        expect(validateInput('ana exemplo.com', 'email')).toBe(false);
        expect(validateInput('@exemplo.com', 'email')).toBe(false);
        expect(validateInput('ana@@exemplo.com', 'email')).toBe(false);
    });

    it('valida telefone brasileiro com 10 ou 11 dígitos', () => {
        expect(validateInput('(11) 3456-7890', 'phone_br')).toBe(true);
        expect(validateInput('(11) 91234-5678', 'phone_br')).toBe(true);
        expect(validateInput('+55 (11) 91234-5678', 'phone_br')).toBe(true);
        expect(validateInput('11912345678', 'phone_br')).toBe(true);
        expect(validateInput('(11) 3456-789', 'phone_br')).toBe(false);
        expect(validateInput('(11) 91234-56789', 'phone_br')).toBe(false);
        expect(validateInput('+55', 'phone_br')).toBe(false);
        expect(validateInput('telefone', 'phone_br')).toBe(false);
    });

    it('reconhece os novos validadores pelo nome', () => {
        expect(isKnownValidator('email')).toBe(true);
        expect(isKnownValidator('phone_br')).toBe(true);
    });

    it('valida datas reais no formato brasileiro', () => {
        expect(validateInput('29/02/2028', 'date_br')).toBe(true);
        expect(validateInput('29/02/2027', 'date_br')).toBe(false);
        expect(validateInput('2027-02-28', 'date_br')).toBe(false);
    });

    it('compara uma data com outro campo do lead', () => {
        const context = { lead: { checkin: '20/10/2026' } };
        expect(validateInput('23/10/2026', 'date_after:checkin', context)).toBe(true);
        expect(validateInput('20/10/2026', 'date_after:checkin', context)).toBe(false);
        expect(validateInput('19/10/2026', 'date_after:checkin', context)).toBe(false);
    });

    it('rejeita validadores desconhecidos', () => {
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
