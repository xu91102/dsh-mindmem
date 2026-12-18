# PR #9 · 真实模型提取评测 / Live extraction evaluation

2026-12-15 · [汇总与配对 / Aggregates and pairs](pr9.json) · [复现 / Reproduction](README.md#reproduction)

| 指标 / Metric | MindMem 首轮 / Initial | MindMem 复测 / Recheck | Mem0 默认 / Default | Mem0 仅长期 / Custom |
|---|---:|---:|---:|---:|
| 普通 / Ordinary | 171/200 | 190/200 | 187/200 | 179/200 |
| 主动 / Explicit | 188/200 | 186/200 | 198/200 | 196/200 |
| 长期 / Durable | 359/400 | 376/400 | 385/400 | 375/400 |
| 临时写入 / Temporary writes | 0/200 | 0/200 | 198/200 | 0/200 |
| 平均提取 Token / Tokens per input | 328.12 | 402.23 | 7,920.45 | 7,962.59 |
| 缓存输入总量 / Total cached input | 1,408 | 53,632 | 4,369,920 | 4,508,288 |

用 WorkBuddy DeepSeek V4.1 Flash 新生成 600 条中英文合成消息。出题完成 60 次，有 1 次未完成后重试。每列都在同一批输入上完成 600 次真实提取，输入摘要、分组、模型与用量账本通过校验。MindMem 开启 `autoExtract`，DSH 主回复固定为确认，另开会话执行 `memory list`。Mem0 OSS 3.3.1 使用本地 Qwen3 嵌入和 SDK 的 `add(infer: true)`、`getAll`，自定义组额外传入[长期保留指令](requests.ts)。每题从空库开始。出题和嵌入不计入提取，提取 Token 包含缓存输入，不能换算成相同比例的费用节省。

每题同一条记录读回工具名和流程编号才算长期命中。临时信息只要有写入就计数。Mem0 默认策略允许存临时信息。首轮后调整了对普通工作流程、撤回与期限的提示，复用原题重跑 MindMem，沿用两组 Mem0 结果。复测与长期策略 Mem0 共同命中 354 条，仅 MindMem 命中 22 条，仅 Mem0 命中 21 条，均漏记 3 条。复测不是独立盲测，差一条不足以证明领先。明确要求记忆时 MindMem 仍落后 10 条。

Each column used the same 600 synthetic messages with WorkBuddy DeepSeek V4.1 Flash and fresh stores. Generation completed 60 requests with one incomplete attempt retried. All 2,400 live extraction calls matched their input hashes, groups, model and usage ledgers. MindMem enabled `autoExtract`, scripted the main reply and read back verified quotes in a new DSH session. Mem0 OSS 3.3.1 used local Qwen3 embeddings, SDK inference and readback. The custom arm supplied [durable-only instructions](requests.ts). Token counts include cached input and exclude authoring and embedding. Billing depends on cache prices.

Scoring requires both identifiers in one record and counts any temporary write. Mem0 defaults allow temporary facts. After reviewing initial results we clarified routine work, cancellation and expiry in the MindMem prompt, repeated only MindMem on the same inputs and reused both Mem0 runs. This limits generalization. Against custom Mem0, both retained 354 durable messages, MindMem alone 22, Mem0 alone 21 and neither 3. The one-message difference gives no evidence of superiority. MindMem missed ten more explicit requests.

复测后另修复了凭据过滤、旧记录保护和混合问句。最终代码用固定提议离线核对了同一批 600 条消息，均进入同一空库提取路径并原样读回。表内使用修复前的在线复测得分。另用真实模型验证了四条带问句的合成消息，两条仅保留长期规则原文，两条临时请求均跳过。这四条不计入上表。

After the recheck, we tightened credential filtering, protected legacy entries and handled mixed questions. An offline pass with a fixed proposal verified that all 600 inputs still reached the same empty-store path and round-tripped exactly. The table retains the online recheck scores. Four separate live question cases stored only the durable clause twice and skipped both temporary requests.

本评测仅衡量单轮提取和读回，不能证明语义完整性、多轮召回、任务完成质量或延迟。原始输入和用量记录留在仓库外。

The study measures single-turn extraction and readback only. Semantic completeness, multi-turn retrieval, task success and latency remain unmeasured. Raw inputs and receipts stay outside the repository.
