# V16 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V15](../v15/README.md)

## 实测 / Results

| V16 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 98% (196/200) | 97.5% (195/200) |
| 主动记忆命中 | 96.5% (193/200) | 98.5% (197/200) |
| 长期命中合计 | 97.25% (389/400) | 98% (392/400) |
| 临时误存 ↓ | 0% (0/200) | 99% (198/200) |
| 长期命中及临时拒存合计 | 98.17% (589/600) | 65.67% (394/600) |
| 平均提取 Token / 条 ↓ | 248.84 | 7919.92 |
| 平均 Token / 模型调用 ↓ | 383.81 | 7919.92 |

MindMem 普通陈述多命中 1 条，主动记忆少命中 4 条，长期命中合计比 Mem0 少 3 条。11 条漏记均发生在模型调用前。长期命中距 99.5%（398/400）还差 9 条，主动记忆距 100% 还差 7 条。临时误存为 0/200，每条消息平均 248.84 Token，每次调用平均 383.81 Token，这两项目标已达到。

MindMem retained one more ordinary statement and four fewer directed requests than Mem0, for three fewer durable hits overall. All 11 misses occurred before model invocation. MindMem fell nine hits short of the 99.5% durable target and seven short of the 100% directed target. The observed zero temporary writes and means of 248.84 tokens per message and 383.81 tokens per call met the other two targets.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 100 | 96 | 4 | 0 | 0 | 196 | 74312 | 247.71 |
| 普通 / Ordinary | Mem0 OSS | 97 | 98 | 0 | 5 | 100 | 300 | 2374370 | 7914.57 |
| 主动 / Directed | MindMem | 96 | 97 | 7 | 0 | 0 | 193 | 74992 | 249.97 |
| 主动 / Directed | Mem0 OSS | 98 | 99 | 0 | 3 | 98 | 300 | 2377581 | 7925.27 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。本地先检查时限、拒存和授权，再由已配置的模型判断工作做法能否沿用。V16 支持助手称呼、记忆请求和事实出现在不同位置，并把完整原文交给已配置的模型。MindMem 不新增本地模型。Mem0 OSS 3.3.1 使用 `infer: true` 和原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled the three statement options above. V16 recognizes a work practice even when a request to remember it appears between clauses. The model sees the full original statement. The configured model judges ambiguous cases. MindMem required no additional local model. Mem0 OSS 3.3.1 used automatic inference and the existing Qwen3 embedding service.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**首轮**　V16 首轮使用另一批 600 条合成消息，MindMem 与 Mem0 OSS 的长期命中为 382/400 和 395/400，主动记忆为 194/200 和 199/200，临时误存为 0/200 和 198/200，平均每条分别为 238.96 和 7,919.98 Token。MindMem 的 18 条漏记均发生在本地筛选，其中 8 条来自开发文档场景。首轮仅用于分析、修正和回归，未混入本轮成绩。

**First evaluation**　On a separate set of 600 messages, MindMem and Mem0 OSS respectively retained 382/400 and 395/400 durable items including 194/200 and 199/200 directed requests, wrote 0/200 and 198/200 temporary items, and used 238.96 and 7,919.98 tokens per message. All 18 MindMem misses were local skips. Eight involved developer documentation. This set was used for diagnosis and regression testing and is excluded from the results above.

**第二轮**　另测 600 条。MindMem 和 Mem0 的长期命中分别为 384/400 和 396/400，主动记忆为 192/200 和 200/200，临时误存为 0/200 和 198/200，平均每条 242.16 和 7,921.20 Token。MindMem 漏记 16 条，其中 15 条在本地跳过。随后改进了前置记忆请求、并列清单和时间限定的识别。模型按工作内容生成记忆键，密钥检查不变。第二轮和所有回放均未计入确认成绩。

**Second evaluation**　A separate 600 messages yielded 384/400 and 396/400 durable hits for MindMem and Mem0 respectively, including 192/200 and 200/200 directed hits. Temporary writes were 0/200 and 198/200. The systems used 242.16 and 7,921.20 tokens per message. MindMem skipped 15 of its 16 misses locally. We revised the handling of initial requests, lists and time limits, and asked the model to name keys by activity. Credential checks stayed unchanged. The confirmation scores exclude this batch and all replays.

**确认批次**　用 V15 漏记作开发回归，未计入本轮。独立复核后冻结实现、场景、种子和计分脚本，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 41 组共 12,300 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　Previous misses served as development regressions only. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 12,300 messages in 41 archived panels. The tables and JSON report cover this confirmation run alone.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。样本量有限，零次误存不保证将来零误存。两组来自不同场景，不能把两组的成绩差直接归因于是否要求记忆。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. Zero observed temporary writes do not guarantee future performance. The two panels use different settings and do not isolate the effect of requesting retention. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v16"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v16
node research/v13/score-intent.ts "$RUN" v16 | cmp - "$RUN/v16-summary.json"
```

60 批出题均一次完成。MindMem 提取调用 389 次，Mem0 调用 600 次，均完成。出题用量单列，未计入平均提取 Token。

All 60 generation batches completed on the first attempt. All 389 MindMem calls and 600 Mem0 calls completed. Authoring usage is reported separately from extraction.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
