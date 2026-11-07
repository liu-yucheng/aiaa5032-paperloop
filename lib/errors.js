// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/**
 * An error that the plugin can report to the model without losing the cause.
 * The `code` value is stable across releases.
 */
export class PaperLoopError extends Error {
    code;
    details;
    constructor(code, message, details = {}, options) {
        super(message, options);
        this.name = "PaperLoopError";
        this.code = code;
        this.details = details;
    }
}
/** Return a readable message for an unknown thrown value. */
export function errorMessage(error) {
    if (error instanceof Error) {
        return error.message;
    }
    if (typeof error === "string") {
        return error;
    }
    try {
        return JSON.stringify(error);
    }
    catch {
        return String(error);
    }
}
/** Return true when the value is a non-null object with string keys. */
export function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
/** Fail a closed union check at compile time. */
export function assertNever(value) {
    throw new Error(`Unexpected value: ${String(value)}`);
}
