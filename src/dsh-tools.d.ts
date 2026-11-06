// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

declare module "@deepseek-ai/dsh-tools" {
  /**
   * Return the same tool definition with DeepSeek Harness typing applied.
   * The host uses the identity function at runtime.
   */
  export function defineTool<T>(definition: T): T;
}
