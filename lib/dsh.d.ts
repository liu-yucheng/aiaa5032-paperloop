/**
 * Minimal structural types for the DeepSeek Harness host services that this
 * plugin uses. The host supplies the real implementations at load time.
 *
 * The definitions stay intentionally small. A local copy lets the plugin build
 * without a full DeepSeek Harness source checkout. The shapes follow the
 * published service contracts of DSH 0.2.x.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
export type JsonValue = null | boolean | number | string | JsonValue[] | {
    [key: string]: JsonValue;
};
export interface TextBlock {
    readonly type: "text";
    readonly text: string;
}
export interface ImageBlock {
    readonly type: "image";
    readonly attachment: unknown;
    readonly offloaded?: true;
}
export interface ReasoningBlock {
    readonly type: "reasoning";
    readonly text: string;
}
export interface FileBlock {
    readonly type: "file";
    readonly attachment: unknown;
}
export interface ToolCallBlock {
    readonly type: "tool-call";
    readonly id: string;
    readonly name: string;
    readonly arguments: string;
}
export interface ToolAdditionBlock {
    readonly type: "tool-addition";
    readonly toolName: string;
}
export interface ToolRemovalBlock {
    readonly type: "tool-removal";
    readonly toolName: string;
}
export type ContentBlock = TextBlock | ImageBlock | ReasoningBlock | FileBlock | ToolCallBlock | ToolAdditionBlock | ToolRemovalBlock;
/** Token accounting for one model call. The counts are disjoint. */
export interface TokenUsage {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly cacheReadTokens?: number;
    readonly cacheWriteTokens?: number;
    readonly reasoningTokens?: number;
    /** The sum that the plugin uses for cost accounting. */
    readonly totalTokens?: number;
    /** The number of model calls that produced these counts. */
    readonly calls?: number;
}
/** The part of a session event that the plugin reads. */
export interface AgentSessionEvent {
    readonly type: string;
    readonly data?: unknown;
}
/** The part of a child session that the plugin reads. */
export interface AgentSession {
    readonly events: readonly AgentSessionEvent[];
    /**
     * Append one event to the session log, when the host exposes the log.
     *
     * The third argument carries the surface intent. A surface event is model-visible, so this
     * member exists only for the short command notice that the client cannot render itself.
     */
    append?(type: string, data: Record<string, unknown>, options?: {
        readonly surfaceOp?: "append";
    }): unknown;
    /**
     * Read the committed events of the session log, when the host exposes the log.
     *
     * The plugin reads them to find the protected system head of the surface. A surface
     * event before that head makes the stored log unreadable.
     */
    snapshotEvents?(): readonly AgentSessionEvent[];
}
export interface Agent {
    readonly id: string;
    /** The live session of this agent, when the host exposes it. */
    readonly session?: AgentSession;
}
/** The part of one session title snapshot that the plugin reads. */
export interface SessionTitleSnapshot {
    readonly title: string;
}
/**
 * The part of the `sessionTitle` host service that the plugin reads.
 *
 * The host derives a title from a human prompt only. A session that holds command results only
 * never receives a human prompt, so the plugin names such a session itself.
 */
