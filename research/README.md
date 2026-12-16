# V38 · MindMem 与 Mem0 OSS 3.3.1

[补丁复查与适用条件 / Patch verification history](fidelity/repair/trust/README.md) · [按需读码与失败诊断 / Model-directed inspection](fidelity/repair/context/README.md) · [失败学习与补丁纠错 / Failure recovery](fidelity/repair/recovery/README.md) · [16 个新项目的补丁复用 / Patch reuse](fidelity/repair/patches/README.md) · [14 个开源项目的缺陷修复 / Python repairs](fidelity/repair/README.md) · [12 个开源项目 / Upstream pytest study](fidelity/oss/README.md) · [PR #10 任务复用 / Task reuse](fidelity/README.md) · [PR #9 三组对照 / Three-arm comparison](v38/pr9.md) · 以下为历史 V38 数据 / Historical V38 results below.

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
