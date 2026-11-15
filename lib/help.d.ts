/**
 * The help manual of the PaperLoop plugin.
 *
 * The manual is deterministic. The catalog below holds the guidance, and a keyword score
 * selects the topics that match a question. The live app-data state comes from the service,
 * so an answer always states the next step for this machine.
 */
import type { HelpSnapshot, HelpTopic } from "./types.js";
/** The manual topics in display order. */
export declare const HELP_TOPICS: readonly HelpTopic[];
/** The topic that `/paperloop_help` prints when the input names no topic. */
export declare const HELP_INDEX_TOPIC_ID = "start";
/** Return the topic with this identifier, or undefined when no topic has it. */
export declare function findHelpTopic(id: string): HelpTopic | undefined;
/** Return the state lines that an answer appends. */
export declare function renderHelpState(snapshot: HelpSnapshot): string;
/** Render the topic list with the live state. */
export declare function renderHelpIndex(snapshot: HelpSnapshot, note?: string): string;
/** Render one topic with its body and its related topics. */
export declare function renderHelpTopic(topic: HelpTopic, snapshot: HelpSnapshot): string;
/** Return the topics that match the question, best first. */
export declare function rankHelpTopics(question: string): HelpTopic[];
/**
 * Answer one help command input.
 *
 * The input holds optional question words. No word, `?`, or `help` prints the topic list.
 * A question word that matches no topic prints the topic list with a short note.
 */
export declare function answerHelpQuestion(rawInput: string, snapshot: HelpSnapshot): string;
/** The short usage line of the help command. */
export declare const HELP_COMMAND_USAGE = "Usage: `/paperloop_help [<question> ... | <topic_id>]`. No argument prints every topic.";
/** The short usage line of the factory-reset command. */
export declare const CLEAR_APPDATA_COMMAND_USAGE = "Usage: `/paperloop_clear_appdata [--yes]`. No option prints what a reset would delete.";
