/** Portuguese words too common to tell one passage from another, without accents. */
const STOPWORDS = new Set(
    (
        'a ao aos as ate com como da das de dela dele do dos e ela elas ele eles em entre era essa ' +
        'esse esta estao estar este eu foi for ha isso isto ja la lhe mais mas me mesmo meu minha ' +
        'muito na nao nas nem no nos nossa nosso num numa o os ou para pela pelas pelo pelos por ' +
        'pra pro qual quais quando que quem se sem ser seu sua sao so tambem te tem tenho ter um ' +
        'uma umas uns voce voces oi ola bom boa dia tarde noite favor gostaria queria quero saber ' +
        'posso pode podem consigo vai vou'
    ).split(' '),
);

/** Folds Portuguese plurals, so "quartos" finds "quarto" and "animais" finds "animal". */
function singular(word: string): string {
    if (word.length < 4) return word;
    if (/(oes|aes|aos)$/.test(word)) return `${word.slice(0, -3)}ao`;
    if (word.length > 4 && /[aeou]is$/.test(word)) return `${word.slice(0, -2)}l`;
    if (word.endsWith('ns')) return `${word.slice(0, -2)}m`;
    if (/[rz]es$/.test(word)) return word.slice(0, -2);
    if (/[^s]s$/.test(word)) return word.slice(0, -1);
    return word;
}

/**
 * Words used to compare a question with a passage: lower case, no accents (people often skip
 * them on the phone), hyphens joined ("wi-fi" and "wifi" match), no stopwords, singular.
 */
export function tokenize(text: string): string[] {
    const words =
        text
            .normalize('NFD')
            .replace(/\p{M}/gu, '')
            .toLowerCase()
            .replace(/(?<=\p{L})-(?=\p{L})/gu, '')
            .match(/[\p{L}\p{N}]+/gu) ?? [];
    return words.filter((word) => !STOPWORDS.has(word)).map(singular);
}
