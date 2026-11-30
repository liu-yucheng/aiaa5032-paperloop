// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * The page registry and the page shell of the PaperLoop documentation site.
 *
 * The registry states one entry for each hand-written page.
 * The shell states the top toolbar of one page.
 * A top-level page shows the home icon and every top-level page.
 * A deeper page shows the upper-level icon and its same-level neighbors.
 *
 * Each page holds two language sections.
 * The reader toggles the language on the top toolbar.
 */

/** One page of the documentation site. */
const registry = [
  {
    id: "index",
    file: "index.html",
    level: 0,
    en: "Overview",
    zh: "概览",
  },
  {
    id: "changelog",
    file: "changelog.html",
    level: 0,
    en: "Changelogs",
    zh: "更新日志",
  },
  {
    id: "learning",
    file: "learning.html",
    level: 0,
    en: "Learning Framework",
    zh: "学习框架",
  },
  {
    id: "contract",
    file: "contract.html",
    level: 0,
    en: "Subagent Contract",
    zh: "子智能体契约",
  },
  {
    id: "regulations",
    file: "regulations.html",
    level: 0,
    en: "Regulations",
    zh: "规范",
  },
  {
    id: "api",
    file: "api.html",
    level: 0,
    en: "API Documentations",
    zh: "API 文档",
  },
  {
    id: "loss",
    file: "learning/loss.html",
    level: 1,
    parent: "learning",
    en: "Loss Record",
    zh: "损失记录",
  },
  {
    id: "timing",
    file: "learning/timing.html",
    level: 1,
    parent: "learning",
    en: "Time Limits",
    zh: "时间限制",
  },
  {
    id: "runtime",
    file: "learning/runtime.html",
    level: 1,
    parent: "learning",
    en: "Shared Runtime",
    zh: "共享运行时",
  },
  {
    id: "workspace",
    file: "contract/workspace.html",
    level: 1,
    parent: "contract",
    en: "Workspace",
    zh: "工作区",
  },
  {
    id: "stages",
    file: "contract/stages.html",
    level: 1,
    parent: "contract",
    en: "Stages",
    zh: "阶段",
  },
  {
    id: "results",
    file: "contract/results.html",
    level: 1,
    parent: "contract",
    en: "Results",
    zh: "结果契约",
  },
  {
    id: "data",
    file: "contract/data.html",
    level: 1,
    parent: "contract",
    en: "App Data",
    zh: "应用数据",
  },
  {
    id: "natural-language",
    file: "regulations/natural-language.html",
    level: 1,
    parent: "regulations",
    en: "Natural Language",
    zh: "自然语言",
  },
  {
    id: "code",
    file: "regulations/code.html",
    level: 1,
    parent: "regulations",
    en: "Code Styles",
    zh: "代码风格",
  },
  {
    id: "fonts",
    file: "regulations/fonts.html",
    level: 1,
    parent: "regulations",
    en: "Fonts",
    zh: "字体",
  },
  {
    id: "constitution",
    file: "contract/constitution.html",
    level: 1,
    parent: "contract",
    en: "Constitution",
    zh: "宪法",
  },
];

/** The emoji of each page in the toolbar and the page list. */
const pageEmoji = {
  index: "🏠",
  changelog: "🗓️",
  learning: "📉",
  contract: "📜",
  regulations: "⚖️",
  api: "🧩",
  loss: "📐",
  timing: "⏱️",
  runtime: "🐍",
  workspace: "🗂️",
  stages: "🪜",
  results: "📤",
  data: "💾",
  "natural-language": "🈯",
  code: "⌨️",
  fonts: "🔤",
  constitution: "🧭",
};

/**
 * Return every page entry.
 *
 * The function returns a copy, so a caller cannot change the registry.
 */
export function allPages() {
  return registry.map((entry) => ({ ...entry, emoji: pageEmoji[entry.id] ?? "•" }));
}

/**
 * Return one page entry by identifier.
 *
 * @param {string} id Page identifier.
 * @returns {object | undefined} The page entry.
 */
export function pageById(id) {
  return allPages().find((entry) => entry.id === id);
}

/**
 * Return each top-level page in toolbar order.
 */
export function topLevelPages() {
  return allPages().filter((entry) => entry.level === 0);
}

/**
 * Return each child page of one top-level page in toolbar order.
 *
 * @param {string} parentId Parent page identifier.
 */
export function childPages(parentId) {
  return allPages().filter((entry) => entry.parent === parentId);
}

