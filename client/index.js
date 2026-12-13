// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Browser half of dsh-aiaa5032-paperloop.
 *
 * The module owns four features:
 * - a settings page for the effective app-data directory, the stage time limit overrides, and
 *   the validation rollback threshold;
 * - a `/` input source for the PaperLoop slash commands;
 * - a result panel below the composer that keeps the outcome of each run; and
 * - a card for each stored PaperLoop command row, keyed by the command name.
 *
 * The input source claims a PaperLoop command line and sends it to the host command runtime
 * directly. The claim does not read the session command catalogue, so a command works in a
 * chat session even when the catalogue is absent. The card reads the handler text that the
 * session log keeps, so a command row still shows its state after a reload.
 */

window.__ModuleLoader__.load({
  id: "dsh-aiaa5032-paperloop",
  factory(require) {
    const React = require("react");
    const h = React.createElement;

    const ROUTE = "/api/dsh-aiaa5032-paperloop-settings";
    const STYLE_ID = "dsh-aiaa5032-paperloop-settings-css";

    const CSS = `
      .dshpl-settings {
        display: flex;
        flex-direction: column;
        gap: 18px;
        color: var(--dsw-alias-label-primary);
        font-size: 13px;
        line-height: 1.55;
      }
      .dshpl-settings h3 {
        margin: 0 0 4px;
        font-size: 15px;
        font-weight: 600;
      }
      .dshpl-settings p {
        margin: 0;
        color: var(--dsw-alias-label-secondary);
      }
      .dshpl-field {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .dshpl-field label {
        font-weight: 600;
      }
      .dshpl-field input {
        box-sizing: border-box;
        width: 100%;
        padding: 8px 10px;
        color: var(--dsw-alias-label-primary);
        background: var(--dsw-alias-bg-layer-2);
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 8px;
        font: inherit;
      }
      .dshpl-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .dshpl-button {
        padding: 6px 12px;
        color: var(--dsw-alias-label-primary);
        background: var(--dsw-alias-bg-layer-2);
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 8px;
        font: inherit;
        cursor: pointer;
      }
      .dshpl-button:hover {
        border-color: var(--dsw-alias-brand-primary);
      }
      .dshpl-button:disabled {
        cursor: not-allowed;
        opacity: 0.55;
      }
      .dshpl-button.primary {
        color: #fff;
        background: var(--dsw-alias-brand-primary);
        border-color: var(--dsw-alias-brand-primary);
      }
      .dshpl-button.danger {
        color: var(--dsw-alias-state-error-primary);
        border-color: var(--dsw-alias-state-error-primary);
      }
      .dshpl-panel {
        padding: 12px 14px;
        background: var(--dsw-alias-bg-layer-1);
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 10px;
      }
      .dshpl-panel.danger {
        border-color: var(--dsw-alias-state-error-primary);
      }
      .dshpl-path {
        overflow-wrap: anywhere;
        font-family: "Cascadia Mono", ui-monospace, monospace;
        font-size: 12px;
      }
      .dshpl-note {
        color: var(--dsw-alias-label-secondary);
        font-size: 12px;
      }
      .dshpl-error {
        color: var(--dsw-alias-state-error-primary);
      }
      .dshpl-ok {
        color: var(--dsw-alias-state-success-primary);
      }
      .dshpl-dock {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-top: 8px;
        padding: 10px 12px;
        background: var(--dsw-alias-bg-layer-1);
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 10px;
        color: var(--dsw-alias-label-primary);
        font-size: 12px;
      }
      .dshpl-dock-head {
        display: flex;
        gap: 8px;
        align-items: center;
        justify-content: space-between;
        color: var(--dsw-alias-label-secondary);
        font-size: 11px;
        letter-spacing: 0.02em;
        text-transform: uppercase;
      }
      .dshpl-dock-row summary {
        cursor: pointer;
        overflow-wrap: anywhere;
        font-family: "Cascadia Mono", ui-monospace, monospace;
      }
      .dshpl-dock-row[open] summary {
        margin-bottom: 4px;
      }
      .dshpl-dock-body {
        max-height: 220px;
        margin: 0;
        overflow: auto;
        padding: 8px 10px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        background: var(--dsw-alias-bg-layer-2);
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 8px;
        font-family: "Cascadia Mono", ui-monospace, monospace;
        font-size: 11px;
        line-height: 1.5;
      }
      .dshpl-card {
        display: flex;
        flex-direction: column;
        gap: 6px;
        width: 100%;
        padding: 8px 10px;
        background: var(--dsw-alias-bg-layer-1);
        border: 1px solid var(--dsw-alias-border-l1);
        border-left-width: 3px;
        border-radius: 10px;
        color: var(--dsw-alias-label-primary);
        font-size: 12px;
      }
      .dshpl-card-ok {
        border-left-color: var(--dsw-alias-state-success-primary);
      }
      .dshpl-card-error {
        border-left-color: var(--dsw-alias-state-error-primary);
      }
      .dshpl-card-running {
        border-left-color: var(--dsw-alias-border-l2);
      }
      .dshpl-card-head {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .dshpl-card-title {
        font-weight: 600;
        letter-spacing: 0.02em;
      }
      .dshpl-card-command,
      .dshpl-session-id {
        font-family: "Cascadia Mono", ui-monospace, monospace;
        font-size: 11px;
        color: var(--dsw-alias-label-secondary);
      }
      .dshpl-pill {
        padding: 0 6px;
        border: 1px solid currentColor;
        border-radius: 999px;
        font-size: 10px;
        line-height: 16px;
      }
      .dshpl-pill-ok {
        color: var(--dsw-alias-state-success-primary);
      }
      .dshpl-pill-error {
        color: var(--dsw-alias-state-error-primary);
      }
      .dshpl-pill-running,
      .dshpl-pill-neutral {
        color: var(--dsw-alias-label-secondary);
      }
      .dshpl-metric {
        color: var(--dsw-alias-label-secondary);
        font-family: "Cascadia Mono", ui-monospace, monospace;
        font-size: 11px;
      }
      .dshpl-card-headline {
        margin: 0;
        line-height: 1.5;
      }
      .dshpl-session {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .dshpl-card .dshpl-path {
        padding: 0;
        border: 0;
        background: none;
        color: var(--dsw-alias-label-secondary);
        cursor: pointer;
        text-align: left;
        text-decoration: underline dotted;
      }
      .dshpl-card .dshpl-path:hover {
        color: var(--dsw-alias-label-primary);
      }
      .dshpl-appdata {
        display: flex;
        gap: 6px;
        align-items: center;
      }
      .dshpl-card-raw summary {
        cursor: pointer;
        color: var(--dsw-alias-label-secondary);
        font-size: 11px;
      }
      .dshpl-spark {
        display: block;
        color: var(--dsw-alias-label-primary);
      }
      .dshpl-splits {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .dshpl-split-row {
        display: flex;
        gap: 8px;
        align-items: center;
      }
      .dshpl-split-row .dshpl-metric:first-child {
        width: 70px;
      }
      .dshpl-heat {
        width: 100%;
        border-collapse: collapse;
        font-size: 11px;
      }
      .dshpl-heat th,
      .dshpl-heat td {
        padding: 2px 6px;
        border: 1px solid var(--dsw-alias-border-l1);
        text-align: left;
      }
      .dshpl-heat th {
        color: var(--dsw-alias-label-secondary);
        font-weight: 500;
      }
      .dshpl-heat-cell {
        font-family: "Cascadia Mono", ui-monospace, monospace;
      }
      .dshpl-heat-ok {
        background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 18%, transparent);
      }
      .dshpl-heat-bad {
        background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 18%, transparent);
      }
      .dshpl-heat-empty {
        color: var(--dsw-alias-label-secondary);
      }
      .dshpl-strip {
        display: flex;
        gap: 3px;
        align-items: center;
      }
      .dshpl-strip-seg {
        position: relative;
        width: 18px;
        height: 5px;
        border-radius: 2px;
        background: var(--dsw-alias-border-l2);
        overflow: hidden;
      }
      .dshpl-strip-fill {
        position: absolute;
        top: 0;
        left: 0;
        height: 100%;
        background: var(--dsw-alias-label-primary);
      }
      .dshpl-strip-ok {
        background: var(--dsw-alias-state-success-primary);
      }
      .dshpl-strip-running {
        background: var(--dsw-alias-label-primary);
      }
      .dshpl-strip-failed,
      .dshpl-strip-blocked {
        background: var(--dsw-alias-state-error-primary);
      }
      .dshpl-progress {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
        padding: 4px 8px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 8px;
        background: var(--dsw-alias-bg-layer-1);
        font-size: 11px;
      }
      .dshpl-progress-title {
        font-weight: 600;
      }
      .dshpl-chip {
        display: inline-flex;
        gap: 4px;
        align-items: center;
        padding: 0 8px;
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-label-secondary);
        cursor: pointer;
        font-size: 11px;
        line-height: 18px;
      }
      .dshpl-chip:hover,
      .dshpl-chip-open {
        color: var(--dsw-alias-label-primary);
        border-color: var(--dsw-alias-label-secondary);
      }
      .dshpl-chip-error {
        color: var(--dsw-alias-state-error-primary);
      }
      .dshpl-chip-sep {
        opacity: 0.5;
      }
      .dshpl-chip-dot {
        padding: 0 5px;
        border-radius: 999px;
        background: var(--dsw-alias-state-success-primary);
        color: var(--dsw-alias-bg-layer-1);
        font-size: 10px;
        line-height: 14px;
      }
      /* The PaperLoop tab fills the conversation column exactly like the top toolbar: the
         same horizontal padding, the full column width, and its own vertical scroll.

         The host gives the view column a definite height only when the view root declares
         the attribute data-conversation-composer-overlay. This frame declares it, so the host
         makes the
         view area a flex item that fills the column, and the page below owns the wheel. When
         the host ignores the attribute, the frame keeps an automatic height, the page grows
         with its content, and the host scroll body keeps the wheel. Both paths scroll. */
      .dshpl-view {
        box-sizing: border-box;
        display: flex;
        flex: 1 1 auto;
        flex-direction: column;
        width: 100%;
        max-width: 100%;
        height: 100%;
        min-height: 0;
        overflow: hidden;
        padding-bottom: calc(var(--dsh-composer-height, 152px) + 8px);
      }
      .dshpl-dash.dshpl-dash-page {
        box-sizing: border-box;
        display: flex;
        flex: 1 1 auto;
        flex-direction: column;
        align-self: stretch;
        width: 100%;
        max-width: 100%;
        height: 100%;
        min-height: 0;
        max-height: none;
        margin: 0;
        padding: 12px 28px 16px 20px;
        gap: 8px;
        overflow-x: hidden;
        overflow-y: auto;
        overscroll-behavior: contain;
        scrollbar-gutter: stable;
        border: 0;
        border-radius: 0;
        background: transparent;
        box-shadow: none;
      }
      .dshpl-dash.dshpl-dash-page > * {
        min-width: 0;
      }
      .dshpl-dash.dshpl-dash-page .dshpl-heat {
        table-layout: fixed;
      }
      .dshpl-dash.dshpl-dash-page .dshpl-metric,
      .dshpl-dash.dshpl-dash-page .dshpl-path,
      .dshpl-dash.dshpl-dash-page .dshpl-session-id,
      .dshpl-dash.dshpl-dash-page .dshpl-dash-session,
      .dshpl-dash.dshpl-dash-page .dshpl-heat td,
      .dshpl-dash.dshpl-dash-page .dshpl-heat th {
        overflow-wrap: anywhere;
      }

    .dshpl-dash {
        display: flex;
        flex-direction: column;
        gap: 8px;
        max-height: 60vh;
        padding: 10px 12px;
        overflow: auto;
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 10px;
        background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-label-primary);
        box-shadow: 0 8px 24px rgb(0 0 0 / 18%);
        font-size: 12px;
      }
      .dshpl-dash-head {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .dshpl-dash-grid {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 12px;
      }
      .dshpl-dash-title {
        margin: 6px 0 0;
        color: var(--dsw-alias-label-secondary);
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
      }
      .dshpl-dash-sessions {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .dshpl-dash-session {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 6px 8px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 8px;
      }
      .dshpl-deliv {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 10px;
      }
      .dshpl-deliv-item {
        display: inline-flex;
        gap: 4px;
        align-items: center;
      }
      .dshpl-dash .dshpl-path {
        padding: 0;
        border: 0;
        background: none;
        color: var(--dsw-alias-label-secondary);
        cursor: pointer;
        font-family: "Cascadia Mono", ui-monospace, monospace;
        font-size: 11px;
        text-align: left;
        text-decoration: underline dotted;
      }
      .dshpl-dash .dshpl-path:hover {
        color: var(--dsw-alias-label-primary);
      }
      .dshpl-empty {
        margin: 0;
        color: var(--dsw-alias-label-secondary);
        font-size: 11px;
      }
      .dshpl-now {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 6px 8px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 8px;
        background: var(--dsw-alias-bg-layer-1);
      }
      .dshpl-now-head {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
        font-size: 11px;
      }
      .dshpl-now-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .dshpl-bar {
        position: relative;
        flex: 1;
        height: 6px;
        border-radius: 3px;
        background: var(--dsw-alias-border-l2);
        overflow: hidden;
      }
      .dshpl-bar-fill {
        position: absolute;
        top: 0;
        left: 0;
        height: 100%;
        border-radius: 3px;
        background: var(--dsw-alias-label-primary);
        transition: width 500ms linear;
      }
      .dshpl-bar-ok {
        background: var(--dsw-alias-state-success-primary);
      }
      .dshpl-bar-warn {
        background: var(--dsw-alias-state-error-primary);
      }
      .dshpl-bar-row {
        display: flex;
        gap: 8px;
        align-items: center;
        font-size: 11px;
      }
      .dshpl-bar-label {
        width: 88px;
        color: var(--dsw-alias-label-secondary);
      }
      .dshpl-bar-value {
        min-width: 104px;
        font-family: "Cascadia Mono", ui-monospace, monospace;
        font-size: 11px;
        text-align: right;
      }
      .dshpl-changes {
        margin: 0;
        padding-left: 14px;
        color: var(--dsw-alias-label-secondary);
        font-size: 11px;
      }
      .dshpl-effect-ok {
        color: var(--dsw-alias-state-success-primary);
      }
      .dshpl-effect-miss {
        color: var(--dsw-alias-state-error-primary);
      }
    `;

    function installStyles() {
      if (typeof document === "undefined") {
        return;
      }
      if (document.querySelector(`style[data-plugin-css="${STYLE_ID}"]`) !== null) {
        return;
      }
      const style = document.createElement("style");
      style.dataset.plugin = "dsh-aiaa5032-paperloop";
      style.dataset.pluginCss = STYLE_ID;
      style.textContent = CSS;
      document.head.appendChild(style);
    }

    async function call(path, body) {
      const response = await fetch(`${ROUTE}/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body ?? {}),
        credentials: "same-origin",
      });
      const payload = await response.json();
      if (!response.ok || payload.ok !== true) {
        throw new Error(payload.message || `Request failed with status ${response.status}.`);
      }
      return payload.value;
    }

    function Row(props) {
      return h("div", { className: "dshpl-row" }, props.children);
    }

    function limitDraftsFrom(value) {
      const drafts = {};
      for (const item of value.timeLimits || []) {
        drafts[item.stage] = item.overrideSeconds > 0 ? String(item.overrideSeconds) : "";
      }
      return drafts;
    }

    /** Return the draft text of the rollback streak field. */
    function streakDraftFrom(value) {
      const streak = value.rollback ? value.rollback.overrideStreak : 0;
      return streak > 0 ? String(streak) : "";
    }

    function SettingsPage(props) {
      const page = props.view === "page" || props.page === true;
      const [state, setState] = React.useState({
        status: "loading",
        value: undefined,
        draft: "",
        limitDrafts: {},
        streakDraft: "",
        message: "",
        error: "",
        busy: false,
        confirm: "",
      });

      const load = React.useCallback(async () => {
        try {
          const value = await call("describe");
          setState((current) => ({
            ...current,
            status: "ready",
            value,
            draft: value.configuredRoot || "",
            limitDrafts: limitDraftsFrom(value),
            streakDraft: streakDraftFrom(value),
            error: "",
          }));
        } catch (error) {
          setState((current) => ({
            ...current,
            status: "error",
            error: String(error.message || error),
          }));
        }
      }, []);

      React.useEffect(() => {
        void load();
      }, [load]);

      if (!page) {
        return "PaperLoop app data and the packaged default_app_data seed.";
      }

      const run = async (action, payload) => {
        setState((current) => ({ ...current, busy: true, message: "", error: "" }));
        try {
          const value = await call(action, payload);
          setState((current) => ({
            ...current,
            busy: false,
            value,
            draft: value.configuredRoot || "",
            limitDrafts: limitDraftsFrom(value),
            streakDraft: streakDraftFrom(value),
            message:
              action === "save"
                ? "The app data location is saved."
                : action === "limits"
                  ? "The stage time limits are saved."
                  : action === "limits-reset"
                    ? "The stage time limits use the read-only configuration."
                    : action === "rollback"
                      ? payload && payload.streak > 0
                        ? "The validation rollback threshold is saved."
                        : "The validation rollback threshold uses the read-only configuration."
                      : action === "clear"
                        ? "The app data is cleared. The next access copies the seed."
                        : "The app data is reset from default_app_data.",
            error: "",
            confirm: "",
          }));
        } catch (error) {
          setState((current) => ({
            ...current,
            busy: false,
            error: String(error.message || error),
            confirm: "",
          }));
        }
      };

      if (state.status === "loading") {
        return h("div", { className: "dshpl-settings" }, "Loading PaperLoop settings...");
      }
      if (state.status === "error") {
        return h(
          "div",
          { className: "dshpl-settings" },
          h("p", { className: "dshpl-error" }, state.error),
          h(
            "button",
            { className: "dshpl-button", type: "button", onClick: load },
            "Try again",
          ),
        );
      }

      const value = state.value;
      const confirmClear = state.confirm === "clear";
      const confirmReset = state.confirm === "reset";

      const saveLimits = () => {
        const stageTimeLimits = {};
        for (const item of value.timeLimits || []) {
          const raw = (state.limitDrafts[item.stage] ?? "").trim();
          if (raw === "") {
            stageTimeLimits[item.stage] = 0;
            continue;
          }
          const parsed = Number(raw);
          if (!Number.isFinite(parsed) || parsed < 0) {
            setState((current) => ({
              ...current,
              error: `Enter a number of seconds for ${item.label}, or leave the field empty.`,
            }));
            return;
          }
          stageTimeLimits[item.stage] = parsed;
        }
        void run("limits", { stageTimeLimits });
      };

      const saveStreak = () => {
        const raw = (state.streakDraft || "").trim();
        if (raw === "") {
          void run("rollback", { streak: 0 });
          return;
        }
        const parsed = Number(raw);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) {
          setState((current) => ({
            ...current,
            error:
              "Enter a whole number of passes from 1 through 10, or leave the field empty to " +
              "use the read-only configuration.",
          }));
          return;
        }
        void run("rollback", { streak: parsed });
      };

      const rollback = value.rollback || {};

      return h(
        "div",
        { className: "dshpl-settings" },
        h(
          "div",
          {},
          h("h3", {}, "PaperLoop app data"),
          h(
            "p",
            {},
            "The app data holds every session, report, evaluation, and configuration " +
              "revision. The packaged default_app_data is the only authentic version 0 " +
              "seed. The plugin copies it into an absent or empty app-data directory.",
          ),
        ),
        h(
          "div",
          { className: "dshpl-panel" },
          h("div", { className: "dshpl-field" }, h("label", {}, "Effective directory")),
          h("div", { className: "dshpl-path" }, value.effectiveRoot),
          h(
            "div",
            { className: "dshpl-note" },
            value.initialized
              ? "This directory has at least one PaperLoop session."
              : "This directory holds the seed but has no session.",
          ),
          h(
            "div",
            { className: "dshpl-note" },
            `Default: ${value.defaultRoot}`,
          ),
        ),
        h(
          "div",
          { className: "dshpl-field" },
          h("label", { htmlFor: "dshpl-app-data-root" }, "Directory setting"),
          h("input", {
            id: "dshpl-app-data-root",
            type: "text",
            value: state.draft,
            placeholder: value.defaultRoot,
            disabled: state.busy,
            onChange: (event) =>
              setState((current) => ({ ...current, draft: event.target.value })),
          }),
          h(
            "div",
            { className: "dshpl-note" },
            "Leave the field empty to use the default directory. A leading ~ expands to " +
              "the user home directory.",
          ),
          h(
            Row,
            {},
            h(
              "button",
              {
                className: "dshpl-button primary",
                type: "button",
                disabled: state.busy,
                onClick: () => run("save", { appDataRoot: state.draft }),
              },
              "Save location",
            ),
            h(
              "button",
              {
                className: "dshpl-button",
                type: "button",
                disabled: state.busy,
                onClick: () => run("save", { appDataRoot: "" }),
              },
              "Use default location",
            ),
            h(
              "button",
              {
                className: "dshpl-button",
                type: "button",
                disabled: state.busy,
                onClick: load,
              },
              "Refresh",
            ),
          ),
        ),
        h(
          "div",
          { className: "dshpl-panel" },
          h("h3", {}, "Stage time limits"),
          h(
            "p",
            {},
            "Each stage has one reference time limit in seconds. Leave a field empty, or " +
              "enter 0, to use the value in configs_ro/v<N>/rsi.json. A float value is " +
              "accepted. No limit stops a stage, because a subagent may run as long as it " +
              "needs to. Interrupt a subagent that runs for too long.",
          ),
          h(
            "p",
            { className: "dshpl-note" },
            value.budget
              ? `Reference wall clock: ${value.budget.forwardSeconds} s for a forward pass. ` +
                `Stages 1 to 7: ${value.budget.stageTotalSeconds} s. Exploration rounds: ` +
                `${value.budget.explorationSeconds} s. Validation pass: ` +
                `${value.budget.validationSeconds} s. Test pass: ${value.budget.testSeconds} s.`
              : "",
          ),
          h(
            "p",
            { className: "dshpl-note" },
            "These figures describe the plan of one pass. No figure stops a subagent, so a " +
              "stage that passes its reference limit keeps its result.",
          ),
          ...(value.timeLimits || []).map((item) =>
            h(
              "div",
              { className: "dshpl-field", key: item.stage },
              h("label", { htmlFor: `dshpl-limit-${item.stage}` }, item.label),
              h("input", {
                id: `dshpl-limit-${item.stage}`,
                type: "number",
                min: "0",
                step: "any",
                value: state.limitDrafts[item.stage] ?? "",
                placeholder: String(item.defaultSeconds),
                disabled: state.busy,
                onChange: (event) =>
                  setState((current) => ({
                    ...current,
                    limitDrafts: {
                      ...current.limitDrafts,
                      [item.stage]: event.target.value,
                    },
                  })),
              }),
              h(
                "div",
                { className: "dshpl-note" },
                `Default from rsi.json: ${item.defaultSeconds} s. ` +
                  `Effective: ${item.effectiveSeconds} s.`,
              ),
            ),
          ),
          h(
            Row,
            {},
            h(
              "button",
              {
                className: "dshpl-button primary",
                type: "button",
                disabled: state.busy,
                onClick: saveLimits,
              },
              "Save time limits",
            ),
            h(
              "button",
              {
                className: "dshpl-button",
                type: "button",
                disabled: state.busy,
                onClick: () => void run("limits-reset", {}),
              },
              "Reset time limits",
            ),
          ),
        ),
        h(
          "div",
          { className: "dshpl-panel" },
          h("h3", {}, "Validation rollback"),
          h(
            "p",
            {},
            "A validation pass rolls the parameters back to the best version when the mean " +
              "validation loss grows worse for this number of consecutive passes. Leave the " +
              "field empty, or enter 0, to use the value in paperloop.json.",
          ),
          h(
            "div",
            { className: "dshpl-field" },
            h("label", { htmlFor: "dshpl-rollback-streak" }, "Consecutive worse passes"),
            h("input", {
              id: "dshpl-rollback-streak",
              type: "number",
              min: "1",
              max: "10",
              step: "1",
              value: state.streakDraft,
              placeholder: String(rollback.defaultStreak || 3),
              disabled: state.busy,
              onChange: (event) =>
                setState((current) => ({ ...current, streakDraft: event.target.value })),
            }),
            h(
              "div",
              { className: "dshpl-note" },
              `Default from paperloop.json: ${rollback.defaultStreak}. ` +
                `Effective: ${rollback.effectiveStreak}.`,
            ),
          ),
          h(
            Row,
            {},
            h(
              "button",
              {
                className: "dshpl-button primary",
                type: "button",
                disabled: state.busy,
                onClick: saveStreak,
              },
              "Save rollback threshold",
            ),
            h(
              "button",
              {
                className: "dshpl-button",
                type: "button",
                disabled: state.busy,
                onClick: () => void run("rollback", { streak: 0 }),
              },
              "Reset rollback threshold",
            ),
          ),
        ),
        h(
          "div",
          { className: "dshpl-panel danger" },
          h("h3", {}, "Clear or reset"),
          h(
            "p",
            {},
            "Clear removes the app-data directory. Reset removes it and copies the " +
              "packaged default_app_data again. Both actions delete every session and report " +
              "under the effective directory.",
          ),
          h(
            Row,
            {},
            h(
              "button",
              {
                className: "dshpl-button danger",
                type: "button",
                disabled: state.busy,
                onClick: () => {
                  if (confirmClear) {
                    void run("clear", { confirm: true });
                  } else {
                    setState((current) => ({ ...current, confirm: "clear" }));
                  }
                },
              },
              confirmClear ? "Click again to clear" : "Clear app data",
            ),
            h(
              "button",
              {
                className: "dshpl-button danger",
                type: "button",
                disabled: state.busy,
                onClick: () => {
                  if (confirmReset) {
                    void run("reset", { confirm: true });
                  } else {
                    setState((current) => ({ ...current, confirm: "reset" }));
                  }
                },
              },
              confirmReset ? "Click again to reset" : "Reset from default_app_data",
            ),
            state.confirm !== ""
              ? h(
                  "button",
                  {
                    className: "dshpl-button",
                    type: "button",
                    disabled: state.busy,
                    onClick: () => setState((current) => ({ ...current, confirm: "" })),
                  },
                  "Cancel",
                )
              : null,
          ),
        ),
        state.message !== ""
          ? h("div", { className: "dshpl-ok" }, state.message)
          : null,
        state.error !== "" ? h("div", { className: "dshpl-error" }, state.error) : null,
        h("div", { className: "dshpl-note" }, `Seed: ${value.seedDirectory} (${value.seedFiles} files)`),
      );
    }

    /**
     * The PaperLoop slash commands that the `/` source offers.
     *
     * `name` is the host command name. `hint` is the input hint of the claim token. The value
     * of `attachments` is true when the command accepts composer attachments.
     */
    const SLASH_COMMANDS = [
      {
        name: "paperloop",
        description: "Run one PaperLoop action. The first argument selects the action.",
        hint: "forward|validate|test <pdf ...> | feedback ... | backward [session ...]",
        attachments: true,
      },
      {
        name: "paperloop_forward",
        description: "Training split: stages 1 to 7, one loss, one gradient.",
        hint: "<paper.pdf ...>",
        attachments: true,
      },
      {
        name: "paperloop_validate",
        description: "Validation split: stages 1 to 7, then keep or roll back the parameters.",
        hint: "<paper.pdf ...>",
        attachments: true,
      },
      {
        name: "paperloop_test",
        description: "Test split: stages 1 to 7, then report whether the test loss improved.",
        hint: "<paper.pdf ...>",
        attachments: true,
      },
      {
        name: "paperloop_feedback",
        description: "Append human feedback to a pending session and rewrite its plan.",
        hint: "--session=<id> --feedback=<text> [...]",
        attachments: false,
      },
      {
        name: "paperloop_backward",
        description: "Apply pending evolution plans and write the next parameters version.",
        hint: "[<session_id> ...]",
        attachments: false,
      },
      {
        name: "paperloop_help",
        description: "Print the help manual and the live state of this machine.",
        hint: "[<question> ...]",
        attachments: false,
      },
      {
        name: "paperloop_clear_appdata",
        description: "Delete the app data and restore the packaged seed. Needs --yes.",
        hint: "[--yes]",
        attachments: false,
      },
      {
        name: "paperloop_import_appdata",
        description: "Check one app-data ZIP file or directory, and then apply it to the app data.",
        hint: "<app-data.zip|app-data-directory>",
        attachments: false,
      },
      {
        name: "paperloop_export_appdata",
        description: "Package the app data to <workspace>/<timestamp>_paperloop-app-data.zip.",
        hint: "",
        attachments: false,
      },
    ];

    const COMMAND_BY_NAME = new Map(SLASH_COMMANDS.map((spec) => [spec.name, spec]));

    /** Longest notice text that the composer bar shows on one line. */
    const SHORT_NOTICE_LIMIT = 120;

    /**
     * Report whether the session still hides its transcript.
     *
     * A session without a turn renders the welcome panel instead of the transcript, so a command
     * card and an injected notice stay invisible. Only the composer notice is visible there.
     */
    function isBlankSession(sessions, session) {
      if (sessions === undefined || session === undefined) {
        return false;
      }
      try {
        const binding = sessions.binding(session.sessionId);
        const snapshot =
          binding === undefined || binding === null
            ? undefined
            : binding.session.getSnapshot();
        return snapshot !== undefined && snapshot.blank === true;
      } catch (error) {
        return false;
      }
    }

    /** Build one short notice line from the command line and the handler text. */
    function shortNotice(line, text) {
      const rows = typeof text === "string" ? text.split(LINE_BREAK) : [];
      const first = rows.find((row) => row.trim().length > 0) ?? "";
      const notice = `PaperLoop ${line.trim()}: ${first.trim()}`.trim();
      return notice.length > SHORT_NOTICE_LIMIT
        ? `${notice.slice(0, SHORT_NOTICE_LIMIT - 3)}...`
        : notice;
    }

    /**
     * Send one command line to the host command runtime.
     *
     * An unmatched line reports an error outcome, so the composer keeps the draft. An admitted
     * command reports the text of its handler as composer feedback, so the outcome is visible
     * at once. The host also logs the command/run and command/done events, and the transcript
     * renders them as one command row.
     */
    async function executeLine(commands, sessions, session, line, attachments) {
      const result = await commands.execute(
        session.sessionId,
        line,
        Array.isArray(attachments) ? attachments : [],
      );
      if (result.ok !== true) {
        const error = result.error === undefined ? {} : result.error;
        const message = `command.execute failed: ${error.code}: ${error.message}`;
        throw new Error(message);
      }
      if (result.value === undefined) {
        const outcome = { kind: "error", text: `unknown or malformed command: ${line}` };
        return outcome;
      }
      const outcome = commandOutcome(result.value.result, line);
      // A session without a turn hides the transcript, so the composer carries one short line.
      if (outcome.kind === "success" && isBlankSession(sessions, session)) {
        return { kind: "success", text: shortNotice(line, outcome.text) };
      }
      // A successful command already shows its result in the conversation flow and in the
      // command card, so the composer stays quiet. A failure keeps its text for correction.
      return outcome.kind === "success" ? { kind: "success" } : outcome;
    }

    /** Line break character, used to split one handler text into lines. */
    const LINE_BREAK = String.fromCharCode(10);

    /**
     * Read the outcome of one admitted command as composer feedback.
     *
     * The function returns the handler text verbatim, so the human sees the result without
     * sending a plaintext message. A handler error reports an error outcome, and the composer
     * keeps the draft for correction. A handler that returns no text reports one short
     * confirmation line.
     */
    function commandOutcome(result, line) {
      const record = result === null || typeof result !== "object" ? {} : result;
      const text = record.text;
      if (typeof text !== "string" || text.length === 0) {
        return { kind: "success", text: `/${readCommandName(line)} finished.` };
      }
      return { kind: record.kind === "error" ? "error" : "success", text };
    }

    function parseCommandText(text) {
      const parsed = { headline: "", notes: [], loss: "", elapsed: "", appData: "", sessions: [] };
      const lines = typeof text === "string" ? text.split(LINE_BREAK) : [];
      let current = null;
      for (const raw of lines) {
        const line = raw.trim();
        if (line === "") {
          continue;
        }
        const session = /^([^\s:]+): (.+?)\. Workspace: (.+)$/u.exec(line);
        if (session !== null) {
          current = { sessionId: session[1], status: session[2], workspace: session[3], error: "" };
          parsed.sessions.push(current);
          continue;
        }
        const failure = /^Error: (.*)$/u.exec(line);
        if (failure !== null && current !== null && current.error === "") {
          current.error = failure[1];
          continue;
        }
        const loss = /^Loss: ([\d.]+)$/u.exec(line);
        if (loss !== null) {
          parsed.loss = loss[1];
          continue;
        }
        const elapsed = /^Elapsed: ([\d.]+s)$/u.exec(line);
        if (elapsed !== null) {
          parsed.elapsed = elapsed[1];
          continue;
        }
        const appData = /^App data: (.+)$/u.exec(line);
        if (appData !== null) {
          parsed.appData = appData[1];
          continue;
        }
        parsed.notes.push(line);
      }
      parsed.headline = parsed.notes.length === 0 ? "" : parsed.notes[0];
      return parsed;
    }

    /**
     * Read the card state of one recorded session status.
     *
     * The host writes a free status word, so the card reads the word for a failure or a success
     * and keeps any other word neutral.
     */
    function sessionCardState(status) {
      if (/fail|error|lost|blocked/iu.test(status)) {
        return "error";
      }
      if (/ok|done|success|pass|kept|scored|applied/iu.test(status)) {
        return "ok";
      }
      return "neutral";
    }

    /**
     * Copy one path to the clipboard.
     *
     * The write is best effort, because a page without the clipboard permission rejects it. The
     * button reports the result by its own text.
     */
    async function copyPath(value) {
      try {
        if (
          navigator.clipboard !== undefined &&
          typeof navigator.clipboard.writeText === "function"
        ) {
          await navigator.clipboard.writeText(value);
          return true;
        }
      } catch (error) {
        return false;
      }
      return false;
    }

    /**
     * Render one clickable local path.
     *
     * A browser blocks a file link from an http page, so the button copies the path and the title
     * attribute shows the complete value.
     */
    function CopyPath(props) {
      const [copied, setCopied] = React.useState(false);
      return h(
        "button",
        {
          className: "dshpl-path",
          type: "button",
          title: props.value,
          onClick: () => {
            void copyPath(props.value).then((written) => setCopied(written));
          },
        },
        copied ? "copied" : props.value,
      );
    }

    /**
     * Render the PaperLoop card of one recorded command row.
     *
     * The conversation renders one row for each stored command event and dispatches the row by
     * the command name. The card therefore works after a reload: it reads the handler text that
     * the session log keeps, and it shows the state, the measured time, the loss, the workspace of
     * each paper, and the app data directory.
     */
    function PaperLoopCommandCard(props) {
      const snapshot = usePluginState();
      const node = props.node === undefined || props.node === null ? {} : props.node;
      const outcome = node.outcome === undefined || node.outcome === null ? null : node.outcome;
      const text = outcome === null ? "" : outcome.text;
      const parsed = parseCommandText(text);
      const state = outcome === null ? "running" : outcome.kind === "error" ? "error" : "ok";
      const label = state === "running" ? "running" : state === "error" ? "failed" : "done";
      const head = [
        h("span", { className: "dshpl-card-title", key: "title" }, "PaperLoop"),
        h("code", { className: "dshpl-card-command", key: "command" }, `/${node.name ?? ""}`),
        h("span", { className: `dshpl-pill dshpl-pill-${state}`, key: "state" }, label),
      ];
      if (parsed.elapsed !== "") {
        head.push(
          h("span", { className: "dshpl-metric", key: "elapsed" }, `elapsed ${parsed.elapsed}`),
        );
      }
      if (parsed.loss !== "") {
        head.push(h("span", { className: "dshpl-metric", key: "loss" }, `loss ${parsed.loss}`));
      }

      const body = [];
      const state_ = snapshot.value;
      if (state_ !== null) {
        const points = splitPoints(state_, "validation");
        if (points.length >= 2) {
          body.push(
            h("div", { className: "dshpl-split-row", key: "spark" }, [
              h("span", { className: "dshpl-metric", key: "label" }, "validation"),
              h(Sparkline, { key: "line", points, label: "validation loss history" }),
              h(
                "span",
                { className: "dshpl-metric", key: "best" },
                `best ${formatLossValue(state_.bestValidationLoss)}`,
              ),
            ]),
          );
        }
        const scorecards = (state_.scorecards || []).slice(-3);
        if (scorecards.length > 0) {
          body.push(
            h(
              "div",
              { className: "dshpl-card-heat", key: "heat" },
              h(Heatmap, { scorecards }),
            ),
          );
        }
      }
      if (parsed.headline !== "") {
        body.push(h("p", { className: "dshpl-card-headline", key: "headline" }, parsed.headline));
      }
      for (const session of parsed.sessions) {
        const parts = [
          h(
            "span",
            {
              className: `dshpl-pill dshpl-pill-${sessionCardState(session.status)}`,
              key: "state",
            },
            session.status,
          ),
          h("code", { className: "dshpl-session-id", key: "id" }, session.sessionId),
          h(CopyPath, { key: "workspace", value: session.workspace }),
        ];
        if (session.error !== "") {
          parts.push(h("span", { className: "dshpl-error", key: "error" }, session.error));
        }
        body.push(
          h("div", { className: "dshpl-session", key: `session-${session.sessionId}` }, parts),
        );
      }
      if (parsed.appData !== "") {
        body.push(
          h("div", { className: "dshpl-appdata", key: "appdata" }, [
            h("span", { className: "dshpl-metric", key: "label" }, "app data"),
            h(CopyPath, { key: "path", value: parsed.appData }),
          ]),
        );
      }
      if (typeof text === "string" && text.split(LINE_BREAK).length > 1) {
        body.push(
          h("details", { className: "dshpl-card-raw", key: "raw" }, [
            h("summary", { key: "summary" }, "Full output"),
            h("pre", { className: "dshpl-dock-body", key: "body" }, text),
          ]),
        );
      }
      return h("div", { className: `dshpl-card dshpl-card-${state}` }, [
        h("div", { className: "dshpl-card-head", key: "head" }, head),
        ...body,
      ]);
    }

/**
     * Read the command name of one composer line.
     *
     * The function returns the text between the slash and the first character that a command
     * name cannot contain. It returns the empty string for a line that starts with a slash and
     * carries no name, and for a line that carries no slash.
     */
    function readCommandName(line) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("/")) {
        return "";
      }
      const allowed = "abcdefghijklmnopqrstuvwxyz0123456789_-";
      let name = "";
      for (const character of trimmed.slice(1)) {
        if (!allowed.includes(character)) {
          break;
        }
        name += character;
      }
      return name;
    }

    /**
     * Start the first turn of a session that has no turn yet.
     *
     * DeepSeek Harness hides a blank session: the welcome panel replaces the transcript, the
     * sidebar hides the row, and the v4 log refuses a surface event before the protected system
     * head of the first turn. A prompt is the only supported way to open that first turn, so one
     * PaperLoop command runs as chat text and the model executes it with the matching tool.
     *
     * @param sessions - the sessions service, or undefined when it is absent.
     * @param session - the session context of the claim.
     * @param line - the command line the human typed.
     * @param attachments - attachments of the claim, forwarded as prompt content.
     * @returns the submit outcome, or undefined when the session is not blank.
     */
    async function submitFirstTurn(sessions, session, spec, line, attachments) {
      if (!isBlankSession(sessions, session)) {
        return undefined;
      }
      const binding = sessions.binding(session.sessionId);
      const target = binding.session;
      if (typeof target.prompt !== "function") {
        return undefined;
      }
      const parts = [{ type: "text", text: line.trim() }];
      if (Array.isArray(attachments)) {
        for (const attachment of attachments) {
          parts.push(attachment);
        }
      }
      const accepted = await target.prompt(parts, "queue");
      if (accepted.ok !== true) {
        const error = accepted.error === undefined ? {} : accepted.error;
        return {
          kind: "error",
          text: `PaperLoop could not start this session: ${error.message}`,
        };
      }
      if (typeof target.rename === "function" && !sessionHasTitle(sessions, session)) {
        try {
          await target.rename(`PaperLoop: ${spec.name}`);
        } catch (error) {
          // A missing title is cosmetic, so the prompt result stays the reported outcome.
        }
      }
      return { kind: "success" };
    }

    /** Report whether the session list already carries a durable title for this session. */
    function sessionHasTitle(sessions, session) {
      try {
        const row = sessions.list().byId[session.sessionId];
        return row !== undefined && typeof row.title === "string" && row.title.length > 0;
      } catch (error) {
        return false;
      }
    }

    /**
     * Build the claim of one PaperLoop command.
     *
     * `shown` is the token that the human typed. The claim sends the canonical command name,
     * because the host runtime parses the canonical name only.
     */
    function claimOf(commands, sessions, spec, session, shown) {
      return {
        name: spec.name,
        token: `/${shown} `,
        hint: spec.hint,
        ...(spec.attachments === true ? { attachments: true } : {}),
        submit: async (args, _actx, attachments) => {
          const line = `/${spec.name} ${args}`;
          const firstTurn = await submitFirstTurn(sessions, session, spec, line, attachments);
          if (firstTurn !== undefined) {
            return firstTurn;
          }
          return executeLine(commands, sessions, session, line, attachments);
        },
      };
    }

    /**
     * Create the `/` input source of the PaperLoop commands.
     *
     * The source answers only a PaperLoop name and returns undefined for every other line, so
     * the remaining sources keep their own claim. The source reads no command catalogue.
     */
    function createSlashSource(commands, sessions) {
      return {
        trigger: "/",
        name: "paperloop",
        order: 50,
        showGroupTitle: true,

        async candidates(_session, req) {
          const query = req.query.toLowerCase();
          return SLASH_COMMANDS.filter((spec) =>
            spec.name.toLowerCase().includes(query),
          ).map((spec) => ({
            name: spec.name,
            label: `/${spec.name}`,
            description: spec.description,
            hint: spec.hint,
          }));
        },

        onPick(pick) {
          const spec = COMMAND_BY_NAME.get(pick.candidate.name);
          if (spec === undefined || pick.action !== "pick") {
            return undefined;
          }
          return { claim: claimOf(commands, sessions, spec, pick.session, pick.candidate.name) };
        },

        async matchEnter(session, line, _signal, envelope) {
          const typedName = readCommandName(line);
          const spec = COMMAND_BY_NAME.get(typedName);
          if (spec === undefined) {
            return undefined;
          }
          if (envelope.attachments > 0 && spec.attachments !== true) {
            throw new Error(`/${spec.name} does not accept attachments.`);
          }
          return { claim: claimOf(commands, sessions, spec, session, typedName) };
        },

        async matchClaim(session, token, _signal) {
          if (typeof token !== "string" || !token.startsWith("/")) {
            return undefined;
          }
          const typedName = token.slice(1);
          const spec = COMMAND_BY_NAME.get(typedName);
          return spec === undefined
            ? undefined
            : claimOf(commands, sessions, spec, session, typedName);
        },
      };
    }

    const STATE_ROUTE = ROUTE + "/state";
    /** The preferred poll interval. The host state also names its own interval. */
    const STATE_POLL_MS = 5000;
    /** The slowest poll interval. The panels never wait longer than this, so a pass stays visible. */
    const STATE_POLL_CEILING_MS = 30000;
    /** The fastest poll interval, so a mistaken host value cannot overload the host. */
    const STATE_POLL_FLOOR_MS = 1000;
    const METRIC_ORDER = [
      "research_verified_comparison_rate",
      "prompt_maturity",
      "configs_maturity",
      "output_parity_percent",
      "report_render_rate",
      "asset_validity_rate",
      "soft_limit_overruns",
    ];
    const METRIC_LABELS = {
      research_verified_comparison_rate: "Researcher comparison",
      prompt_maturity: "prompt",
      configs_maturity: "configs",
      output_parity_percent: "parity",
      report_render_rate: "render",
      asset_validity_rate: "assets",
      soft_limit_overruns: "overrun",
    };

    const STATE = { value: null, error: "", busy: false, timer: null };
    const STATE_LISTENERS = new Set();

    /** Return the poll delay that the host state asks for, within the allowed bounds. */
    function pollDelayMs(value) {
      const seconds =
        value !== null && typeof value === "object" && typeof value.refreshSeconds === "number"
          ? value.refreshSeconds
          : STATE_POLL_MS / 1000;
      const milliseconds = seconds * 1000;
      if (!Number.isFinite(milliseconds)) {
        return STATE_POLL_MS;
      }
      return Math.min(STATE_POLL_CEILING_MS, Math.max(STATE_POLL_FLOOR_MS, milliseconds));
    }

    /** Notify every mounted panel that the shared state changed. */
    function publishState() {
      for (const listener of Array.from(STATE_LISTENERS)) {
        listener();
      }
    }

    /** Notify every mounted panel that the dashboard or the scroll position changed. */
    async function fetchState() {
      if (STATE.busy) {
        return;
      }
      STATE.busy = true;
      try {
        const response = await fetch(STATE_ROUTE, {
          method: "GET",
          headers: { accept: "application/json" },
          cache: "no-store",
        });
        const payload = await response.json();
        if (payload && payload.ok === true) {
          STATE.value = payload.value;
          STATE.error = "";
        } else {
          STATE.error =
            (payload && payload.message) || "The host did not return the PaperLoop state.";
        }
      } catch (error) {
        STATE.error = String((error && error.message) || error);
      } finally {
        STATE.busy = false;
        publishState();
      }
    }

    /** Start the poll loop. The loop pauses the fetch while the document is hidden. */
    function startStatePolling() {
      if (STATE.timer !== null) {
        return;
      }
      fetchState();
      schedulePoll();
    }

    /** Schedule one poll. Each fetch chooses the next delay from the host state. */
    function schedulePoll() {
      STATE.timer = setTimeout(() => {
        if (typeof document !== "undefined" && document.hidden === true) {
          schedulePoll();
          return;
        }
        void fetchState().finally(() => {
          if (STATE.timer !== null) {
            schedulePoll();
          }
        });
      }, pollDelayMs(STATE.value));
    }

    /** Stop the poll loop. */
    function stopStatePolling() {
      if (STATE.timer === null) {
        return;
      }
      clearTimeout(STATE.timer);
      STATE.timer = null;
    }

    /** Subscribe one panel to the shared state. The first subscriber starts the poll. */
    function subscribeState(listener) {
      STATE_LISTENERS.add(listener);
      if (STATE_LISTENERS.size === 1) {
        startStatePolling();
      }
      return () => {
        STATE_LISTENERS.delete(listener);
        if (STATE_LISTENERS.size === 0) {
          stopStatePolling();
        }
      };
    }

    /** Return the shared host state and subscribe the calling component to it. */
    function usePluginState() {
      const [snapshot, setSnapshot] = React.useState(() => ({
        value: STATE.value,
        error: STATE.error,
      }));
      React.useEffect(() => {
        const read = () => ({ value: STATE.value, error: STATE.error });
        const unsubscribe = subscribeState(() => setSnapshot(read()));
        // The timer moves the elapsed clocks of a running pass between two host fetches.
        const timer = setInterval(() => setSnapshot(read()), 1000);
        return () => {
          unsubscribe();
          clearInterval(timer);
        };
      }, []);
      return snapshot;
    }

    /** Format one loss value for a label, or an em dash when the value is absent. */
    function formatLossValue(value) {
      return typeof value === "number" && Number.isFinite(value) ? value.toFixed(4) : "—";
    }

    /** Format one metric value for a heatmap cell. */
    function formatMetricValue(metric) {
      if (metric.unit === "ratio") {
        return Math.round(metric.value * 100) + "%";
      }
      if (metric.unit === "percent") {
        return Math.round(metric.value) + "%";
      }
      return String(Math.round(metric.value * 100) / 100);
    }

    /** Shorten one session identifier for a column head. */
    function shortSessionId(value) {
      const text = String(value || "");
      return text.length <= 12 ? text : text.slice(0, 12);
    }

    /** Format a loss change with its sign, so a fall is visible at a glance. */
    function formatSignedLoss(value) {
      const number = Number(value);
      if (!Number.isFinite(number)) {
        return "—";
      }
      return (number > 0 ? "+" : "") + number.toFixed(4);
    }

    /** Read the loss points of one split from the host state. */
    function splitPoints(state, split) {
      const losses = (state && state.losses) || [];
      return losses.filter((point) => point.split === split);
    }

    /** Draw one small loss line. A lower loss is better, so the line falls when the loss falls. */
    function Sparkline(props) {
      const points = Array.isArray(props.points) ? props.points : [];
      if (points.length < 2) {
        return null;
      }
      const width = props.width || 132;
      const height = props.height || 30;
      const pad = 2;
      const values = points.map((point) => point.loss);
      const minimum = Math.min.apply(null, values);
      const maximum = Math.max.apply(null, values);
      const span = maximum - minimum || 1;
      const step = (width - pad * 2) / (points.length - 1);
      const coordinates = points
        .map((point, index) => {
          const x = pad + step * index;
          const ratio = (point.loss - minimum) / span;
          const y = pad + (height - pad * 2) * ratio;
          return x.toFixed(1) + "," + y.toFixed(1);
        })
        .join(" ");
      return h(
        "svg",
        {
          className: "dshpl-spark",
          width: String(width),
          height: String(height),
          viewBox: "0 0 " + width + " " + height,
          role: "img",
          "aria-label": props.label || "loss history",
        },
        h("polyline", {
          points: coordinates,
          fill: "none",
          stroke: "currentColor",
          strokeWidth: "1.5",
          strokeLinejoin: "round",
          strokeLinecap: "round",
        }),
      );
    }

    /** Draw the loss history of the three splits, one row for each split. */
    function LossRows(props) {
      const state = props.state;
      const rows = [
        { split: "train", label: "train" },
        { split: "validation", label: "validation" },
        { split: "test", label: "test" },
      ];
      return h(
        "div",
        { className: "dshpl-splits" },
        rows.map((row) => {
          const points = splitPoints(state, row.split);
          const last = state && state.lastLoss ? state.lastLoss[row.split] : null;
          return h(
            "div",
            { className: "dshpl-split-row", key: row.split },
            h("span", { className: "dshpl-metric" }, row.label),
            h(Sparkline, { points, label: row.label + " loss history" }),
            h("span", { className: "dshpl-metric" }, formatLossValue(last)),
            h("span", { className: "dshpl-metric" }, points.length + " pt"),
          );
        }),
      );
    }

    /** Draw the metric heatmap: one row for each metric, one column for each scorecard. */
    function Heatmap(props) {
      const scorecards = (props.scorecards || []).slice(-6);
      if (scorecards.length === 0) {
        return h(
          "p",
          { className: "dshpl-empty" },
          "No audit scorecard exists yet. Run /paperloop_audit after a forward pass.",
        );
      }
      const head = h(
        "thead",
        null,
        h(
          "tr",
          null,
          h("th", { key: "metric" }, "metric"),
          scorecards.map((card) =>
            h(
              "th",
              { key: card.sessionId + card.split, title: card.sessionId + " (" + card.split + ")" },
              shortSessionId(card.sessionId),
            ),
          ),
        ),
      );
      const rows = METRIC_ORDER.map((name) => {
        const cells = scorecards.map((card) => {
          const metric = (card.metrics || []).find((item) => item.name === name);
          if (metric === undefined) {
            return h(
              "td",
              { key: card.sessionId + name, className: "dshpl-heat-cell dshpl-heat-empty" },
              "—",
            );
          }
          const className =
            "dshpl-heat-cell " + (metric.ok ? "dshpl-heat-ok" : "dshpl-heat-bad");
          return h(
            "td",
            { key: card.sessionId + name, className, title: metric.detail },
            formatMetricValue(metric),
          );
        });
        return h(
          "tr",
          { key: name },
          h("th", { title: name }, METRIC_LABELS[name] || name),
          cells,
        );
      });
      return h("table", { className: "dshpl-heat" }, head, h("tbody", null, rows));
    }

    /** Draw the files that one session wrote. */
    function Deliverables(props) {
      const artifacts = props.artifacts || [];
      if (artifacts.length === 0) {
        return h("span", { className: "dshpl-metric" }, "no artifact yet");
      }
      return h(
        "div",
        { className: "dshpl-deliv" },
        artifacts.map((artifact) =>
          h(
            "span",
            { className: "dshpl-deliv-item", key: artifact.path },
            h("span", { className: "dshpl-metric" }, artifact.label),
            h(CopyPath, { value: artifact.path }),
          ),
        ),
      );
    }

    /** Draw the parameters versions with their losses. */
    function CheckpointTable(props) {
      const checkpoints = (props.checkpoints || []).slice(-8).reverse();
      if (checkpoints.length === 0) {
        return h("p", { className: "dshpl-empty" }, "No parameters version exists yet.");
      }
      return h(
        "table",
        { className: "dshpl-heat" },
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            h("th", { key: "version" }, "v"),
            h("th", { key: "kind" }, "kind"),
            h("th", { key: "train" }, "train"),
            h("th", { key: "val" }, "validation"),
          ),
        ),
        h(
          "tbody",
          null,
          checkpoints.map((checkpoint) =>
            h(
              "tr",
              { key: checkpoint.version },
              h("th", null, "v" + checkpoint.version),
              h("td", null, checkpoint.kind),
              h("td", null, formatLossValue(checkpoint.trainingLoss)),
              h("td", null, formatLossValue(checkpoint.validationLoss)),
            ),
          ),
        ),
      );
    }

    /** Draw the stage sequence of the running session. One segment shows one stage. */
    function StageStrip(props) {
      const stages = props.stages || [];
      if (stages.length === 0) {
        return null;
      }
      return h(
        "div",
        { className: "dshpl-strip" },
        stages.map((stage) => {
          const className =
            "dshpl-strip-seg dshpl-strip-" + (stage.status === "pending" ? "wait" : stage.status);
          const progress = progressOf(stage.seconds, stage.limitSeconds);
          const title =
            stage.label +
            " · " +
            stage.status +
            " · " +
            stage.seconds +
            "s" +
            (stage.limitSeconds > 0 ? " / " + stage.limitSeconds + "s" : "");
          return h(
            "span",
            { key: stage.id, className, title },
            h("span", {
              className: "dshpl-strip-fill",
              style: { width: Math.round(progress * 100) + "%" },
            }),
          );
        }),
      );
    }

    /** Return the seconds of the pass since the host built the state. */
    function stateAgeSeconds(state) {
      const at = state === null || state === undefined ? "" : String(state.generatedAt || "");
      const then = Date.parse(at);
      if (Number.isNaN(then)) {
        return 0;
      }
      return Math.max(0, Math.round((Date.now() - then) / 1000));
    }

    /** Return a share from zero to one. A zero total returns zero. */
    function progressOf(value, total) {
      if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) {
        return 0;
      }
      return Math.min(1, Math.max(0, value / total));
    }

    /** Format one duration in seconds as minutes and seconds. */
    function formatSeconds(value) {
      const seconds = Math.max(0, Math.round(Number(value) || 0));
      const minutes = Math.floor(seconds / 60);
      return minutes === 0 ? seconds + "s" : minutes + "m " + (seconds % 60) + "s";
    }

    /** Draw one labelled progress bar. The bar turns red when it passes its limit. */
    function ProgressRow(props) {
      const progress = progressOf(props.value, props.total);
      const className =
        "dshpl-bar-fill" + (progress >= 1 ? " dshpl-bar-warn" : props.tone === "ok" ? " dshpl-bar-ok" : "");
      return h(
        "div",
        { className: "dshpl-bar-row" },
        h("span", { className: "dshpl-bar-label" }, props.label),
        h("span", { className: "dshpl-bar" }, h("span", { className: className, style: { width: Math.round(progress * 100) + "%" } })),
        h(
          "span",
          { className: "dshpl-bar-value" },
          formatSeconds(props.value) + " / " + (props.total > 0 ? formatSeconds(props.total) : "—"),
        ),
      );
    }

    /** Draw one running or waiting pass with its stage clock and its pass clock. */
    function LivePassCard(props) {
      const pass = props.pass;
      const age = props.ageSeconds || 0;
      const stageSeconds = pass.stageSeconds + (pass.status === "running" ? age : 0);
      const elapsed = pass.elapsedSeconds + (pass.status === "running" ? age : 0);
      const stageProgress = progressOf(stageSeconds, pass.stageLimitSeconds);
      const passProgress = progressOf(elapsed, pass.deadlineSeconds);
      return h(
        "div",
        { className: "dshpl-now" },
        h(
          "div",
          { className: "dshpl-now-head" },
          h("strong", null, shortSessionId(pass.sessionId)),
          h("span", { className: "dshpl-pill dshpl-pill-" + sessionCardState(pass.status) }, pass.status),
          h("span", { className: "dshpl-metric" }, pass.split),
          h("span", { className: "dshpl-metric" }, pass.currentStageLabel || "waiting"),
        ),
        h(ProgressRow, { label: "stage", value: stageSeconds, total: pass.stageLimitSeconds }),
        h(ProgressRow, {
          label: "pass",
          value: elapsed,
          total: pass.deadlineSeconds,
          tone: stageProgress >= 1 || passProgress >= 1 ? "warn" : "ok",
        }),
      );
    }

    /** Draw every pass that runs now or waits for a resume. */
    function LivePanel(props) {
      const passes = props.live || [];
      if (passes.length === 0) {
        return h(
          "p",
          { className: "dshpl-empty" },
          "No pass runs now. The panels keep polling, so a pass appears here when it starts.",
        );
      }
      const age = props.ageSeconds || 0;
      return h(
        "div",
        { className: "dshpl-now-list" },
        passes.map((pass) => h(LivePassCard, { key: pass.sessionId, pass, ageSeconds: age })),
      );
    }

    /** Draw the loss of the last pass, one row for each scored task. */
    function BreakdownPanel(props) {
      const breakdown = props.breakdown;
      if (breakdown === undefined || breakdown === null) {
        return h("p", { className: "dshpl-empty" }, "No per-task loss record exists yet.");
      }
      const tasks = breakdown.tasks || [];
      return h(
        "div",
        { className: "dshpl-splits" },
        h(
          "div",
          { className: "dshpl-bar-row" },
          h("span", { className: "dshpl-bar-label" }, "loss"),
          h("span", { className: "dshpl-metric" }, formatLossValue(breakdown.loss)),
          h("span", { className: "dshpl-metric" }, "spread " + formatLossValue(breakdown.spread)),
          h(
            "span",
            { className: "dshpl-metric" },
            breakdown.scoredTasks + "/" + tasks.length + " tasks scored",
          ),
        ),
        tasks.map((task) =>
          h(
            "div",
            { className: "dshpl-split-row", key: String(task.task) },
            h("span", { className: "dshpl-metric" }, "task " + task.task),
            h(
              "span",
              { className: "dshpl-bar" },
              h("span", {
                className: "dshpl-bar-fill" + (task.unsupported ? " dshpl-bar-warn" : ""),
                style: { width: Math.round(progressOf(task.loss, 1) * 100) + "%" },
              }),
            ),
            h("span", { className: "dshpl-metric" }, formatLossValue(task.loss)),
            h(
              "span",
              { className: "dshpl-metric" },
              task.unsupported ? "not scored" : "scored",
            ),
          ),
        ),
        h(
          "div",
          { className: "dshpl-bar-row" },
          h("span", { className: "dshpl-metric" }, "aspects"),
          h(
            "span",
            { className: "dshpl-metric" },
            Object.entries(breakdown.aspectMeans || {})
              .map((entry) => entry[0] + " " + Number(entry[1]).toFixed(2))
              .join("  "),
          ),
        ),
      );
    }

    /**
     * Draw the three loss levels of the latest pass.
     *
     * Level 1 is the loss of the whole agentic system. Level 2 is the loss of one subagent. The
     * short-run columns state the two losses that the blend mixes and the weight of the short-run
     * term. The weight falls after each shot, so a rising short-run weight against a falling
     * short-run loss is the visible sign of learning in a one-shot or a few-shot run. The prompt
     * growth column states how many statements each subagent appended over its whole life,
     * because a subagent that learns also states more about its job.
     *
     * @param props the level reading of the latest pass.
     * @returns the level panel.
     */
    function LevelsPanel(props) {
      const level = props.level;
      if (level === undefined || level === null) {
        return h(
          "p",
          { className: "dshpl-empty" },
          "No three-level loss record exists yet. The levels appear after the next pass that scores a session.",
        );
      }
      const rows = level.levelTwo || [];
      const growth = level.promptGrowth || {};
      return h(
        "div",
        { className: "dshpl-splits" },
        h(
          "div",
          { className: "dshpl-bar-row" },
          h("span", { className: "dshpl-bar-label" }, "level 1"),
          h("span", { className: "dshpl-metric" }, formatLossValue(level.levelOne)),
          h(
            "span",
            { className: "dshpl-metric" },
            level.delta === undefined
              ? "no reference"
              : "change " + formatSignedLoss(level.delta),
          ),
          h("span", { className: "dshpl-metric" }, level.verdict || "provisional"),
          h(
            "span",
            { className: "dshpl-metric" },
            "v" + level.configVersion + " " + level.split + " · shot " + String(level.shots || 1),
          ),
        ),
        rows.map((row) =>
          h(
            "div",
            { className: "dshpl-split-row", key: row.subagent },
            h("span", { className: "dshpl-bar-label" }, row.subagent),
            h(
              "span",
              { className: "dshpl-bar" },
              h("span", {
                className: "dshpl-bar-fill",
                style: { width: Math.round(progressOf(row.loss, 1) * 100) + "%" },
              }),
            ),
            h("span", { className: "dshpl-metric" }, formatLossValue(row.loss)),
            h(
              "span",
              { className: "dshpl-metric" },
              row.delta === undefined ? "—" : formatSignedLoss(row.delta),
            ),
            h(
              "span",
              { className: "dshpl-metric" },
              "+" + String(growth[row.subagent] || 0) + " statements",
            ),
            h(
              "span",
              { className: "dshpl-metric" },
              row.shortRunLoss === undefined
                ? "short —"
                : "short " +
                    formatLossValue(row.shortRunLoss) +
                    " @ w " +
                    String(Math.round((row.shortRunWeight || 0) * 100) / 100),
            ),
            h(
              "span",
              { className: "dshpl-metric" },
              row.longRunLoss === undefined ? "long —" : "long " + formatLossValue(row.longRunLoss),
            ),
          ),
        ),
      );
    }

    /** Draw the backward passes: each version that a gradient produced and what it changed. */
    function BackwardPanel(props) {
      const passes = (props.passes || []).slice(-6).reverse();
      if (passes.length === 0) {
        return h(
          "p",
          { className: "dshpl-empty" },
          "No backward pass has run yet. Run /paperloop_backward to turn a gradient into the next version.",
        );
      }
      return h(
        "div",
        { className: "dshpl-splits" },
        passes.map((pass) =>
          h(
            "div",
            { className: "dshpl-dash-session", key: pass.toVersion + pass.sessionId },
            h(
              "div",
              { className: "dshpl-bar-row" },
              h("span", { className: "dshpl-metric" }, shortSessionId(pass.sessionId)),
              h(
                "span",
                { className: "dshpl-metric" },
                "v" + String(pass.fromVersion === null ? "—" : pass.fromVersion) + " → v" + pass.toVersion,
              ),
              h("span", { className: "dshpl-metric" }, "train " + formatLossValue(pass.trainingLoss)),
              h(
                "span",
                { className: "dshpl-metric" },
                String(pass.at || "").replace("T", " ").slice(0, 19),
              ),
            ),
            (pass.changes || []).length === 0
              ? null
              : h(
                  "ul",
                  { className: "dshpl-changes" },
                  pass.changes.map((change) =>
                    h("li", { key: change }, change),
                  ),
                ),
          ),
        ),
      );
    }

    /** Draw the measured effect of each applied change. */
    function EffectPanel(props) {
      const effects = (props.effects || []).slice(-8).reverse();
      if (effects.length === 0) {
        return h(
          "p",
          { className: "dshpl-empty" },
          "No change has a measured effect yet. A change needs one target metric and one expected direction.",
        );
      }
      return h(
        "table",
        { className: "dshpl-heat" },
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            h("th", { key: "metric" }, "metric"),
            h("th", { key: "target" }, "target"),
            h("th", { key: "before" }, "before"),
            h("th", { key: "after" }, "after"),
            h("th", { key: "delta" }, "delta"),
            h("th", { key: "matched" }, "effect"),
          ),
        ),
        h(
          "tbody",
          null,
          effects.map((effect) =>
            h(
              "tr",
              { key: effect.sessionId + effect.targetMetric + effect.at },
              h("th", { title: effect.subagent }, METRIC_LABELS[effect.targetMetric] || effect.targetMetric),
              h("td", null, effect.expectedDirection + " " + String(effect.expectedChange)),
              h("td", null, effectNumber(effect.before, "—")),
              h("td", null, effectNumber(effect.after, "pending")),
              h("td", null, effectNumber(effect.delta, "—", formatDelta)),
              h(
                "td",
                {
                  className: isEffectValue(effect.after)
                    ? effect.matched
                      ? "dshpl-effect-ok"
                      : "dshpl-effect-miss"
                    : "",
                },
                isEffectValue(effect.after) ? (effect.matched ? "met" : "missed") : "waiting",
              ),
            ),
          ),
        ),
      );
    }

    /** Tell whether one measured effect value is a number. */
    function isEffectValue(value) {
      return typeof value === "number" && Number.isFinite(value);
    }

    /**
     * Format one measured effect value.
     *
     * @param value - the recorded value of the effect record.
     * @param fallback - the text that an absent value shows.
     * @param format - an optional formatter for a present value.
     * @returns the text of the value.
     */
    function effectNumber(value, fallback, format) {
      if (!isEffectValue(value)) {
        return fallback;
      }
      return format === undefined ? String(Math.round(value * 100) / 100) : format(value);
    }

    /** Format one signed difference. */
    function formatDelta(value) {
      const signed = Number(value) || 0;
      return (signed >= 0 ? "+" : "") + String(Math.round(signed * 10000) / 10000);
    }

    /** Draw the PaperLoop View: live passes, losses, backward passes, effects, and sessions. */
    function Dashboard() {
      const snapshot = usePluginState();
      const state = snapshot.value;
      if (state === null) {
        return h(
          "div",
          { className: "dshpl-dash dshpl-dash-page" },
          h(
            "div",
            { className: "dshpl-dash-head" },
            h("strong", null, "PaperLoop"),
          ),
          h(
            "p",
            { className: "dshpl-empty" },
            snapshot.error === "" ? "Reading the state…" : snapshot.error,
          ),
        );
      }
      const sessions = (state.sessions || []).slice(0, 4);
      const age = stateAgeSeconds(state);
      const breakdowns = state.breakdowns || [];
      const latestBreakdown = breakdowns.length === 0 ? undefined : breakdowns[breakdowns.length - 1];
      const levelReadings = state.levels || [];
      const latestLevel = levelReadings.length === 0 ? undefined : levelReadings[levelReadings.length - 1];
      return h(
        "div",
        { className: "dshpl-dash dshpl-dash-page" },
        h(
          "div",
          { className: "dshpl-dash-head" },
          h("strong", null, "PaperLoop"),
          h(
            "span",
            { className: "dshpl-metric" },
            "updated " + String(state.generatedAt || "").replace("T", " ").slice(0, 19),
          ),
          h(
            "span",
            { className: "dshpl-metric" },
            "refresh " + String(Math.round(pollDelayMs(state) / 1000)) + "s",
          ),
          h(
            "button",
            {
              type: "button",
              className: "dshpl-chip",
              onClick: () => {
                void fetchState();
              },
            },
            "Refresh",
          ),
        ),
        h(
          "div",
          { className: "dshpl-dash-grid" },
          h("span", { className: "dshpl-metric" }, "parameters v" + state.parametersVersion),
          h(
            "span",
            { className: "dshpl-metric" },
            "best v" + String(state.bestVersion === null ? "—" : state.bestVersion),
          ),
          h(
            "span",
            { className: "dshpl-metric" },
            "best validation " + formatLossValue(state.bestValidationLoss),
          ),
          h(
            "span",
            { className: "dshpl-metric" },
            "splits " +
              state.splits.pending +
              "/" +
              state.splits.applied +
              "/" +
              state.splits.validated +
              "/" +
              state.splits.tested,
          ),
          h("span", { className: "dshpl-metric" }, "pending gradients " + (state.pending || []).length),
          h("span", { className: "dshpl-metric" }, "stall limit " + String(state.stallLimit)),
        ),
        h("h4", { className: "dshpl-dash-title" }, "Live passes"),
        h(LivePanel, { live: state.live, ageSeconds: age }),
        h("h4", { className: "dshpl-dash-title" }, "Loss"),
        h(LossRows, { state }),
        h("h4", { className: "dshpl-dash-title" }, "Loss levels"),
        h(LevelsPanel, { level: latestLevel }),
        h("h4", { className: "dshpl-dash-title" }, "Task loss"),
        h(BreakdownPanel, { breakdown: latestBreakdown }),
        h("h4", { className: "dshpl-dash-title" }, "Backward passes"),
        h(BackwardPanel, { passes: state.backwardPasses }),
        h("h4", { className: "dshpl-dash-title" }, "Measured effects"),
        h(EffectPanel, { effects: state.effects }),
        h("h4", { className: "dshpl-dash-title" }, "Parameters versions"),
        h(CheckpointTable, { checkpoints: state.checkpoints }),
        h("h4", { className: "dshpl-dash-title" }, "Rubric heatmap"),
        h(Heatmap, { scorecards: state.scorecards }),
        h("h4", { className: "dshpl-dash-title" }, "Sessions"),
        sessions.length === 0
          ? h("p", { className: "dshpl-empty" }, "No session exists yet.")
          : h(
              "div",
              { className: "dshpl-dash-sessions" },
              sessions.map((session) =>
                h(
                  "div",
                  { className: "dshpl-dash-session", key: session.sessionId },
                  h(
                    "div",
                    { className: "dshpl-session" },
                    h("strong", null, shortSessionId(session.sessionId)),
                    h(
                      "span",
                      { className: "dshpl-pill dshpl-pill-" + sessionCardState(session.status) },
                      session.status,
                    ),
                    h("span", { className: "dshpl-metric" }, session.topic || session.paperFileName),
                  ),
                  h(StageStrip, { stages: session.stages }),
                  h(
                    "div",
                    { className: "dshpl-session" },
                    h(CopyPath, { value: session.workspace }),
                  ),
                  h(Deliverables, { artifacts: session.artifacts }),
                ),
              ),
            ),
      );
    }

    /**
     * Draw the slot root of the PaperLoop tab.
     *
     * The root carries `data-conversation-composer-overlay`, which tells the host that this
     * view owns its own vertical scroll. The host then gives the view area a definite height,
     * and the mouse wheel scrolls the page instead of a hidden parent box.
     *
     * @returns the view frame with the dashboard inside it.
     */
    function PaperLoopView() {
      return h(
        "div",
        { className: "dshpl-view", "data-conversation-composer-overlay": "" },
        h(Dashboard, null),
      );
    }

    const inject = ["slots"];

    /**
     * Read the commands Remote service from an injected client scope.
     *
     * The client Cordis guard requires `remote.commands` in the inject list of the reading
     * fiber before it answers a property of the commands namespace. The service is registered
     * under its own name, so the direct lookup comes first and the namespace property is the
     * fallback.
     *
     * @param scope - the client scope of the injected services.
     * @returns the commands Remote service, or undefined when the host does not provide it.
     */
    function resolveCommands(scope) {
      const direct = scope.get("remote.commands");
      if (direct !== undefined) {
        return direct;
      }
      const remote = scope.get("remote");
      return remote === undefined ? undefined : remote.commands;
    }

    /**
     * Decide whether this module already recorded the execution of one command.
     *
     * The `/` source records a run with its full argument line before the host answers, and
     * the host also publishes `command/executed` for the same execution. The listener skips
     * the duplicate by command name and by time.
     *
     * @param commandName - the command name without the leading slash.
     * @returns true when the newest record already covers this execution.
     */
    function apply(ctx) {
      installStyles();
      if (typeof fetch === "function") {
        void fetchState();
      }
      ctx.slots.inject("plugins.row.config", () =>
        ctx.slots.register(
          {
            name: "plugins.row.config",
            key: "dsh-aiaa5032-paperloop#aiaa5032-paperloop",
          },
          SettingsPage,
        ),
      );
      ctx.slots.inject("conversation.view", () =>
        ctx.slots.register(
          { name: "conversation.view", id: "paperloop", label: "PaperLoop", order: 50 },
          PaperLoopView,
        ),
      );
      ctx.slots.inject("conversation.chat.commandview", () => {
        const disposers = SLASH_COMMANDS.map((spec) =>
          ctx.slots.register(
            { name: "conversation.chat.commandview", key: spec.name },
            PaperLoopCommandCard,
          ),
        );
        return () => {
          for (const dispose of disposers) {
            dispose();
          }
        };
      });
      ctx.inject(["inputTriggers", "remote", "remote.commands", "sessions"], (scope) => {
        const inputTriggers = scope.get("inputTriggers");
        const commands = resolveCommands(scope);
        const sessions = scope.get("sessions");
        if (inputTriggers === undefined || commands === undefined) {
          return;
        }
        scope.effect(
          () => inputTriggers.registerSource(createSlashSource(commands, sessions)),
          "paperloop-slash-source",
        );
      });
    }

    return { inject, apply };
  },
});
