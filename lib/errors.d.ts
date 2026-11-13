/** Error helpers with stable machine-readable codes. */
export type PaperLoopErrorCode = "INVALID_ARGUMENT" | "INVALID_PATH" | "NOT_INITIALIZED" | "ALREADY_INITIALIZED" | "CONFIG_INVALID" | "INTEGRITY_VIOLATION" | "RUN_IN_PROGRESS" | "RUN_NOT_FOUND" | "SUBAGENT_UNAVAILABLE" | "SUBAGENT_FAILED" | "STAGE_TIMEOUT" | "STAGE_BLOCKED" | "FILE_IO" | "AUDIT_FAILED" | "SELF_EVOLUTION_DISABLED" | "SELF_EVALUATION_DISABLED";
/**
 * An error that the plugin can report to the model without losing the cause.
 * The `code` value is stable across releases.
 */
export declare class PaperLoopError extends Error {
    readonly code: PaperLoopErrorCode;
    readonly details: Readonly<Record<string, unknown>>;
    constructor(code: PaperLoopErrorCode, message: string, details?: Readonly<Record<string, unknown>>, options?: {
        cause?: unknown;
    });
}
/** Return a readable message for an unknown thrown value. */
export declare function errorMessage(error: unknown): string;
/** Return true when the value is a non-null object with string keys. */
export declare function isRecord(value: unknown): value is Record<string, unknown>;
/** Fail a closed union check at compile time. */
export declare function assertNever(value: never): never;
