/** One retained direction in its original sibling order. */
export interface ResearchDirection {
    readonly id: string;
    readonly title: string;
    readonly priority: number;
}
/** The validation result contains no directions when the tree is invalid. */
export interface ResearchTreeValidation {
    readonly problems: readonly string[];
    readonly directions: readonly ResearchDirection[];
}
/**
 * Check a bounded tree without trusting a model-written priority or executing its proposals.
 *
 * @param value The parsed research_tree.json value.
 * @returns Validation problems and the retained preorder directions.
 */
export declare function validateResearchTree(value: unknown): ResearchTreeValidation;
