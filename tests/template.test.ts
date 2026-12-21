import { describe, expect, it } from 'vitest';
import { renderTemplate } from '../src/utils/template.ts';

describe('renderTemplate', () => {
    it('substitui valores aninhados', () => {
        expect(renderTemplate('Olá, {{ lead.name }}!', { lead: { name: 'Eric' } })).toBe(
            'Olá, Eric!',
        );
    });

    it('substitui valores ausentes por texto vazio', () => {
        expect(renderTemplate('Telefone: {{lead.phone}}', { lead: {} })).toBe('Telefone: ');
    });
});
