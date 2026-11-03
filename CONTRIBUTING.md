# 贡献说明（dsh-plugin-template）

本模板是 [dsh-plugins](https://github.com/ZhijiangTang/dsh-plugins) hub 的一部分。该 hub **只保存共享知识，不含插件代码**；每个插件 = 独立 git 仓库（clone 进 hub 的 `plugins/` 目录，打 `dsh-plugin` topic，npm bundle 分发）。

## 与 dsh-plugins hub 的关系

- 本仓库 `dsh-plugin-template` 是**模板**，不是可安装插件：`package.json` 里 `private: true`，keywords 是 `dsh-plugin-template`（不是 `dsh-plugin`）。
- 用 `bash scripts/scaffold.sh <新包名>` 脚手架出真实插件（自动删 `private`、把 keywords 改成 `dsh-plugin`）。
- hub 的共享知识在 `../notes/plugin-development.md`（开发前必读）与 `../reference/`。
- 发布前在 hub 根目录跑一致性检查（见下）。

## batch-check 用法

hub 根目录的 `scripts/batch-check.sh` 对 `plugins/dsh-*/` 做批量检查：

```sh
# 在 dsh-plugins 根目录
scripts/batch-check.sh
```

检查项：
1. 五件套齐（package.json / index.js / cordis.patch.yml / README.md / LICENSE）
2. manifest 合规（name 匹配目录名、`type: module`、`dsh.bundle.patch`、`dsh-plugin` keyword）
3. 工具名跨包唯一、不撞内置名
4. 依赖纯 JS（无原生依赖）

> 注意：本模板（`private: true`、keyword 为 `dsh-plugin-template`）**会**被 batch-check 扫到（脚本 glob `dsh-*/`），并因缺 `dsh-plugin` keyword 被标记为不合规——这是模板有意为之，真实插件不受影响。如需让 batch-check 忽略模板，在脚本顶部 `for d in "$PLUGINS_DIR"/dsh-*/` 的过滤里排除 `dsh-plugin-template`。
