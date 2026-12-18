# 评测与复现 / Evaluations

[MindMem](../README.md) · [中文首页](../README.zh-CN.md) · [CI](../.github/workflows/ci.yml)

<a id="setup"></a>
## 一起测试 / Test from the project root

在主仓库根目录使用 Node.js 24 和 CPython 3.12。安装根目录依赖后，产品测试和评测回归随同一条命令运行。离线检查无需 Mem0 SDK、模型服务或密钥。插件包不包含本目录。

Use Node.js 24 and CPython 3.12 at the project root. The product and benchmark tests run together against the current checkout. Offline checks need no Mem0 SDK, model service or credentials. The plugin package excludes this directory.

```sh
npm ci
npm test
```

用 `npm test -- benchmarks/tests` 单独运行评测回归。安装 Bash、shasum 和 Python 3.12 后，运行 `npm run benchmark:verify` 核对公开结果、校验和与评分脚本。macOS 还会运行四组 Python 沙箱回归。可通过 `MINDMEM_TEST_PYTHON` 指定解释器路径。

Use `npm test -- benchmarks/tests` for benchmark regressions alone. With Bash, shasum and Python 3.12 installed, run `npm run benchmark:verify` to check published results, checksums and scoring. On macOS it also runs four Python sandbox suites. Set `MINDMEM_TEST_PYTHON` to select a Python executable.

历史记录的版本键保留 `research/` 前缀。当前文件在 `benchmarks/`，重新采样旧版本时请使用[归档快照](#archive)。

Published version keys keep the original `research/` prefix. The current files live in `benchmarks/`. Use the [archived snapshot](#archive) to rerun a historical version.

## 代码修复与复用 / Repair and reuse

[最近一次修复评测及离线复核命令](fidelity/repair/reconsider/README.md)覆盖 16 个开源项目、四组各 96 次修复。结果属于冻结采样版。保留的旧题单用于排除重复项目。部分历史结果供迁移实验选取先前案例，回归测试也会导入此目录中的评分和检索代码。

The [latest study and offline checks](fidelity/repair/reconsider/README.md) cover 16 projects and 96 repairs per arm. Scores refer to the frozen sampling version. The remaining fixtures support project exclusion, transfer inputs, scoring and regression tests.

<a id="archive"></a>
## 历史归档 / Archive

[历次报告](https://github.com/xu91102/dsh-mindmem/blob/15ebb2246182777e84ae58d27fa7aeeac490410f/README.zh-CN.md#comparison) · [Previous comparisons](https://github.com/xu91102/dsh-mindmem/blob/15ebb2246182777e84ae58d27fa7aeeac490410f/README.md#comparison) · [完整题目、代码与结果 / Full snapshot](https://github.com/xu91102/dsh-mindmem/tree/15ebb2246182777e84ae58d27fa7aeeac490410f/research)

该提交属于产品仓库。下面的命令在新的临时目录中下载该提交，导出包含评测脚本的完整副本。

Fetch the original product commit into a temporary directory and export a complete snapshot. Follow the instructions in that copy.

```bash
set -eo pipefail
archive="$(mktemp -d)"
snapshot="$archive/work"
mkdir "$snapshot"
git init --bare --quiet "$archive/source.git"
revision=15ebb2246182777e84ae58d27fa7aeeac490410f
git -C "$archive/source.git" fetch --depth=1 --no-tags https://github.com/xu91102/dsh-mindmem.git "$revision"
git -C "$archive/source.git" archive "$revision" | tar -xf - -C "$snapshot"
cd "$snapshot"
npm ci
```

## V38 · MindMem 与 Mem0 OSS 3.3.1

[盲测报告 / Study](v38/README.md) · [实测汇总 / Results](v38/summary.json) · [复现步骤 / Reproduction](v38/README.md#reproduction)

两套系统使用 WorkBuddy DeepSeek V4.1 Flash，分别在空库中处理相同的 600 条中英文合成消息。评测覆盖普通长期陈述、主动记忆请求和临时例外，各 200 条。

Both systems processed the same 600 synthetic messages with WorkBuddy DeepSeek V4.1 Flash, starting each message with an empty store. The study covers 200 ordinary statements, 200 explicit memory requests and 200 temporary exceptions.

| 任务 / Task | 入口 / Entry point |
|---|---|
| 生成消息并运行两套系统 / Generate messages and run both systems | [extract.sh](v38/extract.sh) |
| 从本地记录复算 / Rescore a completed run | [score-intent.ts](v38/score-intent.ts) |
| 核对逐题命中和输入指纹 / Verify paired results and the input fingerprint | [paired.ts](v38/paired.ts) |

原始消息、模型输出和用量账本保存在仓库外。在线复跑会消耗模型额度。

Keep messages, model replies and usage ledgers outside the repository. Live runs consume model quota.
