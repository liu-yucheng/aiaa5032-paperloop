// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Render the hand-written documentation pages into the documentation tree.
 *
 * The script reads one fragment for each page of the site registry.
 * It adds the top toolbar, the heading identifiers, and the search index.
 * It renders the two reference style guides from Markdown.
 * It adds the upper-level icon to each TypeDoc page.
 * Run it after TypeDoc.
 */

import { copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { marked } from "marked";

import {
  allPages,
  assemble,
  assignHeadingIds,
  searchEntries,
} from "../docs-src/site.mjs";

/** The repository root. */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The generated documentation tree. */
const docsDirectory = path.join(root, "docs");

/** The source directory of the documentation site. */
const sourceDirectory = path.join(root, "docs-src");

/** The directory that holds the page fragments. */
const fragmentDirectory = path.join(sourceDirectory, "pages");

/** The directory of the reference style guides. */
const referenceDirectory = path.join(root, ".refs");

/** The TypeDoc output directory. */
const apiDirectory = path.join(docsDirectory, "api");

/** The stylesheet override of the TypeDoc theme. */
const apiStylesheet = path.join(sourceDirectory, "api-fonts.css");

/** The assets that the site copies without a change. */
const assets = [
  "docs.css",
  "search.js",
  "lang.js",
  "logo.svg",
  "logo-lockup.svg",
  "favicon.svg",
  "self-improvement-loop.svg",
  "subagent-stage-map.svg",
];

/**
 * Render one reference style guide from Markdown.
 *
 * The English text comes from `.refs/`.
 * The Chinese text comes from `docs-src/zh/`.
 *
 * @param {string} englishName Markdown file name under `.refs/`.
 * @param {string} chineseName Markdown file name under `docs-src/zh/`.
 * @returns {Promise<string>} The two language sections.
 */
async function renderStyleGuide(englishName, chineseName) {
  const englishMarkdown = await readFile(path.join(referenceDirectory, englishName), "utf8");
  const chineseMarkdown = await readFile(path.join(sourceDirectory, "zh", chineseName), "utf8");
  const options = { gfm: true, async: false };
  return (
    `<section lang="en">\n${marked.parse(englishMarkdown, options)}</section>\n` +
    `<section lang="zh">\n${marked.parse(chineseMarkdown, options)}</section>`
  );
}

/**
 * Read the body of one page.
 *
 * @param {object} page Page entry from the site registry.
 * @returns {Promise<string>} The two language sections of the page.
 */
async function pageBody(page) {
  if (page.id === "natural-language") {
    return renderStyleGuide("natural-language-styles.md", "natural-language-styles.md");
  }
  if (page.id === "code") {
    return renderStyleGuide("code-styles.md", "code-styles.md");
  }
  return readFile(path.join(fragmentDirectory, `${page.id}.html`), "utf8");
}

/**
 * Write one page and return its search entries.
 *
 * @param {object} page Page entry from the site registry.
 * @returns {Promise<Array<object>>} Search entries of the page.
 */
async function writePage(page) {
  const raw = await pageBody(page);
  const body = assignHeadingIds(raw.trimEnd());
  const target = path.join(docsDirectory, page.file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, assemble(page, body), "utf8");
  return searchEntries(page, body);
}

/**
 * Collect every HTML file under one directory.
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
 * The first element of the TypeDoc toolbar.
 *
 * The upper-level icon goes inside that element, so it stands in the toolbar and never covers
 * the project title link.
 */
const TOOLBAR_MARKER = '<div class="tsd-toolbar-contents container">';

/**
 * Insert the upper-level icon into each TypeDoc page.
 *
 * A TypeDoc page is not part of the page design of this site.
 * It holds only this one link, which returns to the API hub page.
 */
async function addApiUpperLevelIcon() {
  for (const file of await htmlFiles(apiDirectory)) {
    const relative = path.relative(apiDirectory, file);
    const depth = relative.split(path.sep).length - 1;
    const prefix = "../".repeat(depth + 1);
    let html = await readFile(file, "utf8");
    if (html.includes('class="api-upper-level"')) {
      continue;
    }
    const anchor =
      `<a class="api-upper-level" href="${prefix}api.html" ` +
      `title="Upper level · 上一级" aria-label="Upper level">` +
      `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">` +
      `<path d="M12 5 4 13h4v6h8v-6h4z"/></svg></a>`;
    if (html.includes(TOOLBAR_MARKER)) {
      html = html.replace(TOOLBAR_MARKER, `${TOOLBAR_MARKER}${anchor}`);
    } else {
      html = html.replace(/(<body[^>]*>)/u, `$1${anchor}`);
    }
    await writeFile(file, html, "utf8");
  }
}

/**
 * Remove every entry of the documentation root except the TypeDoc tree.
 *
 * The site writes its own pages, its assets, and its search index at the root.
 * A leftover page from an earlier layout would answer a link that the current site does not
 * publish, and a leftover asset would hide a missing file.
 */
async function removeStaleEntries() {
  for (const entry of await readdir(docsDirectory, { withFileTypes: true })) {
    if (entry.name === "api") {
      continue;
    }
    await rm(path.join(docsDirectory, entry.name), { recursive: true, force: true });
  }
}

/**
 * Check that every relative link and asset of the site resolves to a file.
 *
 * A broken link is a documentation defect, so the render fails instead of shipping it.
 */
async function checkLinks() {
  const broken = [];
  for (const file of await htmlFiles(docsDirectory)) {
    const html = await readFile(file, "utf8");
    for (const match of html.matchAll(/(?:href|src)="([^"]+)"/gu)) {
      const target = match[1];
      if (/^(?:https?:|mailto:|#|\/\/)/u.test(target) || target === "") {
        continue;
      }
      const clean = decodeURIComponent(target.split("#")[0]);
      if (clean === "") {
        continue;
      }
      const resolved = path.resolve(path.dirname(file), clean);
      try {
        await readFile(resolved);
      } catch {
        broken.push(`${path.relative(docsDirectory, file)} → ${target}`);
      }
    }
  }
  if (broken.length > 0) {
    throw new Error(`The site holds ${broken.length} broken links:\n${broken.join("\n")}`);
  }
}

await mkdir(docsDirectory, { recursive: true });
await removeStaleEntries();
for (const asset of assets) {
  await copyFile(path.join(sourceDirectory, asset), path.join(docsDirectory, asset));
}
if (await readFile(apiStylesheet, "utf8").then((text) => !text.includes("api-upper-level"))) {
  throw new Error("docs-src/api-fonts.css does not style the upper-level icon.");
}

const index = [];
for (const page of allPages()) {
  index.push(...(await writePage(page)));
}
await writeFile(
  path.join(docsDirectory, "search-index.json"),
  `${JSON.stringify(index, null, 2)}\n`,
  "utf8",
);
await addApiUpperLevelIcon();
await checkLinks();

console.log(`Rendered ${index.length} search entries into ${docsDirectory}`);
