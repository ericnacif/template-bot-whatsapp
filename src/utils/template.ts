/**
 * Replaces `{{ path.to.value }}` with values from the context. Missing values, and names that
 * are not the context's own (such as `toString`), become empty text.
 */
export function renderTemplate(text = '', context: object = {}): string {
    return text.replace(/{{\s*([\w.]+)\s*}}/g, (_match, path: string) => {
        const value = path
            .split('.')
            .reduce<unknown>(
                (current, key) =>
                    typeof current === 'object' && current !== null && Object.hasOwn(current, key)
                        ? (current as Record<string, unknown>)[key]
                        : undefined,
                context,
            );
        if (typeof value === 'string') return value;
        if (typeof value === 'number' || typeof value === 'boolean') return String(value);
        return typeof value === 'object' && value !== null ? JSON.stringify(value) : '';
    });
}
