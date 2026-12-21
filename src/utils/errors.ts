/** Extrai uma mensagem legível de qualquer valor lançado. */
export function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
