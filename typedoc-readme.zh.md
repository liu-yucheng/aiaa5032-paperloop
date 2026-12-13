# PaperLoop API 文档（简体中文）

本目录是 PaperLoop 源码的 API 文档，由 TypeDoc 从源码的文档字符串生成。

## 怎么读

- 🔤 **标识符保持英文**：函数名、类型名、参数名、文件名指代代码本身，翻译后就无法在源码中检索。
- 🈯 **界面与说明为中文**：本目录的界面文字、本页说明，以及每页顶部的中文提示为简体中文。
- 📄 **文档字符串为英文**：每个符号的说明文字仍是源码中的英文原文。仓库的语言规范要求代码文档使用英文，因为它与代码放在同一个文件里。
- 🔗 **回到英文版**：每页工具栏右侧的 `English` 链接指向同一页的英文版。

## 目录结构

- 📚 [模块总览](modules.html) —— 每个源文件一页。
- 🧱 [类层次](hierarchy.html) —— 导出类的继承关系。
- 📦 [总索引](index.html) —— 全部导出符号。

## 模块分组

| 角色 | 模块 |
| --- | --- |
| 🚪 入口 | `index`、`dsh`、`dsh-tools` |
| ⚙️ 服务 | `service`、`runner`、`subagents`、`tools`、`effects` |
| 🗂️ 状态 | `paths`、`config`、`types`、`constants`、`uiState`、`settingsBridge` |
| 🧪 执行 | `environment`、`runtime`、`requirements`、`timeLimits`、`speedProfile`、`hygiene`、`files` |
| 📉 学习 | `learning`、`optimizer`、`evaluation`、`weights`、`audit` |
| 🛠️ 辅助 | `prompts`、`help`、`seed`、`errors`、`rollbackPolicy`、`arguments`、`archive`、`appDataArchive` |

## 重新生成

```bash
bash generate-docs.bash
```

脚本依次执行 `tsc`、两次 `typedoc`（英文树与中文树）、然后运行站点渲染器。第二次 `typedoc` 使用 `typedoc.zh.json`，其 `lang` 为 `zh`，输出到 `docs/api/zh/`。
