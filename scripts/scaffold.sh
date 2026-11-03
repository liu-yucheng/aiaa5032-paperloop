#!/usr/bin/env bash
# scaffold.sh —— 从 dsh-plugin-template 脚手架出一个新的 DSH 工具插件。
# 用法: bash scripts/scaffold.sh <新包名>   （如: bash scripts/scaffold.sh dsh-mytool）
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "用法: bash scripts/scaffold.sh <新包名>" >&2
  echo "示例: bash scripts/scaffold.sh dsh-mytool" >&2
  exit 1
fi

NEWNAME="$1"

# 包名合法性：npm 包名规则（小写、无空格/大写；允许 - . _，但不能以 . 或 _ 开头）。
if ! printf '%s' "$NEWNAME" | grep -Eq '^[a-z][a-z0-9._-]*$'; then
  echo "错误: 包名 '$NEWNAME' 不合法（须匹配 ^[a-z][a-z0-9._-]*$）" >&2
  exit 1
fi

TEMPLATE_DIR="$(cd "$(dirname "$0")/.." && pwd)"   # 模板根目录 plugins/dsh-plugin-template
HUB_DIR="$(cd "$TEMPLATE_DIR/.." && pwd)"          # plugins/ 目录
DEST="$HUB_DIR/$NEWNAME"

if [ -e "$DEST" ]; then
  echo "错误: 目标目录已存在: $DEST" >&2
  exit 1
fi

BASE="${NEWNAME#dsh-}"   # 去掉 dsh- 前缀
TOOLNAME="${BASE//-/_}"  # 工具名 snake_case（dsh-mytool → mytool；dsh-template-demo → template_demo）
ID="$BASE"               # cordis.patch.yml 的稳定 id（允许连字符）

echo "== 脚手架 dsh-plugin-template -> $NEWNAME =="
echo "    目标目录: $DEST"
echo "    工具名:   $TOOLNAME"
echo "    patch id: $ID"

# 复制模板运行时文件（不含本脚手架与 hub 专属的 CONTRIBUTING.md）
mkdir -p "$DEST"
for f in package.json index.js cordis.patch.yml README.md LICENSE .gitignore; do
  cp "$TEMPLATE_DIR/$f" "$DEST/$f"
done

# 占位符替换（用 Python 处理中文/<> 占位符，避免 sed 转义坑）
python3 - "$DEST" "$NEWNAME" "$TOOLNAME" "$ID" <<'PY'
import json, pathlib, sys

dest, newname, toolname, ident = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
d = pathlib.Path(dest)
repls = [
    ("dsh-plugin-template", newname),  # 包名 + 插件名 + 日志前缀
    ("hello_world", toolname),         # 工具名（定义处 + 自检处）
    ("<你的包名>", newname),            # cordis.patch.yml 的 name
    ("<id>", ident),                    # cordis.patch.yml 的 id
]
for name in ("package.json", "index.js", "cordis.patch.yml", "README.md", "LICENSE", ".gitignore"):
    p = d / name
    txt = p.read_text()
    for a, b in repls:
        txt = txt.replace(a, b)
    p.write_text(txt)

# package.json 结构化修正：删 private（要发布）、keywords 换成 dsh-plugin
pj = d / "package.json"
m = json.loads(pj.read_text())
m.pop("private", None)
m["keywords"] = ["dsh-plugin", newname]
pj.write_text(json.dumps(m, indent=2, ensure_ascii=False) + "\n")
PY

echo ""
echo "== 已生成 $NEWNAME =="
echo "后续步骤："
echo ""
echo "1) 验证配方（在 dsh-plugins 工作区根目录执行）："
echo ""
echo "   export DSH_HOME=\"\$PWD/.dsh-test\""
echo "   export PATH=\"\$PWD/.tools:\$PATH\""
echo ""
echo "   # file: 安装（自动初始化 px-tdemo profile，仅含 base）"
echo "   dsh plugin --profile px-tdemo add file:./plugins/$NEWNAME"
echo ""
echo "   # web-app 补丁：把 in-box bundle web-app 加进 bundles（web 组合 = base + web-app）。"
echo "   # 勿用 'dsh plugin add @deepseek-ai/dsh-web-app'（in-box bundle 不该当依赖装，且"
echo "   # pnpm minimumReleaseAge 会解析到坏掉的旧版 0.0.1-rc.1，实测 404）。"
echo "   node -e 'const fs=require(\"fs\");const p=\".dsh-test/profiles/px-tdemo/package.json\";const m=JSON.parse(fs.readFileSync(p));const b=m.dsh.profile.bundles;if(!b.includes(\"@deepseek-ai/dsh-web-app\"))b.splice(1,0,\"@deepseek-ai/dsh-web-app\");fs.writeFileSync(p,JSON.stringify(m,null,2)+\"\\n\")'"
echo ""
echo "   # boot 并抓自检行"
echo "   dsh --profile px-tdemo --port 0 2>&1 | grep -m1 'self-test ok'"
echo ""
echo "   确认自检通过后清理："
echo "   rm -rf plugins/$NEWNAME .dsh-test/profiles/px-tdemo"
echo ""
echo "2) 发布（在 plugins/$NEWNAME 目录内）："
echo ""
echo "   cd plugins/$NEWNAME && pnpm publish"
echo ""
echo "3) 建 GitHub 仓库并打 topic："
echo ""
echo "   gh repo create ZhijiangTang/$NEWNAME --public --push"
echo "   gh api repos/ZhijiangTang/$NEWNAME/topics -f names[]=dsh-plugin"
echo ""
echo "   用户安装：dsh plugin --profile <name> add $NEWNAME"
