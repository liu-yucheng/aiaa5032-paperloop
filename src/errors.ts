// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Error helpers with stable machine-readable codes. */

export type PaperLoopErrorCode =
  | "INVALID_ARGUMENT"
  | "INVALID_PATH"
  | "NOT_INITIALIZED"
  | "ALREADY_INITIALIZED"
  | "CONFIG_INVALID"
  | "INTEGRITY_VIOLATION"
  | "RUN_IN_PROGRESS"
  | "RUN_NOT_FOUND"
  | "SUBAGENT_UNAVAILABLE"
  | "SUBAGENT_FAILED"
  | "STAGE_TIMEOUT"
  | "STAGE_BLOCKED"
  | "FILE_IO"
  | "AUDIT_FAILED"
  | "SELF_EVOLUTION_DISABLED"
  | "SELF_EVALUATION_DISABLED";

/**
 * An error that the plugin can report to the model without losing the cause.
 * The `code` value is stable across releases.
 */
export class PaperLoopError extends Error {
  readonly code: PaperLoopErrorCode;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(
    code: PaperLoopErrorCode,
    message: string,
    details: Readonly<Record<string, unknown>> = {},
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "PaperLoopError";
    this.code = code;
    this.details = details;
  }
}

/** Return a readable message for an unknown thrown value. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

/** Return true when the value is a non-null object with string keys. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Fail a closed union check at compile time. */
export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`);
}
