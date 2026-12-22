/**
 * How typed text is compared with trigger words, keywords and menu options: one Unicode form
 * (a phone may send "não" precomposed or decomposed), single spaces and lower case, so "Sim",
 * "sim" and "  SIM " are the same answer.
 */
export function normalized(value: string): string {
    return value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('pt-BR');
}
