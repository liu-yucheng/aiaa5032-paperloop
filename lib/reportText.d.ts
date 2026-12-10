/**
 * Decode the character entities of one HTML text fragment.
 *
 * @param text The text fragment that may hold an entity.
 * @returns The same text with each known entity replaced by its character.
 */
export declare function decodeHtmlEntities(text: string): string;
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
export declare function htmlToVisibleText(html: string): string;
/**
 * Tell whether one report page names the explored direction and a direction of the paper.
 *
 * @param html The source of the report page.
 * @returns True when the visible text names both directions.
 */
export declare function reportDistinguishesDirections(html: string): boolean;
