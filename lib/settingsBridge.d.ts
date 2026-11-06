/**
 * HTTP bridge and settings activation for the PaperLoop settings page.
 *
 * The client page cannot write host settings directly. It sends one POST
 * request to this bridge. The bridge validates the request, writes the
 * `appDataRoot` field or the seven stage time limit fields, and copies,
 * resets, or clears the app-data tree.
 */
import type { PluginContext, WebRoute } from "./dsh.js";
import type { PaperLoopService } from "./service.js";
/** Register the automatic-page suppression and the HTTP bridge. */
export declare function registerSettingsBridge(ctx: PluginContext, service: PaperLoopService): void;
/** The declared routes are kept here for a contract test. */
export declare function settingsRoutes(): WebRoute[];
