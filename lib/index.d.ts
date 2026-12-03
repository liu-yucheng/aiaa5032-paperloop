import z from "@deepseek-ai/schemastery";
import type { PluginContext } from "./dsh.js";
/** The Cordis plugin name. */
export declare const name = "dsh-aiaa5032-paperloop";
/**
 * Plugin configuration.
 *
 * An empty `appDataRoot` selects `~/.dsh-aiaa5032-paperloop`. Each stage
 * time-limit field is a float in seconds. A value of 0 selects the default
 * from `configs_ro/v<N>/rsi.json`. `validationRollbackStreak` is a whole
 * number of consecutive worse validation passes. A value of 0 selects the
 * default from `configs_ro/v<N>/paperloop.json`. `latencyMilliseconds` and
 * `tokensPerSecond` describe the machine of this session: the plugin scales
 * each soft time limit by the ratio of these values to the anchor of 15
 * milliseconds and 200 tokens per second. A value of 0 selects the anchor.
 * Set `evaluatorOneShotEnabled` to true to accept scoped prompt refinements in a one-shot pass.
 * This opt-in policy preserves the native loss schedule and the read-only constitution.
 * The settings page and the host settings service own every volatile field.
 */
export declare const Config: z<Schemastery.ObjectS<NoInfer<{
    appDataRoot: z<string, string, "volatile-defined">;
    stageRuntimeSetupSeconds: z<number, number, "volatile-defined">;
    stageReproductionCodeSeconds: z<number, number, "volatile-defined">;
    stageReproductionReportSeconds: z<number, number, "volatile-defined">;
    stageExplorationCodeSeconds: z<number, number, "volatile-defined">;
    stageInnovationCodeSeconds: z<number, number, "volatile-defined">;
    stageInnovationReportSeconds: z<number, number, "volatile-defined">;
    stageSelfEvaluationSeconds: z<number, number, "volatile-defined">;
    stageSelfEvolutionSeconds: z<number, number, "volatile-defined">;
    validationRollbackStreak: z<number, number, "volatile-defined">;
    latencyMilliseconds: z<number, number, "volatile-defined">;
    tokensPerSecond: z<number, number, "volatile-defined">;
    evaluatorOneShotEnabled: z<boolean, boolean, "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    appDataRoot: z<string, string, "volatile-defined">;
    stageRuntimeSetupSeconds: z<number, number, "volatile-defined">;
    stageReproductionCodeSeconds: z<number, number, "volatile-defined">;
    stageReproductionReportSeconds: z<number, number, "volatile-defined">;
    stageExplorationCodeSeconds: z<number, number, "volatile-defined">;
    stageInnovationCodeSeconds: z<number, number, "volatile-defined">;
    stageInnovationReportSeconds: z<number, number, "volatile-defined">;
    stageSelfEvaluationSeconds: z<number, number, "volatile-defined">;
    stageSelfEvolutionSeconds: z<number, number, "volatile-defined">;
    validationRollbackStreak: z<number, number, "volatile-defined">;
    latencyMilliseconds: z<number, number, "volatile-defined">;
    tokensPerSecond: z<number, number, "volatile-defined">;
    evaluatorOneShotEnabled: z<boolean, boolean, "defined">;
}>>, "plain">;
/** Host services that the plugin reads. Cordis requires them in `inject`. */
export declare const inject: string[];
/** Register the PaperLoop tools, commands, and the optional prompt. */
export declare function apply(ctx: PluginContext, config?: unknown): void;
