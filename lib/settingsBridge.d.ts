import type { PluginContext, WebRoute } from "./dsh.js";
import type { PaperLoopService } from "./service.js";
/** Register the automatic-page suppression and the HTTP bridge. */
export declare function registerSettingsBridge(ctx: PluginContext, service: PaperLoopService): void;
/** The declared routes are kept here for a contract test. */
export declare function settingsRoutes(): WebRoute[];
