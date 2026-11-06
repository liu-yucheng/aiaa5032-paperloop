// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Smoke test for the built plugin.
 *
 * It loads the bundle entry, registers the tools against a small stand-in for
 * the host tool and working-directory services, then runs setup, status, a dry
 * run, and an audit in a temporary app-data directory.
 */

import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

import { apply, inject, name } from "../lib/index.js";

const base = await fs.mkdtemp(path.join(os.tmpdir(), "paperloop-smoke-"));
const paper = path.join(base, "paper.pdf");
await fs.writeFile(paper, `%PDF-1.4\n${"0 ".repeat(120)}\n%%EOF\n`, "utf8");

const tools = new Map();
const ctx = {
  tools: {
    register(definition) {
      tools.set(definition.name, definition);
      return () => tools.delete(definition.name);
    },
    get() {
      return undefined;
    },
    schemas() {
      return [];
    },
  },
  inject() {},
  get() {
    return undefined;
  },
  effect(callback) {
    const dispose = callback();
    return typeof dispose === "function" ? dispose : () => {};
  },
  workingDirectory: {
    async ensure() {
      return base;
    },
  },
  logger: { info() {}, warn() {}, error() {} },
};

assert.equal(name, "dsh-aiaa5032-paperloop");
assert.ok(inject.includes("tools"));
apply(ctx, { appDataRoot: path.join(base, "app-data") });
assert.equal(tools.size, 5);
for (const definition of tools.values()) {
  assert.equal(definition.parameters.type, "object");
  const rendered = definition.output.render({}, {});
  assert.equal(rendered[0].type, "text");
}

const call = (tool, args) =>
  tool.execute(args, { agent: { id: "smoke" }, signal: new AbortController().signal, callId: "smoke" });

const setup = await call(tools.get("paperloop_setup"), {
  paper,
  repo: "https://example.com/repo.git",
});
assert.equal(setup.ok, true);
assert.equal(setup.config_version, 0);

const status = await call(tools.get("paperloop_status"), { app_data: setup.app_data });
assert.equal(status.initialized, true);

const dryRun = await call(tools.get("paperloop_run"), {
  app_data: setup.app_data,
  dry_run: true,
});
assert.equal(dryRun.stages.length, 7);

const audit = await call(tools.get("paperloop_audit"), { app_data: setup.app_data });
assert.ok(typeof audit.metrics.taskCompletionRate === "number");

console.log(
  `PaperLoop smoke test passed: ${tools.size} tools, app data ${setup.app_data}, ` +
    `audit ${audit.ok ? "pass" : "review"}.`,
);
