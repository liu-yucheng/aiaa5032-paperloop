// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * HTTP bridge and settings activation for the PaperLoop settings page.
 *
 * The client page cannot write host settings directly. It sends one POST
 * request to this bridge. The bridge validates the request, writes the
 * `appDataRoot` field, the seven stage time limit fields, or the validation
 * rollback streak, and copies, resets, or clears the app-data tree.
 */

import type { IncomingMessage, ServerResponse } from "node:http";

import { SETTINGS_NAMESPACE, SETTINGS_ROUTE_PREFIX } from "./constants.js";
import type { PluginContext, SettingsOperation, SettingsService, WebRoute } from "./dsh.js";
import { PaperLoopError, errorMessage } from "./errors.js";
import {
  STAGE_TIME_LIMIT_SETTINGS,
  normalizeTimeLimitOverride,
} from "./timeLimits.js";
import {
  MAX_VALIDATION_ROLLBACK_STREAK,
  MIN_VALIDATION_ROLLBACK_STREAK,
  VALIDATION_ROLLBACK_STREAK_SETTING_KEY,
  formatRollbackStreak,
  isValidRollbackStreak,
} from "./rollbackPolicy.js";
import {
  clearAppData,
  defaultAppDataRoot,
  ensureAppDataSeed,
  normalizeAppDataRoot,
  resetAppData,
} from "./seed.js";
import type { PaperLoopService } from "./service.js";
import type { SettingsInfo } from "./types.js";
import { readUiState } from "./uiState.js";

const BODY_LIMIT = 64 * 1024;



/** Register the automatic-page suppression and the HTTP bridge. */
export function registerSettingsBridge(
  ctx: PluginContext,
  service: PaperLoopService,
): void {
  ctx.inject(["settings"], (settingsContext) => {
    settingsContext.effect(() => {
      const settings = requireSettings(settingsContext);
      return settings.configure({ auto: false }, settingsContext.fiber);
    }, "paperloop-settings-page");
  });

  ctx.inject(["settings", "webServer"], (serverContext) => {
    serverContext.effect(() => {
      const settings = requireSettings(serverContext);
      const webServer = serverContext.webServer;
      if (webServer === undefined) {
        return () => {};
      }
      const disposers = [
        webServer.register({
          kind: "exact",
          path: `${SETTINGS_ROUTE_PREFIX}/describe`,
          handler: (request, response) => describeRoute(request, response, service),
        }),
        webServer.register({
          kind: "exact",
          path: `${SETTINGS_ROUTE_PREFIX}/save`,
          handler: (request, response) =>
            saveRoute(request, response, service, settings),
        }),
        webServer.register({
          kind: "exact",
          path: `${SETTINGS_ROUTE_PREFIX}/clear`,
          handler: (request, response) =>
            clearRoute(request, response, service, settings),
        }),
        webServer.register({
          kind: "exact",
          path: `${SETTINGS_ROUTE_PREFIX}/reset`,
          handler: (request, response) =>
            resetRoute(request, response, service, settings),
        }),
        webServer.register({
          kind: "exact",
          path: `${SETTINGS_ROUTE_PREFIX}/limits`,
          handler: (request, response) =>
            limitsRoute(request, response, service, settings),
        }),
        webServer.register({
          kind: "exact",
          path: `${SETTINGS_ROUTE_PREFIX}/limits-reset`,
          handler: (request, response) =>
            limitsResetRoute(request, response, service, settings),
        }),
        webServer.register({
          kind: "exact",
          path: `${SETTINGS_ROUTE_PREFIX}/rollback`,
          handler: (request, response) =>
            rollbackRoute(request, response, service, settings),
        }),
        webServer.register({
          kind: "exact",
          path: `${SETTINGS_ROUTE_PREFIX}/state`,
          handler: (request, response) => stateRoute(request, response, service),
        }),
      ];
      return () => {
        for (const dispose of disposers) {
          dispose();
        }
      };
    }, "paperloop-settings-bridge");
  });
}

async function describeRoute(
  request: IncomingMessage,
  response: ServerResponse,
  service: PaperLoopService,
): Promise<void> {
  if (!guard(request, response)) {
    return;
  }
  try {
    sendValue(response, await info(service));
  } catch (error) {
    sendError(response, error);
  }
}

