/** Tool definitions for setup, run, status, audit, and configuration. */
import type { PluginContext } from "./dsh.js";
import { PaperLoopService } from "./service.js";
/** Register all five PaperLoop tools and return their disposers. */
export declare function registerTools(ctx: PluginContext, service?: PaperLoopService): Array<() => void>;
