# 评测与复现 / Evaluations

## 代码修复与复用 / Repair and reuse

[最近一次修复评测及离线复核命令](fidelity/repair/reconsider/README.md)覆盖 16 个开源项目、四组各 96 次修复。结果属于冻结采样版。保留的旧题单用于排除重复项目。部分历史结果供迁移实验选取先前案例，回归测试也会导入此目录中的评分和检索代码。

The [latest study and offline checks](fidelity/repair/reconsider/README.md) cover 16 projects and 96 repairs per arm. Scores refer to the frozen sampling version. The remaining fixtures support project exclusion, transfer inputs, scoring and regression tests.

## 历史归档 / Archive

[历次报告](https://github.com/xu91102/dsh-mindmem/blob/15ebb2246182777e84ae58d27fa7aeeac490410f/README.zh-CN.md#comparison) · [Previous comparisons](https://github.com/xu91102/dsh-mindmem/blob/15ebb2246182777e84ae58d27fa7aeeac490410f/README.md#comparison) · [完整题目、代码与结果 / Full snapshot](https://github.com/xu91102/dsh-mindmem/tree/15ebb2246182777e84ae58d27fa7aeeac490410f/research)

在包含该提交的克隆中，将旧版导出到新的临时目录，按该版本的说明复核。此操作保留当前工作区和本地记忆。

In a clone containing the pinned commit, export the matching sources, scripts and results into a fresh directory. Use the instructions in that copy. The current checkout and user notes stay untouched.

```sh
snapshot="$(mktemp -d)"
git archive 15ebb2246182777e84ae58d27fa7aeeac490410f | tar -xf - -C "$snapshot"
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
