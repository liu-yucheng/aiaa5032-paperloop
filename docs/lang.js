// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Switch the language of one documentation page.
 *
 * The page holds one English section and one Chinese section.
 * The script sets the `data-lang` attribute of the root element, and the stylesheet hides the other section.
 * The choice survives a page change through `localStorage`.
 */

const root = document.documentElement;

/**
 * Apply one language to the page.
 *
 * @param {string} lang Language identifier, `en` or `zh`.
 */
function applyLanguage(lang) {
  root.dataset.lang = lang === "zh" ? "zh" : "en";
  root.lang = root.dataset.lang;
  try {
    localStorage.setItem("paperloop-lang", root.dataset.lang);
  } catch (error) {
    void error;
  }
}

for (const button of document.querySelectorAll("[data-lang-toggle]")) {
  button.addEventListener("click", () => {
    applyLanguage(root.dataset.lang === "zh" ? "en" : "zh");
  });
}
