// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Settings page for dsh-aiaa5032-paperloop.
 *
 * The page shows the effective app-data directory and sends POST requests to
 * the host bridge. The bridge owns the settings write and the file operations.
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
        font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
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

    function SettingsPage(props) {
      const page = props.view === "page" || props.page === true;
      const [state, setState] = React.useState({
        status: "loading",
        value: undefined,
        draft: "",
        limitDrafts: {},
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
            message:
              action === "save"
                ? "The app data location is saved."
                : action === "limits"
                  ? "The stage time limits are saved."
                  : action === "limits-reset"
                    ? "The stage time limits use the read-only configuration."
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
            "Each stage has one explicit time limit in seconds. Leave a field empty, or " +
              "enter 0, to use the value in configs_ro/v<N>/rsi.json. A float value is " +
              "accepted.",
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

    const inject = ["slots"];

    function apply(ctx) {
      installStyles();
      ctx.slots.inject("plugins.row.config", () =>
        ctx.slots.register(
          {
            name: "plugins.row.config",
            key: "dsh-aiaa5032-paperloop#aiaa5032-paperloop",
          },
          SettingsPage,
        ),
      );
    }

    return { inject, apply };
  },
});
