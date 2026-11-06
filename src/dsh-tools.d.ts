declare module "@deepseek-ai/dsh-tools" {
  /**
   * Return the same tool definition with DeepSeek Harness typing applied.
   * The host uses the identity function at runtime.
   */
  export function defineTool<T>(definition: T): T;
}
