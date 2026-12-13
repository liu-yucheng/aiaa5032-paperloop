import type { HelpSnapshot } from "./types.js";
/** One command line of the compact page. */
export interface HelpCommandLine {
    readonly command: string;
    readonly usage: string;
    readonly note: string;
}
/** The commands of the compact page, in display order. */
export declare const HELP_COMMANDS: readonly HelpCommandLine[];
/** The tool names that have no command. */
export declare const HELP_TOOL_ONLY_NAMES: readonly string[];
/** One topic that `--topics` accepts. */
export interface HelpTopicSpec {
    readonly id: string;
    readonly summary: string;
}
/** The detailed topics in display order. */
export declare const HELP_TOPICS: readonly HelpTopicSpec[];
/** The topic identifiers that `--topics` accepts. */
export declare const HELP_TOPIC_IDS: readonly string[];
/** The compact page topic line. */
export declare const HELP_TOPICS_LINE: string;
/** The usage line of the help command. */
export declare const HELP_COMMAND_USAGE: string;
/** The usage line of the factory-reset command. */
export declare const CLEAR_APPDATA_COMMAND_USAGE = "Usage: `/paperloop_clear_appdata [--yes]`. No option prints what a reset would delete.";
/** The usage line of the app-data import command. */
export declare const IMPORT_APPDATA_COMMAND_USAGE: string;
/** The usage line of the app-data export command. */
export declare const EXPORT_APPDATA_COMMAND_USAGE: string;
/** Return the topic specification with this identifier. */
export declare function findHelpTopic(id: string): HelpTopicSpec | undefined;
/** Split one `--topics` value into accepted identifiers. */
export declare function normalizeHelpTopics(raw: string): {
    topics: string[];
    unknown: string[];
};
/** Return the cache key of one detailed page. */
export declare function helpCacheKey(topics: readonly string[]): string;
/** Return the cache file of one detailed page. */
export declare function helpCacheFile(appData: string, topics: readonly string[]): string;
/** Return the live state lines of the page. */
export declare function renderHelpState(snapshot: HelpSnapshot): string;
/** Render the compact page. */
export declare function renderHelpIndex(snapshot: HelpSnapshot, note?: string): string;
/**
 * Answer one help command input.
 *
 * An input without `--topics` prints the compact page. A topic word that is not a `--topics`
 * value prints the compact page with a note, because the detailed text comes from a subagent.
 */
export declare function answerHelpQuestion(rawInput: string, snapshot: HelpSnapshot): string;
/** Render the static page of one topic, when no subagent is available. */
export declare function renderHelpTopicFallback(topics: readonly string[], snapshot: HelpSnapshot): string;
/** Return the facts that a detailed page must use. */
export declare function helpFacts(snapshot: HelpSnapshot): string;
/** Build the prompt of one detailed page. */
export declare function buildHelpPrompt(topics: readonly string[], snapshot: HelpSnapshot): string;
