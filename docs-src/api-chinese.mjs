/**
 * The Chinese notes that the API documentation site adds to every TypeDoc page.
 *
 * A TypeDoc page keeps the source identifier, the signature, and the English docstring, because each
 * one names code. This module states one Chinese sentence for the page, so a Chinese reader can
 * decide whether the page is the one to read.
 */

/** One short Chinese statement for each module. */
export const moduleNotes = {
  arguments: "解析一条斜杠命令的参数，并报告缺项。",
  audit: "复算一次会话的分数，并写出 scores.json 与 scores.md。",
  config: "读取、校正、写入配置，并处理配置版本。",
  constants: "插件名、版本、目录名、阶段、任务、默认值与全部提示词片段。",
  "dsh-tools": "宿主提供的工具类型的声明文件。",
  dsh: "宿主 SDK 的类型声明，说明子智能体、设置、命令、网页服务的接口。",
  effects: "从记录中提取指标，并给出回滚与验证的判据。",
  environment: "准备共享运行时、共享缓存与临时根，并检查写入边界。",
  errors: "插件唯一的错误类型与错误码。",
  evaluation: "校验 evals.json 的结构，并核对它与 evals.md 是否一致。",
  files: "检查报告页面、资产与产物，并计算渲染率与资产有效率。",
  help: "生成帮助页面与帮助快照。",
  hygiene: "找出临时文件与目录，并在保留根之外删除它们。",
  index: "插件的入口：配置模式、命令注册与服务挂载。",
  learning: "把一次读数变成学习记录：能力向量、配对、收缩、噪声底与结论。",
  optimizer: "计算损失、写出 loss.json、读取反馈与检查点。",
  paths: "定义一个论文工作区的全部路径，并保证每个路径都在允许的根内。",
  prompts: "按阶段拼装提示词，含路径、控制量、时限事件与修复说明。",
  requirements: "声明每个阶段必须产出的文件。",
  rollbackPolicy: "定义验证回滚的连续次数范围与设置键。",
  runner: "运行一次前进或反向传递：阶段循环、时限预算、重试、修复与恢复。",
  runtime: "准备 <pws>/runtime/：清单、环境目录、三个激活脚本与 runtime.json。",
  seed: "生成默认的应用数据目录。",
  service: "插件的主服务：命令、工具、会话状态、记录、回滚与结果页面。",
  settingsBridge: "在宿主设置页与插件配置之间传递字段。",
  speedProfile: "把网络时延与推理速度换成时限系数，并从已用时间中扣除准备时间。",
  subagents: "定义五个子智能体的身份、阶段归属与启动规格。",
  timeLimits: "解析阶段时限、优先级、上下界、硬时限与准备时间额度。",
  tools: "注册插件工具：前进、验证、测试、反向、反馈、帮助与清理。",
  types: "插件全部共享类型的唯一来源。",
  uiState: "维护进度页的状态快照，并按固定间隔刷新。",
  weights: "定义五个维度的权重、最弱维度权重与一次权重的最大步长。",
};

/** One short Chinese statement for the three exported classes. */
export const classNotes = {
  "errors.PaperLoopError": "插件唯一的错误类型。错误码说明失败属于哪一类。",
  "runner.PaperLoopRunner": "一个会话的执行器：按阶段运行、计时、重试与恢复。",
  "service.PaperLoopService": "插件的主服务对象，持有命令、工具与全部会话状态。",
};

/** The Chinese name of each page kind. */
export const kindLabels = {
  classes: "类",
  functions: "函数",
  hierarchy: "类层次",
  index: "总览",
  interfaces: "接口",
  modules: "模块",
  types: "类型别名",
  variables: "常量",
};

/** The sentence that states why the identifiers stay in English. */
export const identifierNote =
  "代码标识符、签名与参数名保持英文，因为它们指代代码本身；本页的中文说明用于判断这一页是否要读。";

/**
 * Return the Chinese note of one TypeDoc page.
 *
 * @param {string} pagePath Path relative to the TypeDoc output root, for example
 *   `modules/learning.html` or `interfaces/types.LearningRecord.html`.
 * @returns {{kind: string, note: string}} The Chinese kind and the Chinese note.
 */
export function pageNote(pagePath) {
  const parts = pagePath.split("/");
  const kind = parts.length > 1 ? parts[0].replace(/\.html$/u, "") : "index";
  const file = parts[parts.length - 1].replace(/\.html$/u, "");
  const stem = file.includes(".") ? file.slice(0, file.indexOf(".")) : file;

  if (kind === "classes" && classNotes[file] !== undefined) {
    return { kind: kindLabels[kind], note: classNotes[file] };
  }
  if (kind === "modules" && moduleNotes[stem] !== undefined) {
    return { kind: kindLabels[kind], note: moduleNotes[stem] };
  }
  if (moduleNotes[stem] !== undefined) {
    return { kind: kindLabels[kind] ?? kind, note: `${kindLabels[kind] ?? kind}，属于模块 ${stem}。${moduleNotes[stem]}` };
  }
  if (kind === "hierarchy") {
    return { kind: kindLabels[kind], note: "导出类的继承关系。" };
  }
  return { kind: kindLabels[kind] ?? kind, note: "本页由 TypeDoc 生成，内容取自源码的文档字符串。" };
}
