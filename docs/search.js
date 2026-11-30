// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Provide the global search of the documentation site.
 *
 * The script reads `search-index.json`.
 * It filters the index by the current language and by the typed text.
 * It opens with the search icon on the top toolbar or with `Ctrl+K`.
 */

const root = document.documentElement;
const overlay = document.querySelector("[data-search]");
const input = document.querySelector("[data-search-input]");
const results = document.querySelector("[data-search-results]");

/** The documentation root, taken from the address of this script. */
const scriptUrl = new URL(import.meta.url);
const baseUrl = new URL(".", scriptUrl);

/** The loaded search entries. */
let entries = [];

/** The position of the entry that the reader selected with the arrow keys. */
let activeIndex = 0;

/** The entries that the last filter returned. */
let matches = [];

/**
 * Load the search index once.
 */
async function loadIndex() {
  if (entries.length > 0) {
    return;
  }
  const response = await fetch(new URL("search-index.json", baseUrl));
  entries = await response.json();
}

/**
 * Return the language of the current page.
 *
 * @returns {string} `en` or `zh`.
 */
function currentLanguage() {
  return root.dataset.lang === "zh" ? "zh" : "en";
}

/**
 * Return the address of one search entry.
 *
 * @param {object} entry Search entry.
 * @returns {string} Absolute address.
 */
function entryAddress(entry) {
  const url = new URL(entry.url, baseUrl);
  if (entry.id !== "") {
    url.hash = entry.id;
  }
  return url.href;
}

/**
 * Render the current matches.
 */
function renderMatches() {
  results.replaceChildren();
  if (matches.length === 0) {
    const empty = document.createElement("li");
    empty.textContent = currentLanguage() === "zh" ? "无匹配结果。" : "No match.";
    empty.style.color = "#52606d";
    empty.style.padding = "0.45rem 0.55rem";
    results.append(empty);
    return;
  }
  matches.forEach((entry, index) => {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = entryAddress(entry);
    link.dataset.active = index === activeIndex ? "true" : "false";
    const title = document.createElement("b");
    title.textContent = entry.heading === "" ? entry.page : `${entry.page} › ${entry.heading}`;
    const detail = document.createElement("span");
    detail.textContent = entry.text;
    link.append(title, detail);
    item.append(link);
    results.append(item);
  });
}

/**
 * Filter the index by the typed text and by the current language.
 */
function updateMatches() {
  const query = input.value.trim().toLowerCase();
  const language = currentLanguage();
  const pool = entries.filter((entry) => entry.lang === language);
  matches = query === ""
    ? pool.slice(0, 25)
    : pool
        .map((entry) => {
          const heading = entry.heading.toLowerCase();
          const text = entry.text.toLowerCase();
          const page = entry.page.toLowerCase();
          let score = 0;
          if (heading.includes(query)) {
            score += 6;
          }
          if (page.includes(query)) {
            score += 4;
          }
          if (text.includes(query)) {
            score += 2;
          }
          return { entry, score };
        })
        .filter((row) => row.score > 0)
        .sort((left, right) => right.score - left.score)
        .slice(0, 25)
        .map((row) => row.entry);
  activeIndex = 0;
  renderMatches();
}

/**
 * Open the search overlay.
 */
async function openSearch() {
  await loadIndex();
  overlay.hidden = false;
  input.value = "";
  updateMatches();
  input.focus();
}

/**
 * Close the search overlay.
 */
function closeSearch() {
  overlay.hidden = true;
}

/**
 * Open the selected entry.
 */
function openActive() {
  if (matches.length === 0) {
    return;
  }
  window.location.href = entryAddress(matches[activeIndex]);
}

for (const button of document.querySelectorAll("[data-search-open]")) {
  button.addEventListener("click", () => {
    void openSearch();
  });
}

input.addEventListener("input", updateMatches);

input.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown") {
    event.preventDefault();
    activeIndex = Math.min(activeIndex + 1, matches.length - 1);
    renderMatches();
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    activeIndex = Math.max(activeIndex - 1, 0);
    renderMatches();
  } else if (event.key === "Enter") {
    event.preventDefault();
    openActive();
  } else if (event.key === "Escape") {
    closeSearch();
  }
});

overlay.addEventListener("click", (event) => {
  if (event.target === overlay) {
    closeSearch();
  }
});

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    if (overlay.hidden) {
      void openSearch();
    } else {
      closeSearch();
    }
  } else if (event.key === "Escape" && !overlay.hidden) {
    closeSearch();
  }
});

document.querySelectorAll("[data-lang-toggle]").forEach((button) => {
  button.addEventListener("click", () => {
    if (!overlay.hidden) {
      updateMatches();
    }
  });
});