async function saveRoute(
  request: IncomingMessage,
  response: ServerResponse,
  service: PaperLoopService,
  settings: SettingsService,
): Promise<void> {
  if (!guard(request, response)) {
    return;
  }
  try {
    const body = await readJson(request, response);
    if (body === undefined) {
      return;
    }
    const raw = typeof body.appDataRoot === "string" ? body.appDataRoot : "";
    const normalized = normalizeAppDataRoot(raw);
    const stored = normalized === defaultAppDataRoot() ? "" : normalized;
    await settings.mutate(SETTINGS_NAMESPACE, [
      { op: "set", path: ["appDataRoot"], value: stored },
    ]);
    await ensureAppDataSeed(normalized);
    sendValue(response, await info(service));
  } catch (error) {
    sendError(response, error);
  }
}

async function clearRoute(
  request: IncomingMessage,
  response: ServerResponse,
  service: PaperLoopService,
  _settings: SettingsService,
): Promise<void> {
  if (!guard(request, response)) {
    return;
  }
  try {
    const body = await readJson(request, response);
    if (body === undefined) {
      return;
    }
    if (body.confirm !== true) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        "The clear request must include confirm: true.",
      );
    }
    const current = await info(service);
    await clearAppData(current.effectiveRoot);
    sendValue(response, await info(service));
  } catch (error) {
    sendError(response, error);
  }
}

async function resetRoute(
  request: IncomingMessage,
  response: ServerResponse,
  service: PaperLoopService,
  _settings: SettingsService,
): Promise<void> {
  if (!guard(request, response)) {
    return;
  }
  try {
    const body = await readJson(request, response);
    if (body === undefined) {
      return;
    }
    if (body.confirm !== true) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        "The reset request must include confirm: true.",
      );
    }
    const current = await info(service);
    await resetAppData(current.effectiveRoot);
    sendValue(response, await info(service));
  } catch (error) {
    sendError(response, error);
  }
}

async function limitsRoute(
  request: IncomingMessage,
  response: ServerResponse,
  service: PaperLoopService,
  settings: SettingsService,
): Promise<void> {
  if (!guard(request, response)) {
    return;
  }
  try {
    const body = await readJson(request, response);
    if (body === undefined) {
      return;
    }
    const raw = body.stageTimeLimits;
    if (raw !== undefined && (typeof raw !== "object" || raw === null || Array.isArray(raw))) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        "stageTimeLimits must be a JSON object that maps a stage id to seconds.",
      );
    }
    const values = (raw ?? {}) as Record<string, unknown>;
    const operations: SettingsOperation[] = [];
    for (const setting of STAGE_TIME_LIMIT_SETTINGS) {
      if (!(setting.stage in values)) {
        continue;
      }
      const value = values[setting.stage];
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw new PaperLoopError(
          "INVALID_ARGUMENT",
          `The time limit for ${setting.label} must be a number of seconds. ` +
            "Use 0 for the value in the read-only configuration.",
        );
      }
      operations.push({
        op: "set",
        path: [setting.key],
        value: normalizeTimeLimitOverride(value),
      });
    }
    if (operations.length === 0) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        "The request must name at least one stage time limit.",
      );
    }
    await settings.mutate(SETTINGS_NAMESPACE, operations);
    sendValue(response, await info(service));
  } catch (error) {
    sendError(response, error);
  }
}

async function limitsResetRoute(
  request: IncomingMessage,
  response: ServerResponse,
  service: PaperLoopService,
  settings: SettingsService,
): Promise<void> {
  if (!guard(request, response)) {
    return;
  }
  try {
    const operations: SettingsOperation[] = STAGE_TIME_LIMIT_SETTINGS.map((setting) => ({
      op: "set" as const,
      path: [setting.key],
      value: 0,
    }));
    await settings.mutate(SETTINGS_NAMESPACE, operations);
    sendValue(response, await info(service));
  } catch (error) {
    sendError(response, error);
  }
}

/**
 * Write the rollback streak threshold of the validation split.
 *
 * The request carries the `streak` field. The value 0 clears the override, so
 * the read-only configuration applies. Any other value must be a whole number
 * from the minimum through the maximum.
 */
async function rollbackRoute(
  request: IncomingMessage,
  response: ServerResponse,
  service: PaperLoopService,
  settings: SettingsService,
): Promise<void> {
  if (!guard(request, response)) {
    return;
  }
  try {
    const body = await readJson(request, response);
    if (body === undefined) {
      return;
    }
    const raw = body.streak;
    if (raw === undefined) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        "The request must include the streak field.",
      );
    }
    if (typeof raw !== "number" || !Number.isInteger(raw)) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        "The rollback streak must be a whole number of passes. Use 0 for the value in the " +
          "read-only configuration.",
      );
    }
    if (raw !== 0 && !isValidRollbackStreak(raw)) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        `The rollback streak must be 0 or a number from ${formatRollbackStreak(
          MIN_VALIDATION_ROLLBACK_STREAK,
        )} through ${formatRollbackStreak(MAX_VALIDATION_ROLLBACK_STREAK)}.`,
      );
    }
    await settings.mutate(SETTINGS_NAMESPACE, [
      { op: "set", path: [VALIDATION_ROLLBACK_STREAK_SETTING_KEY], value: raw },
    ]);
    sendValue(response, await info(service));
  } catch (error) {
    sendError(response, error);
  }
}

