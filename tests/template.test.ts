import { describe, expect, it } from 'vitest';
import { renderTemplate } from '../src/utils/template.ts';

describe('renderTemplate', () => {
    it('replaces nested values', () => {
        expect(renderTemplate('Olá, {{ lead.name }}!', { lead: { name: 'Eric' } })).toBe(
            'Olá, Eric!',
        );
    });

    it('replaces missing values with empty text', () => {
        expect(renderTemplate('Telefone: {{lead.phone}}', { lead: {} })).toBe('Telefone: ');
    });

    it('renders null as empty text and numbers as they are', () => {
        expect(renderTemplate('[{{a}}|{{b}}|{{c}}]', { a: null, b: 2, c: false })).toBe(
            '[|2|false]',
        );
    });

    it('never reads names the context does not own, such as toString', () => {
        expect(renderTemplate('x{{lead.toString}}y{{lead.constructor.name}}z', { lead: {} })).toBe(
            'xyz',
        );
    });
});