/**
 * Convert one text to a URL fragment identifier.
 *
 * @param {string} text Heading or label text.
 * @returns {string} A lowercase identifier that holds only letters, digits, and hyphens.
 */
export function slugify(text) {
  const plain = text
    .replaceAll(/<[^>]*>/gu, " ")
    .replaceAll(/[^\p{Letter}\p{Number}]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "")
    .toLowerCase();
  return plain === "" ? "section" : plain;
}

/** The home icon. */
const homeIcon = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3 2 11h3v9h5v-6h4v6h5v-9h3z"/></svg>`;

/** The upper-level icon. */
const upperIcon = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5 4 13h4v6h8v-6h4z"/></svg>`;

/** The search icon. */
const searchIcon = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10 2a8 8 0 1 0 4.9 14.3l5.4 5.4 1.4-1.4-5.4-5.4A8 8 0 0 0 10 2zm0 2a6 6 0 1 1 0 12 6 6 0 0 1 0-12z"/></svg>`;

/**
 * Render one localized label.
 *
 * @param {string} en English text.
 * @param {string} zh Chinese text.
 * @returns {string} Two spans, one for each language.
 */
function label(en, zh) {
  return `<span lang="en">${en}</span><span lang="zh">${zh}</span>`;
}

/**
 * Render the top toolbar of one page.
 *
 * A top-level page shows the home icon and every top-level page.
 * A deeper page shows the upper-level icon and each same-level neighbor.
 *
 * @param {object} page Page entry from the registry.
 * @returns {string} Toolbar markup.
 */
function toolbar(page) {
  const links = [];
  if (page.level === 0) {
    links.push(
      `<a class="toolbar__icon" href="index.html" title="Home page · 主页" aria-label="Home page">` +
        `${homeIcon}<span class="toolbar__icon-text">${label("Home", "主页")}</span></a>`,
    );
    for (const entry of topLevelPages()) {
      const current = entry.id === page.id ? ' aria-current="page"' : "";
      links.push(
        `<a href="${entry.file}"${current}>${entry.emoji} ${label(entry.en, entry.zh)}</a>`,
      );
    }
  } else {
    const parent = pageById(page.parent);
    const prefix = "../";
    links.push(
      `<a class="toolbar__icon" href="${prefix}${parent.file}" ` +
        `title="Upper level · 上一级：${parent.zh}" aria-label="Upper level">` +
        `${upperIcon}<span class="toolbar__icon-text">${label("Up", "上一级")}</span></a>`,
    );
    for (const entry of childPages(page.parent)) {
      const current = entry.id === page.id ? ' aria-current="page"' : "";
      links.push(
        `<a href="${prefix}${entry.file}"${current}>${entry.emoji} ${label(entry.en, entry.zh)}</a>`,
      );
    }
  }
  links.push(
    `<button class="toolbar__icon" type="button" data-search-open ` +
      `title="Search · 搜索 (Ctrl+K)" aria-label="Search">${searchIcon}</button>`,
  );
  links.push(
    `<button class="lang-toggle" type="button" data-lang-toggle title="Language · 语言">` +
      `<span lang="en">中文</span><span lang="zh">English</span></button>`,
  );
  return `<nav class="toolbar" aria-label="Page navigation">${links.join("")}</nav>`;
}

/**
 * Add one identifier to each heading of one language section.
 *
 * The Chinese section holds the prefix `zh-`, so the two languages never share an identifier.
 *
 * @param {string} body Page body that holds the two language sections.
 * @returns {string} The body with heading identifiers.
 */
export function assignHeadingIds(body) {
  const parts = body.split(/(<section lang="(?:en|zh)">)/u);
  let output = parts.shift() ?? "";
  for (let index = 0; index < parts.length; index += 2) {
    const opener = parts[index];
    const content = parts[index + 1] ?? "";
    const chinese = opener.includes('lang="zh"');
    const used = new Map();
    const next = content.replaceAll(
      /<h([23])[^>]*>([\s\S]*?)<\/h\1>/gu,
      (match, level, text) => {
        const base = `${chinese ? "zh-" : ""}${slugify(text)}`;
        const count = (used.get(base) ?? 0) + 1;
        used.set(base, count);
        const id = count === 1 ? base : `${base}-${count}`;
        return `<h${level} id="${id}">${text}</h${level}>`;
      },
    );
    output += opener + next;
  }
  return output;
}