/**
 * Answer one read-only request with the state that the browser panels show.
 *
 * The route accepts GET, because a panel polls it. It rejects a cross-site request the same way
 * that the writing routes do.
 */
async function stateRoute(
  request: IncomingMessage,
  response: ServerResponse,
  service: PaperLoopService,
): Promise<void> {
  if (!guardRead(request, response)) {
    return;
  }
  try {
    const info = await service.settingsInfo();
    const limits = info.stageTimeLimits;
    const state = await readUiState(service.appDataRootPath(), limits, info.stallStreakLimit);
    sendJson(response, 200, { ok: true, value: state });
  } catch (error) {
    sendError(response, error);
  }
}

/** Reject every method except GET and every cross-site request. */
function guardRead(request: IncomingMessage, response: ServerResponse): boolean {
  if (request.method !== "GET") {
    sendJson(response, 405, { ok: false, code: "METHOD_NOT_ALLOWED", message: "Use GET." });
    return false;
  }
  return guardOrigin(request, response);
}

async function info(service: PaperLoopService): Promise<SettingsInfo> {
  return service.settingsInfo();
}

function requireSettings(ctx: PluginContext): SettingsService {
  const settings = ctx.settings;
  if (settings === undefined) {
    throw new PaperLoopError(
      "CONFIG_INVALID",
      "The DSH settings service is not available in this profile.",
    );
  }
  return settings;
}

function guard(request: IncomingMessage, response: ServerResponse): boolean {
  if (request.method !== "POST") {
    sendJson(response, 405, { ok: false, code: "METHOD_NOT_ALLOWED", message: "Use POST." });
    return false;
  }
  return guardOrigin(request, response);
}

/** Reject a cross-site request and a request whose origin does not match its host. */
function guardOrigin(request: IncomingMessage, response: ServerResponse): boolean {
  if (request.headers["sec-fetch-site"] === "cross-site") {
    sendJson(response, 403, {
      ok: false,
      code: "UNTRUSTED_REQUEST",
      message: "Cross-site requests are not allowed.",
    });
    return false;
  }
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (typeof origin === "string" && typeof host === "string") {
    try {
      if (new URL(origin).host !== host) {
        sendJson(response, 403, {
          ok: false,
          code: "UNTRUSTED_REQUEST",
          message: "The request origin does not match its host.",
        });
        return false;
      }
    } catch {
      sendJson(response, 403, {
        ok: false,
        code: "UNTRUSTED_REQUEST",
        message: "The request origin is not valid.",
      });
      return false;
    }
  }
  return true;
}

async function readJson(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<Record<string, unknown> | undefined> {
  try {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buffer.length;
      if (total > BODY_LIMIT) {
        sendJson(response, 413, {
          ok: false,
          code: "BODY_TOO_LARGE",
          message: "The request body is too large.",
        });
        return undefined;
      }
      chunks.push(buffer);
    }
    const text = Buffer.concat(chunks).toString("utf8").trim();
    if (text === "") {
      return {};
    }
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("The body must be a JSON object.");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    sendJson(response, 400, {
      ok: false,
      code: "INVALID_JSON",
      message: errorMessage(error),
    });
    return undefined;
  }
}

function sendValue(response: ServerResponse, value: SettingsInfo): void {
  sendJson(response, 200, { ok: true, value });
}

function sendError(response: ServerResponse, error: unknown): void {
  const code = error instanceof PaperLoopError ? error.code : "SETTINGS_FAILED";
  sendJson(response, 400, { ok: false, code, message: errorMessage(error) });
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  response.statusCode = status;
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.setHeader("cache-control", "no-store");
  response.end(text);
}

/** The declared routes are kept here for a contract test. */
export function settingsRoutes(): WebRoute[] {
  return ["describe", "save", "clear", "reset", "limits", "limits-reset", "rollback", "state"].map(
    (name) => ({
      kind: "exact" as const,
      path: `${SETTINGS_ROUTE_PREFIX}/${name}`,
      handler: () => {},
    }),
  );
}
