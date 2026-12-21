/**
 * Substitui `{{ caminho.do.valor }}` pelos valores do contexto.
 * Valores ausentes viram texto vazio.
 */
export function renderTemplate(text = '', context: object = {}): string {
    return text.replace(/{{\s*([\w.]+)\s*}}/g, (_match, path: string) => {
        const value = path
            .split('.')
            .reduce<unknown>(
                (current, key) =>
                    typeof current === 'object' && current !== null
                        ? (current as Record<string, unknown>)[key]
                        : undefined,
                context,
            );
        if (value === undefined || value === null) return '';
        return typeof value === 'string' ? value : JSON.stringify(value);
    });
}
