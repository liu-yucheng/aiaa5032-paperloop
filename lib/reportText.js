// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/**
 * Read the visible text of a report page and decide whether the page names both directions.
 *
 * A report page is HTML. The words of one sentence may sit in different elements, an entity
 * may stand for a space, and a heading may wrap the words that the reader sees. The checks of
 * the plugin therefore read the visible text of the page instead of the raw markup. A report
 * that states the distinction with an equivalent name for either direction also passes,
 * because the requirement is a statement of content and not a spelling test.
 */
/** The words that name the explored direction. */
const INNOVATION_DIRECTION_PATTERN = /\binnovation(?:'s)?[\s-]+directions?\b|\binnovative[\s-]+directions?\b|\bdirections?[\s-]+of[\s-]+the[\s-]+innovation\b/i;
/** The words that name a direction of the original paper. */
const PAPER_DIRECTION_PATTERN = /\boriginal[\s-]+(?:paper|work|study|manuscript|article)\b|\bsource[\s-]+paper\b|\bprior[\s-]+paper\b|\bpaper(?:'s)?[\s-]+(?:own[\s-]+)?directions?\b|\bdirections?[\s-]+of[\s-]+the[\s-]+paper\b/i;
/** The named entities that a report page uses between two words of one phrase. */
const NAMED_ENTITIES = {
    amp: "&",
    apos: "'",
    gt: ">",
    hellip: "...",
    ldquo: '"',
    lsquo: "'",
    lt: "<",
    mdash: "-",
    nbsp: " ",
    ndash: "-",
    quot: '"',
    rdquo: '"',
    rsquo: "'",
    thinsp: " ",
    zwsp: "",
};
/**
 * Decode the character entities of one HTML text fragment.
 *
 * @param text The text fragment that may hold an entity.
 * @returns The same text with each known entity replaced by its character.
 */
export function decodeHtmlEntities(text) {
    return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, body) => {
        if (body.startsWith("#")) {
            const hexadecimal = body[1]?.toLowerCase() === "x";
            const digits = hexadecimal ? body.slice(2) : body.slice(1);
            const code = Number.parseInt(digits, hexadecimal ? 16 : 10);
            if (!Number.isFinite(code) || code < 0x20 || code > 0x10ffff) {
                return match;
            }
            return String.fromCodePoint(code);
        }
        return NAMED_ENTITIES[body.toLowerCase()] ?? match;
    });
}
/**
 * Reduce one HTML page to its visible text in one lower-case line.
 *
 * The function drops the content of a script element, the content of a style element, every
 * comment, and every tag. It decodes each entity, folds each run of white space into one
 * space, and trims the result. A reader of the page sees the same words in the same order.
 *
 * @param html The source of the page.
 * @returns The visible text of the page, in lower case, with one space between two words.
 */
export function htmlToVisibleText(html) {
    const withoutHidden = html
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, " ");
    const withoutTags = withoutHidden.replace(/<[^>]*>/g, " ");
    return decodeHtmlEntities(withoutTags).replace(/\s+/g, " ").trim().toLowerCase();
}
/**
 * Tell whether one report page names the explored direction and a direction of the paper.
 *
 * @param html The source of the report page.
 * @returns True when the visible text names both directions.
 */
export function reportDistinguishesDirections(html) {
    const text = htmlToVisibleText(html);
    return INNOVATION_DIRECTION_PATTERN.test(text) && PAPER_DIRECTION_PATTERN.test(text);
}
