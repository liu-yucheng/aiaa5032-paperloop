// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Render the hand-written documentation pages into the TypeDoc output.
 *
 * The script copies the contract page and the stylesheet, then converts the
 * three reference style guides from Markdown to HTML. Run it after TypeDoc.
 */

import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { marked } from "marked";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const docsDirectory = path.join(root, "docs");
const sourceDirectory = path.join(root, "docs-src");
const referenceDirectory = path.join(root, ".refs");

/** One Markdown style guide and its output page. */
const stylePages = [
  {
    source: "natural-language-styles.md",
    output: "natural_language_styles.html",
    title: "Natural language style",
  },
  {
    source: "python-code-styles.md",
    output: "python_code_styles.html",
    title: "Python code style",
  },
  {
    source: "typescript-code-styles.md",
    output: "typescript_code_styles.html",
    title: "TypeScript code style",
  },
];

const navigation = `        <nav class="site-nav" aria-label="Documentation pages">
          <a href="index.html">API reference</a>
          <a href="contract.html">Subagent contract</a>
          <a href="changelog.html">Changelog</a>
          <a href="natural_language_styles.html">Natural language</a>
          <a href="python_code_styles.html">Python</a>
          <a href="typescript_code_styles.html">TypeScript</a>
          <a href="fonts.html">Fonts</a>
        </nav>`;

/**
 * Wrap rendered Markdown in the shared page shell.
 *
 * @param {string} title Page title.
 * @param {string} source Source Markdown file name.
 * @param {string} body Rendered HTML body.
 * @returns {string} Complete HTML document.
 */
function page(title, source, body) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title} | PaperLoop</title>
    <link rel="icon" href="favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="docs.css" />
  </head>
  <body>
    <header class="site-header">
      <div class="site-header__inner">
        <a class="site-title" href="index.html"
          ><img src="logo-lockup.svg" alt="PaperLoop documentation"
        /></a>
${navigation}
      </div>
    </header>
    <main class="page">
      <p class="eyebrow">Style reference</p>
      <h1>${title}</h1>
      <p class="lede">
        This page renders the reference file that all PaperLoop subagents follow.
        The Markdown source is in <code>.refs/${source}</code>.
      </p>
      <article class="markdown-body">
${body}
      </article>
    </main>
  </body>
</html>
`;
}

/**
 * Copy one asset from the source directory into the docs directory.
 *
 * @param {string} name File name.
 * @returns {Promise<void>} Resolves after the copy.
 */
async function copyAsset(name) {
  await copyFile(path.join(sourceDirectory, name), path.join(docsDirectory, name));
}

/**
 * Render one Markdown style guide.
 *
 * @param {{source: string, output: string, title: string}} entry Page entry.
 * @returns {Promise<void>} Resolves after the write.
 */
async function renderStyle(entry) {
  const markdown = await readFile(path.join(referenceDirectory, entry.source), "utf8");
  const body = marked.parse(markdown, { gfm: true, async: false });
  await writeFile(
    path.join(docsDirectory, entry.output),
    page(entry.title, entry.source, body),
    "utf8",
  );
}

/**
 * Collect every HTML file under a directory.
 *
 * @param {string} directory Directory to scan.
 * @returns {Promise<string[]>} Absolute file paths.
 */
async function htmlFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await htmlFiles(target)));
    } else if (entry.isFile() && entry.name.endsWith(".html")) {
      files.push(target);
    }
  }
  return files;
}

/**
 * Rewrite a navigation link so that it works from a nested API page.
 *
 * TypeDoc writes the configured navigation links verbatim. A nested page needs
 * one parent segment for each directory below the documentation root.
 */
async function rewriteNavigationLinks() {
  const targets = stylePages.map((entry) => entry.output).concat(
    "contract.html",
    "changelog.html",
    "fonts.html",
  );
  for (const file of await htmlFiles(docsDirectory)) {
    const relative = path.relative(docsDirectory, file);
    const depth = relative.split(path.sep).length - 1;
    const prefix = "../".repeat(depth);
    let html = await readFile(file, "utf8");
    if (!html.includes('rel="icon"')) {
      html = html.replace(
        "</head>",
        `    <link rel="icon" href="${prefix}favicon.svg" type="image/svg+xml" />
  </head>`,
      );
      await writeFile(file, html, "utf8");
    }
    if (depth === 0) {
      continue;
    }
    for (const target of targets) {
      html = html.split(`href="${target}"`).join(`href="${prefix}${target}"`);
    }
    await writeFile(file, html, "utf8");
  }
}

await mkdir(docsDirectory, { recursive: true });
await copyAsset("contract.html");
await copyAsset("changelog.html");
await copyAsset("fonts.html");
await copyAsset("docs.css");
await copyAsset("logo.svg");
await copyAsset("logo-lockup.svg");
await copyAsset("favicon.svg");
await copyAsset("self-improvement-loop.svg");
await copyAsset("subagent-stage-map.svg");
for (const entry of stylePages) {
  await renderStyle(entry);
}
await rewriteNavigationLinks();

console.log(`Rendered documentation into ${docsDirectory}`);
