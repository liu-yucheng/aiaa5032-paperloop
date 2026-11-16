// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
import { STAGE_IDS } from "./constants.js";
import { splitArguments, splitFlags } from "./arguments.js";
/** The manual topics in display order. */
export const HELP_TOPICS = [
    {
        id: "start",
        title: "Start a PaperLoop run",
        question: "How do I run PaperLoop for the first time?",
        keywords: ["start", "begin", "first", "quickstart", "install", "tutorial", "paper", "pdf",
            "开始", "入门", "怎么用", "第一次", "论文"],
        related: ["forward", "appdata", "backward"],
        lines: [
            "PaperLoop runs seven stages on one paper. A forward pass runs stages 1 to 6.",
            "",
            "1. Put one or more paper PDF files on this machine.",
            "2. Run the training pass:",
            "     /paperloop_forward ./papers/attention.pdf",
            "3. The plugin writes one loss to `evals/pending/<session_id>/loss.json` and one",
            "   gradient to `evolutions/pending/<session_id>/`.",
            "4. List the pending gradients:",
            "     /paperloop_backward",
            "5. Apply every pending gradient:",
            "     /paperloop_backward --all",
            "",
            "The plugin creates the app data on the first command. The default root is",
            "`~/.dsh-aiaa5032-paperloop`. Set another root on the plugin settings page.",
            "Each paper pass gets the sub-workspace",
            "`<workspace>/<timestamp>_<paper_stem>_<rerun_count>/`. The same name identifies the",
            "session in the app data. A rerun of one paper in one workspace counts up: 0, 1, 2.",
            "The workspace root holds one sub-workspace for each pass and no other plugin",
            "directory.",
            "",
            "Ask this manual a question at any time: `/paperloop_help <question>`.",
        ],
    },
    {
        id: "forward",
        title: "Training pass",
        question: "How do I train on a paper?",
        keywords: ["forward", "train", "training", "stages", "训练", "前向", "跑一遍"],
        related: ["start", "backward", "scale"],
        lines: [
            "Command: `/paperloop_forward <paper.pdf> [<paper.pdf> ...]`",
            "Alias: `/paperloop f <paper.pdf>`.",
            "",
            "The command runs stages 1 to 6 for each paper:",
            "  1 runtime setup, 2 reproduction code, 3 reproduction report,",
            "  4 innovation code, 5 innovation report, 6 self-evaluation.",
            "",
            "Output: one loss in `evals/pending/<session_id>/` and one gradient in",
            "`evolutions/pending/<session_id>/plan.json`.",
            "",
            "The Runtime and Coder subagents run a minimal experiment only. That experiment",
            "stops in 30 seconds or less and claims no computational result. A human user runs",
            "the main script with `--full-scale` when the result must be real.",
            "",
            "The Coder writes in Python, C, C++, R, MATLAB, Fortran, TypeScript, JavaScript, or",
            "SQL. It refactors the reusable parts into a library under `code/source/` and",
            "generates a documentation website with an `index.html` entry under `code/docs/`.",
            "",
            "A stage returns OK, RETRY, or BLOCKED. The plugin retries a RETRY stage two times.",
            "A BLOCKED stage stops the session and records one human intervention.",
            "Use `--force` to rerun a stage that already has an OK status.",
        ],
    },
    {
        id: "backward",
        title: "Apply one gradient",
        question: "How do I update the parameters of PaperLoop?",
        keywords: ["backward", "gradient", "apply", "parameters", "evolve", "update", "回退", "梯度",
            "参数", "更新"],
        related: ["forward", "inspect", "reset"],
        lines: [
            "Command: `/paperloop_backward [<index|session_id> ... | --all]`",
            "",
            "With no argument the command lists the sessions that have a pending gradient and",
            "changes nothing. A selector is a 1-based session index or a session identifier.",
            "With one or more selectors the command runs stage 7 and writes the next parameter",
            "version to `configs_rw/v<N>/` with one `CHECKPOINT.json`.",
            "",
            "The Evolver writes the next version. It must not change the scale limits, the stage",
            "time limits, the evaluation targets, the integrity rules, or an existing rubric entry.",
            "",
            "After a pass, the plugin moves the plan to `evolutions/applied/` and the loss to",
            "`evals/applied/`. The command prints the new version number.",
        ],
    },
    {
        id: "validate",
        title: "Validation pass",
        question: "How do I validate a paper without training?",
        keywords: ["validate", "validation", "holdout", "验证", "检验"],
        related: ["forward", "test", "backward"],
        lines: [
            "Command: `/paperloop_validate <paper.pdf> [<paper.pdf> ...]`",
            "Alias: `/paperloop v <paper.pdf>`.",
            "",
            "The command runs stages 1 to 6 and writes one loss per paper to `evals/validated/`",
            "and one decision to `evals/validated/decisions.json`. It writes no gradient.",
            "",
            "A validation loss that is worse than the best validation loss by more than the",
            "tolerance copies the best version to a new version. Read the decision file to see",
            "the result of the comparison.",
        ],
    },
    {
        id: "test",
        title: "Test pass",
        question: "How do I run the final test?",
        keywords: ["test", "final", "measure", "report", "测试", "终测"],
        related: ["validate", "forward", "metrics"],
        lines: [
            "Command: `/paperloop_test <paper.pdf> [<paper.pdf> ...]`",
            "Alias: `/paperloop t <paper.pdf>`.",
            "",
            "The command runs stages 1 to 6 and writes one loss per paper to `evals/tested/`",
            "and one report to `evals/tested/reports.json`. It changes no parameter.",
            "",
            "Use the test split after the validation split. A test pass on a paper that training",
            "already used is not a clean measurement.",
        ],
    },
    {
        id: "feedback",
        title: "Human feedback",
        question: "How do I correct a pass that I do not accept?",
        keywords: ["feedback", "correct", "human", "review", "reject", "反馈", "纠正", "人工"],
        related: ["backward", "metrics", "troubleshoot"],
        lines: [
            "Command: `/paperloop_feedback --session=<index|session_id> --feedback=<text>`",
            "",
            "Repeat the pair to send several items in one command.",
            "",
            "The command appends the feedback to `evals/pending/<session_id>/feedback.json`,",
            "runs the evaluator again, and rewrites the pending gradient. It changes no parameter.",
            "Apply the gradient afterwards with `/paperloop_backward <index|session_id>`.",
            "",
            "Write one concrete instruction in each item. State the stage and the artifact.",
            "Example: `--feedback=\"Stage 3 report omits the loss curve. Add the figure.\"`",
        ],
    },
    {
        id: "inspect",
        title: "Inspect the state",
        question: "How do I see the status, the audit, and the configuration?",
        keywords: ["status", "audit", "config", "configuration", "inspect", "tool", "状态", "审计",
            "配置", "查看"],
        related: ["appdata", "metrics", "backward"],
        lines: [
            "Three tools report the state. Ask the agent to call them, or use the plugin settings",
            "page for the time limits.",
            "",
            "- `paperloop_status` lists the pending gradients, the last session, and the",
            "  training state of the selected app data.",
            "- `paperloop_audit` recomputes the metrics from the files on disk. It writes",
            "  `scores.json` and `scores.md` to the session evaluation directory.",
            "- `paperloop_config` runs the actions `show`, `validate`, `list`, and `write`.",
            "  `write` creates the next configuration version for one subagent.",
            "",
            "The audit is the authority. A value in a report is true only when the output files",
            "support it.",
        ],
    },
    {
        id: "appdata",
        title: "App data and layout",
        question: "Where does PaperLoop keep its state?",
        keywords: ["appdata", "app", "data", "directory", "layout", "root", "path", "folder",
            "state", "数据", "目录", "路径", "位置"],
        related: ["reset", "inspect", "start"],
        lines: [
            "The default app-data directory is `~/.dsh-aiaa5032-paperloop`. Set another root on",
            "the plugin settings page. A relative path resolves against the session workspace.",
            "",
            "Layout:",
            "  `sessions/<session_id>/`  the input, the state, and the session record",
            "  `evals/<split>/`          pending, applied, validated, and tested losses",
            "  `evolutions/<split>/`     pending and applied gradients",
            "  `configs_ro/v<N>/`        the read-only policy, targets, and time limits",
            "  `configs_rw/v<N>/`        the parameter versions and one checkpoint each",
            "  `history/`                the stage history",
            "  `README.md`               the layout and control summary of this directory",
            "",
            "`configs_ro/v<N>/rsi.json` is read-only by policy. The plugin reads the latest",
            "version. Change a read-only file only when you intend to change the evaluation.",
        ],
    },
    {
        id: "reset",
        title: "Factory reset",
        question: "How do I start again with an empty app data?",
        keywords: ["reset", "clear", "erase", "delete", "fresh", "empty", "factory", "clean",
            "start again", "from scratch", "wipe", "重置", "清空", "删除", "重来", "恢复", "从头"],
        related: ["appdata", "start"],
        lines: [
            "Command: `/paperloop_clear_appdata`",
            "",
            "With no option the command prints what a reset would delete and changes nothing.",
            "Confirm the reset with `--yes`:",
            "     /paperloop_clear_appdata --yes",
            "",
            "The reset deletes the whole app-data directory and copies the packaged seed back",
            "into it. The result is one version 0 configuration set and no session, loss,",
            "gradient, or parameter history. Papers and sub-workspaces stay in place.",
            "",
            "A reset cannot be undone. Copy the directory first when you want to keep the",
            "trained parameters.",
        ],
    },
    {
        id: "scale",
        title: "Scale and time limits",
        question: "How long does a run take and which scale does it use?",
        keywords: ["scale", "time", "limit", "timeout", "minutes", "duration", "fast", "slow",
            "尺度", "时限", "超时", "时间", "多久"],
        related: ["forward", "troubleshoot", "appdata"],
        lines: [
            "Each main script accepts `--minimal-scale`, `--reduced-scale`, and `--full-scale`.",
            "The plugin uses `--minimal-scale` by default. A human can run another scale.",
            "",
            "  minimal  30 seconds or less per script; the default",
            "  reduced  at most 300 seconds per script",
            "  full     no limit; a human starts this scale",
            "",
            "Default stage time limits, in seconds:",
            "  runtime_setup 300, reproduction_code 300, reproduction_report 300,",
            "  innovation_code 240, innovation_report 240, self_eval 180, self_evolve 120.",
            "The seven limits sum to 28 minutes, and the whole pass caps at 30 minutes.",
            "The `Now` block of this answer shows the limits that are in effect.",
            "",
            "The plugin settings page can override one stage limit. A value of 0 uses the limit",
            "in the read-only configuration. A stage that reaches its limit stops the session.",
        ],
    },
    {
        id: "metrics",
        title: "Loss and metrics",
        question: "What do the numbers mean?",
        keywords: ["loss", "metric", "score", "rubric", "tcr", "hib", "dcc", "parity", "损失", "指标",
            "评分"],
        related: ["inspect", "feedback", "backward"],
        lines: [
            "The loss of one pass is the mean of `1 - score / 5` over the five evaluation",
            "stages. A lower loss is better.",
            "",
            "The default rubric has six entries:",
            "  `tcr`  task completion rate, target 0.667",
            "  `hib`  human intervention burden, target 0",
            "  `dcc`  delegation completion cost, target 30 minutes per event",
            "  `report_compile`  compiled reports divided by expected reports, target 0.95",
            "  `media_validity`  valid media divided by all media, target 0.95",
            "  `output_parity`  percent gap from the paper result, target 10",
            "",
            "A minimal run claims no computational result, so `output_parity` keeps its default",
            "value of 100 percent. Run `paperloop_audit` to recompute every value from the files.",
        ],
    },
    {
        id: "chat",
        title: "Two ways to start an action",
        question: "How do I start a PaperLoop action in a chat session?",
        keywords: ["chat", "session", "slash", "command", "type", "attach", "attachment", "at",
            "对话", "聊天", "命令", "输入", "附件"],
        related: ["start", "troubleshoot", "inspect"],
        lines: [
            "A chat session accepts two input styles. Both run the same pass.",
            "",
            "1. A typed slash command. Type `/paperloop_forward` and press Enter. The `/` list of",
            "   this plugin offers every command name, and the composer shows the argument hint.",
            "2. A chat request. Write the action in your own words, or paste a command line into",
            "   the chat. The assistant runs the matching tool: `paperloop_forward`,",
            "   `paperloop_validate`, `paperloop_test`, `paperloop_backward`,",
            "   `paperloop_feedback`, `paperloop_help`, or `paperloop_clear_appdata`.",
            "",
            "Give the paper file in one of two ways:",
            "- Attach the PDF to the command or to the chat message.",
            "- Type the path. One leading `@` is accepted: `@./papers/attention.pdf`.",
            "",
            "This manual answers a chat request too. Ask for one topic in your own words.",
        ],
    },
    {
        id: "troubleshoot",
        title: "Fix a problem",
        question: "Why did my run stop or fail?",
        keywords: ["error", "problem", "fail", "stop", "stopped", "crash", "blocked", "missing",
            "wrong", "bug", "why did", "not finish", "报错", "失败", "卡住", "问题", "中断"],
        related: ["scale", "feedback", "reset"],
        lines: [
            "Read the stage status first. The session record in `sessions/<session_id>/` holds",
            "the status of each stage and the error text.",
            "",
            "- `BLOCKED` stops the session. The stage needs one input that only a human can give,",
            "  such as a data set, a credential, or a permission. Supply the input and run",
            "  `/paperloop_forward` again with `--force`.",
            "- A stage timeout stops the session. Raise the limit on the plugin settings page,",
            "  or reduce the work of the stage.",
            "- A missing PDF or an unreadable path fails before stage 1. Pass one existing local",
            "  PDF file per paper.",
            "- A failed report compile means the tool chain is absent. Install Typst, or let the",
            "  plugin call `uvx --from typst typst`.",
            "- A missing subagent route fails the stage with `SUBAGENT_UNAVAILABLE`. Configure",
            "  the model route in the subagent configuration.",
            "- A repeated failure after two retries stops the session. Read the last error text,",
            "  then send the correction with `/paperloop_feedback`.",
            "",
            "When the state itself is wrong, run `/paperloop_clear_appdata --yes` and start",
            "again with one paper.",
        ],
    },
];
/** The topic that `/paperloop_help` prints when the input names no topic. */
export const HELP_INDEX_TOPIC_ID = "start";
/** Return the topic with this identifier, or undefined when no topic has it. */
export function findHelpTopic(id) {
    const wanted = id.trim().toLowerCase();
    return HELP_TOPICS.find((topic) => topic.id === wanted);
}
/** Return the titles of the topics with these identifiers. */
function relatedTitles(topic) {
    const parts = [];
    for (const id of topic.related) {
        const related = findHelpTopic(id);
        if (related !== undefined) {
            parts.push(`${related.id} (${related.title})`);
        }
    }
    return parts.join(", ");
}
/** Return the state lines that an answer appends. */
export function renderHelpState(snapshot) {
    const status = snapshot.initialized ? "ready" : "not created";
    const limits = STAGE_IDS.map((id) => snapshot.stageTimeLimitSeconds[id] ?? 0);
    const total = limits.reduce((sum, value) => sum + value, 0);
    const lines = [
        "Now",
        `  App data: ${snapshot.appData} (${status}, parameters v${snapshot.parameterVersion})`,
        `  Sessions: ${snapshot.sessions}   Pending gradients: ${snapshot.pendingEvolutions}`,
        `  Stage limits: ${limits.join(" ")} seconds (${total} seconds in total)`,
    ];
    if (snapshot.lastSessionId !== "") {
        lines.push(`  Last session: ${snapshot.lastSessionId} (${snapshot.lastSessionStatus})`);
    }
    else {
        lines.push("  Last session: none");
    }
    if (!snapshot.initialized) {
        lines.push("  Next: `/paperloop_forward <paper.pdf>` creates the app data and the first pass.");
    }
    else if (snapshot.pendingEvolutions > 0) {
        lines.push(`  Next: \`/paperloop_backward --all\` applies ${snapshot.pendingEvolutions} pending gradient(s).`);
    }
    else {
        lines.push("  Next: `/paperloop_forward <paper.pdf>` starts the next training pass.");
    }
    return lines.join("\n");
}
/** Render the topic list with the live state. */
export function renderHelpIndex(snapshot, note = "") {
    const lines = ["PaperLoop help", ""];
    if (note !== "") {
        lines.push(note, "");
    }
    lines.push("PaperLoop runs one paper through seven stages. A forward pass runs stages 1 to 6.", "A backward pass runs stage 7 and writes the next parameter version.", "", "Ask one question:", "  /paperloop_help how do I validate a paper", "  /paperloop_help reset", "", "Topics");
    for (const topic of HELP_TOPICS) {
        lines.push(`  ${topic.id.padEnd(12)} ${topic.question}`);
    }
    lines.push("", renderHelpState(snapshot), "");
    return lines.join("\n");
}
/** Render one topic with its body and its related topics. */
export function renderHelpTopic(topic, snapshot) {
    const lines = [`PaperLoop help: ${topic.title}`, ""];
    lines.push(...topic.lines);
    const related = relatedTitles(topic);
    if (related !== "") {
        lines.push("", `Related topics: ${related}.`);
    }
    lines.push("", renderHelpState(snapshot), "");
    return lines.join("\n");
}
/** Escape the characters that a regular expression treats as syntax. */
function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
/**
 * Return true when the question contains the keyword.
 *
 * An ASCII keyword matches a whole word only. A keyword that holds a non-ASCII character
 * matches a substring, because Chinese text has no word separator.
 */
