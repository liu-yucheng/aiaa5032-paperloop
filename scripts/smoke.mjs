// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Smoke test for the built plugin.
 *
 * It loads the bundle entry, registers the tools against a small stand-in for
 * the host tool and working-directory services, then runs the forward ask, the
 * status, and the backward ask in a temporary workspace.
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
assert.equal(tools.size, 11);
for (const definition of tools.values()) {
  assert.equal(definition.parameters.type, "object");
  const rendered = definition.output.render({}, {});
  assert.equal(rendered[0].type, "text");
}

const call = (tool, args) =>
  tool.execute(args, { agent: { id: "smoke" }, signal: new AbortController().signal, callId: "smoke" });

const forward = await call(tools.get("paperloop_forward"), { papers: [] });
assert.equal(forward.asked, true);
assert.match(forward.message, /PDF/);

const status = await call(tools.get("paperloop_status"), {});
assert.deepEqual(status.pending, []);

await assert.rejects(
  () => call(tools.get("paperloop_resume"), {}),
  /No PaperLoop session/u,
);

const backward = await call(tools.get("paperloop_backward"), { session_ids: [] });
assert.equal(backward.asked, false);
assert.deepEqual(backward.pending, []);
assert.match(backward.message, /No pending/);

for (const splitTool of ["paperloop_validate", "paperloop_test"]) {
  const pass = await call(tools.get(splitTool), { papers: [] });
  assert.equal(pass.asked, true);
  assert.match(pass.message, /PDF/);
}

const forwardOne = await call(tools.get("paperloop_forward"), { papers: [paper] });
assert.equal(forwardOne.sessions.length, 1);
assert.equal(forwardOne.sessions[0].paper.endsWith("paper.pdf"), true);

const validation = await call(tools.get("paperloop_validate"), { papers: [paper] });
assert.equal(validation.sessions.length, 1);
assert.equal(validation.report.decision, "baseline");

const test = await call(tools.get("paperloop_test"), { papers: [paper] });
assert.equal(test.sessions.length, 1);
assert.equal(test.report.verdict, "baseline");

const feedback = await call(tools.get("paperloop_feedback"), { items: [] });
assert.equal(feedback.asked, true);
assert.match(feedback.message, /--feedback/);

console.log(
  `PaperLoop smoke test passed: ${tools.size} tools, workspace ${base}, ` +
    `session ${forwardOne.sessions[0].session_id} ${forwardOne.sessions[0].status}.`,
);