export interface SessionTitleService {
    get(session: AgentSession): SessionTitleSnapshot | undefined;
    rename(session: AgentSession, title: string): SessionTitleSnapshot;
}
export interface FileLocation {
    readonly path: string;
    readonly line?: number;
}
export interface GenericCallView {
    readonly card: "generic";
    readonly title: string;
    readonly kind?: "read" | "edit" | "delete" | "move" | "search" | "execute" | "fetch" | "other";
    readonly rawInput?: unknown;
    readonly content?: readonly ContentBlock[];
    readonly locations?: readonly FileLocation[];
}
export interface TerminalCallView {
    readonly card: "terminal";
    readonly title: string;
    readonly description?: string;
    readonly cwd?: string;
}
export interface DiffCallView {
    readonly card: "diff";
    readonly title: string;
    readonly diffs: readonly unknown[];
    readonly locations?: readonly FileLocation[];
}
export type ToolCallView = GenericCallView | TerminalCallView | DiffCallView;
export interface GenericResultView {
    readonly card: "generic";
    readonly title?: string;
    readonly content?: readonly ContentBlock[];
}
export type ToolResultView = GenericResultView;
export interface ToolResult {
    readonly content: readonly ContentBlock[];
    readonly isError: boolean;
    readonly meta?: JsonValue;
}
export interface ToolOutputDefinition {
    readonly schema: Record<string, unknown>;
    render(args: unknown, value: JsonValue): ContentBlock[];
    presentationMeta?(args: unknown, value: JsonValue): JsonValue;
}
export interface ToolRunContext {
    readonly signal: AbortSignal;
    readonly agent?: Agent;
    readonly callId: string;
}
export interface ToolDefinition {
    readonly name: string;
    readonly description: string;
    readonly parameters: Record<string, unknown>;
    readonly output: ToolOutputDefinition;
    execute(args: unknown, exec: ToolRunContext): Promise<unknown>;
    readonly timeoutMs?: number;
    isConcurrencySafe?(args: unknown): boolean;
    presentCall?(args: unknown): ToolCallView | undefined;
    presentResult?(args: unknown, result: ToolResult): ToolResultView | undefined;
}
export interface ToolsService {
    register(definition: ToolDefinition): () => void;
    get(name: string, scope?: object): ToolDefinition | undefined;
    schemas(scope?: object): readonly {
        readonly name: string;
    }[];
}
export interface Logger {
    info(message: string, ...rest: unknown[]): void;
    warn(message: string, ...rest: unknown[]): void;
    error(message: string, ...rest: unknown[]): void;
    debug?(message: string, ...rest: unknown[]): void;
}
export interface AgentOptions {
    provider?: string;
    model?: string;
    reasoningEffort?: string;
    maxTokens?: number;
}
export interface SubagentStartRequest {
    readonly cwd?: string;
    readonly agentPreset?: string;
    readonly label?: string;
    readonly prompt: readonly ContentBlock[];
    readonly parent: Agent;
    readonly signal: AbortSignal;
    readonly agentOptions?: AgentOptions;
    readonly outputSchema?: Record<string, unknown>;
    readonly maxDepth?: number;
}
export interface SubagentCapabilities {
    readonly agentOptions: boolean;
    readonly agentPreset: boolean;
    readonly outputSchema: boolean;
    readonly depthLimit: boolean;
}
export interface SubagentProvider {
    readonly name: string;
    readonly capabilities: SubagentCapabilities;
    readonly inheritsParentContext: boolean;
    readonly agentRouteDefaults?: Readonly<{
        provider: string;
        model: string;
    }>;
}
export interface SubagentResult {
    readonly output: readonly ContentBlock[];
    readonly structured?: unknown;
    readonly diagnostic?: string;
    readonly stopReason: "completed" | "aborted" | "error" | "max-tokens" | "refusal";
}
export interface SubagentActivationSpec extends Omit<SubagentStartRequest, "label" | "signal"> {
    readonly provider: string;
    readonly label: string;
    readonly signal: AbortSignal;
    readonly delivery: "parent" | "caller";
    /** A child session identifier to create or to continue. */
    readonly childId?: string;
    /** A display name of the child agent. */
    readonly name?: string;
}
export interface SubagentActivation {
    readonly childId: string;
    readonly messageId?: string;
    readonly result: Promise<SubagentResult>;
    dispose(): Promise<void>;
}
export interface SubagentsService {
    list(): string[];
    getProvider(name: string): SubagentProvider | undefined;
    startActivation(spec: SubagentActivationSpec): Promise<SubagentActivation>;
}
export interface AgentsService {
    get(id: string): Agent | undefined;
}
export interface SystemPromptSection {
    readonly name: string;
    readonly order: number;
    readonly text: string;
}
export interface SystemPromptService {
    section(section: SystemPromptSection): () => void;
}
export interface WorkingDirectoryService {
    ensure(agent: Agent, signal?: AbortSignal): Promise<string>;
}
/**
 * Identity of one admitted attachment.
 *
 * The host owns the bytes. The reference carries no path, so a command that needs a host file
 * asks the attachment store for {@link AttachmentsService.fileHostPath}.
 */
export interface AttachmentReference {
    readonly attachmentId: string;
    readonly name: string;
    readonly bytes: number;
}
/** The attachment store of the host. The plugin uses it to resolve composer attachments. */
export interface AttachmentsService {
    fileHostPath(reference: AttachmentReference): string | undefined;
}
export interface CommandInvocation {
    readonly agent: Agent;
    readonly rawInput: string;
    /** Admitted image and file blocks of the composer submission. */
    readonly attachments?: readonly ContentBlock[];
    readonly signal: AbortSignal;
}
export type CommandResult = {
    readonly kind: "success";
    readonly text?: string;
} | {
    readonly kind: "error";
    readonly text: string;
};
export interface CommandDefinition {
    readonly name: string;
    readonly description: string;
    readonly input?: {
        readonly hint: string;
        readonly attachments?: boolean;
    };
    readonly handler: (invocation: CommandInvocation) => CommandResult | Promise<CommandResult>;
}
export interface CommandsService {
    register(definition: CommandDefinition): () => void;
}
export interface SettingsDescriptor {
    readonly ns: string;
    readonly autoGenerate: boolean;
    readonly schema: unknown;
    readonly value: unknown;
    readonly revision: string;
    readonly applies: "live";
}
export interface SettingsOperation {
    readonly op: "set" | "unset";
    readonly path: readonly string[];
    readonly value?: unknown;
}
export interface SettingsService {
    configure(options: {
        readonly auto?: boolean;
    }, owner?: unknown): () => void;
    describe(options?: {
        readonly redactSecrets?: boolean;
    }): SettingsDescriptor[];
    mutate(namespace: string, operations: readonly SettingsOperation[], expectedRevision?: string): {
        readonly revision: string;
    };
}
export interface WebRoute {
    readonly kind: "exact" | "prefix";
    readonly path: string;
    readonly handler: (request: IncomingMessage, response: ServerResponse) => void | Promise<void>;
}
export interface WebServerService {
    getOrigin(): string;
    register(route: WebRoute): () => void;
}
export interface PluginContext {
    readonly tools: ToolsService;
    inject(dependencies: readonly string[], callback: (ctx: PluginContext) => void): void;
    effect(callback: () => void | (() => void), label?: string): () => void;
    get<T = unknown>(name: string): T | undefined;
    readonly logger?: Logger;
    readonly systemPrompt?: SystemPromptService;
    readonly subagents?: SubagentsService;
    readonly agents?: AgentsService;
    readonly workingDirectory?: WorkingDirectoryService;
    readonly commands?: CommandsService;
    readonly settings?: SettingsService;
    readonly webServer?: WebServerService;
    readonly fiber?: unknown;
}