function matchesKeyword(question, keyword) {
    if (!/^[a-z0-9 ]+$/.test(keyword)) {
        return question.includes(keyword);
    }
    const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(keyword)}(?:[^a-z0-9]|$)`);
    return pattern.test(question);
}
/** Normalize a question for the keyword score. */
function normalizeQuestion(text) {
    return text.toLowerCase().replaceAll("_", " ").replace(/\s+/g, " ").trim();
}
/** Return the topics that match the question, best first. */
export function rankHelpTopics(question) {
    const normalized = normalizeQuestion(question);
    if (normalized === "") {
        return [];
    }
    const scored = HELP_TOPICS.map((topic) => {
        let score = 0;
        for (const keyword of topic.keywords) {
            if (matchesKeyword(normalized, keyword)) {
                score += keyword.includes(" ") ? 3 : 2;
            }
        }
        if (matchesKeyword(normalized, topic.id)) {
            score += 1;
        }
        return { topic, score };
    });
    const best = scored.reduce((top, item) => Math.max(top, item.score), 0);
    if (best === 0) {
        return [];
    }
    const floor = Math.max(2, best * 0.6);
    return scored
        .filter((item) => item.score > 0 && item.score >= floor)
        .sort((left, right) => right.score - left.score)
        .slice(0, 2)
        .map((item) => item.topic);
}
/**
 * Answer one help command input.
 *
 * The input holds optional question words. No word, `?`, or `help` prints the topic list.
 * A question word that matches no topic prints the topic list with a short note.
 */
export function answerHelpQuestion(rawInput, snapshot) {
    const { words } = splitFlags(splitArguments(rawInput));
    const question = words.join(" ").trim();
    if (question === "" || question === "?" || normalizeQuestion(question) === "help") {
        return renderHelpIndex(snapshot);
    }
    const direct = findHelpTopic(question);
    if (direct !== undefined) {
        return renderHelpTopic(direct, snapshot);
    }
    const topics = rankHelpTopics(question);
    if (topics.length === 0) {
        return renderHelpIndex(snapshot, `No topic matches "${question}". The list below holds every topic.`);
    }
    return topics.map((topic) => renderHelpTopic(topic, snapshot)).join("\n");
}
/** The short usage line of the help command. */
export const HELP_COMMAND_USAGE = "Usage: `/paperloop_help [<question> ... | <topic_id>]`. No argument prints every topic.";
/** The short usage line of the factory-reset command. */
export const CLEAR_APPDATA_COMMAND_USAGE = "Usage: `/paperloop_clear_appdata [--yes]`. No option prints what a reset would delete.";