/**
 * Resolve the relative links of one page body against the documentation root.
 *
 * A page fragment writes every link from the documentation root.
 * A deeper page moves up to that root, so each link receives the same prefix.
 *
 * @param {string} html Page body markup.
 * @param {string} root Path prefix from this page to the documentation root.
 * @returns {string} The body with resolved links.
 */
function resolveLinks(html, root) {
  if (root === "") {
    return html;
  }
  return html.replaceAll(
    /(href|src)="(?!https?:|mailto:|#|\/)([^"]+)"/gu,
    (match, attribute, target) => `${attribute}="${root}${target}"`,
  );
}

/**
 * Assemble one complete page document.
 *
 * @param {object} page Page entry from the registry.
 * @param {string} body Page body with the two language sections.
 * @param {string} prefix Path prefix from this page to the documentation root.
 * @returns {string} Complete HTML document.
 */
export function assemble(page, body, prefix = "") {
  const depth = page.file.split("/").length - 1;
  const root = prefix === "" ? "../".repeat(depth) : prefix;
  const content = resolveLinks(body, root);
  const parent = page.parent === undefined ? undefined : pageById(page.parent);
  const eyebrow =
    parent === undefined
      ? label(`PaperLoop`, "PaperLoop")
      : `<a href="${root}${parent.file}">${parent.emoji} ${label(parent.en, parent.zh)}</a>`;
  return `<!doctype html>
<html lang="en" data-lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${page.en} | PaperLoop</title>
    <link rel="icon" href="${root}favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="${root}docs.css" />
    <script>
      (() => {
        try {
          const saved = localStorage.getItem("paperloop-lang");
          if (saved === "zh") document.documentElement.dataset.lang = "zh";
        } catch (error) {
          void error;
        }
      })();
    </script>
  </head>
  <body>
    <header class="site-header">
      <div class="site-header__inner">
        <a class="site-title" href="${root}index.html"
          ><img src="${root}logo-lockup.svg" alt="PaperLoop documentation"
        /></a>
        ${toolbar(page)}
      </div>
    </header>
    <main class="page">
      <p class="eyebrow">${eyebrow}</p>
      <h1>${page.emoji} ${label(page.en, page.zh)}</h1>
${content}
    </main>
    <footer class="site-footer">
      <p>
        ${label("PaperLoop documentation · the reader toggles the language on the top toolbar.", "PaperLoop 文档 · 读者可在顶部工具栏切换语言。")}
      </p>
    </footer>
    <div class="search" data-search hidden>
      <div class="search__panel" role="dialog" aria-modal="true" aria-label="Search">
        <input
          class="search__input"
          type="search"
          data-search-input
          placeholder="Search · 搜索"
          autocomplete="off"
        />
        <ul class="search__results" data-search-results></ul>
        <p class="search__hint">
          ${label("Type to filter · Enter opens the first result · Esc closes", "输入以筛选 · Enter 打开第一项 · Esc 关闭")}
        </p>
      </div>
    </div>
    <script src="${root}search.js" defer></script>
    <script src="${root}lang.js" defer></script>
  </body>
</html>
`;
}

/**
 * Collect one search entry for each second-level heading of one page.
 *
 * @param {object} page Page entry from the registry.
 * @param {string} body Page body with the two language sections.
 * @returns {Array<object>} Search entries.
 */
export function searchEntries(page, body) {
  const entries = [];
  for (const lang of ["en", "zh"]) {
    const start = body.indexOf(`<section lang="${lang}">`);
    if (start === -1) {
      continue;
    }
    const end = body.indexOf("</section>", start);
    const section = body.slice(start, end);
    const text = plainText(section);
    const blocks = section.split(/(?=<h2 )/u);
    for (const block of blocks) {
      const heading = block.match(/<h2 [^>]*>([\s\S]*?)<\/h2>/u);
      const title = heading === null ? "" : plainText(heading[1]);
      entries.push({
        url: page.file,
        id: heading === null ? "" : (heading[0].match(/id="([^"]+)"/u)?.[1] ?? ""),
        lang,
        page: lang === "en" ? page.en : page.zh,
        heading: title,
        text: title === "" ? text.slice(0, 400) : plainText(block).slice(0, 400),
      });
    }
  }
  return entries;
}

/**
 * Remove the markup from one HTML fragment.
 *
 * @param {string} html HTML fragment.
 * @returns {string} Plain text with single spaces.
 */
function plainText(html) {
  return html
    .replaceAll(/<[^>]*>/gu, " ")
    .replaceAll(/\s+/gu, " ")
    .trim();
}
