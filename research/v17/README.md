# V17 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V16](../v16/README.md)

## 实测 / Results

| V17 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 98% (196/200) | 96% (192/200) |
| 主动记忆命中 | 98% (196/200) | 99.5% (199/200) |
| 长期命中合计 | 98% (392/400) | 97.75% (391/400) |
| 临时误存 ↓ | 0% (0/200) | 97% (194/200) |
| 长期命中及临时拒存合计 | 98.67% (592/600) | 66.17% (397/600) |
| 平均提取 Token / 条 ↓ | 250.15 | 7917.58 |
| 平均 Token / 模型调用 ↓ | 382.88 | 7917.58 |

MindMem 长期命中 392/400，比 Mem0 多 1 条。逐条配对，9 条仅 MindMem 命中，8 条仅 Mem0 命中。主动记忆少命中 3 条。8 条漏记均发生在模型调用前，距 99.5% 长期命中还差 6 条，距主动记忆全中还差 4 条。临时误存为 0/200，平均每条 250.15 Token，每次调用 382.88 Token。

MindMem recorded 392 of 400 durable facts, one more than Mem0. Nine were unique to MindMem and eight to Mem0. MindMem captured three fewer explicit requests. All eight misses occurred before a model call. The study fell six hits short of 99.5% durable recall and four short of full coverage of explicit requests. MindMem wrote no temporary records in 200 trials and averaged 250.15 tokens per message and 382.88 per call.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 99 | 97 | 4 | 0 | 0 | 196 | 74219 | 247.40 |
| 普通 / Ordinary | Mem0 OSS | 93 | 99 | 0 | 8 | 100 | 300 | 2373782 | 7912.61 |
| 主动 / Directed | MindMem | 99 | 97 | 4 | 0 | 0 | 196 | 75871 | 252.90 |
| 主动 / Directed | Mem0 OSS | 99 | 100 | 0 | 1 | 94 | 300 | 2376764 | 7922.55 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。本地先检查时限、拒存和授权，再由已配置的模型判断工作做法能否沿用。V17 区分工作中的临时物品和临时操作，识别请求中的记忆对象和会话期限。模型根据完整原文决定是否写入。MindMem 不新增本地模型。Mem0 OSS 3.3.1 使用 `infer: true` 和原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled the three statement options above. V17 separates temporary objects from temporary actions, and distinguishes the requested fact from the intended retention period. The model decides whether to store the original statement. MindMem required no additional local model. Mem0 OSS 3.3.1 used automatic inference and the existing Qwen3 embedding service.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V16 的漏记仅用于回归测试，未计入本轮。每组有两个软件领域、三个其他工作领域。独立复核后冻结实现、场景、种子和计分脚本，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 43 组共 12,900 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　V16 misses served as regression tests only. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 12,900 messages in 43 archived panels. The tables and JSON report cover this confirmation run alone.

在同一批 600 条输入上离线对照 V16 和 V17，两个版本选中的 392 条及其模型输入都相同。离线对照仅检查本地筛选，没有重跑 V16 的模型提取。此前各轮使用不同题目，不能把分数变化归因于这次代码改动。

An offline comparison used these 600 inputs with the V16 and V17 filters. They selected the same 392 messages and produced identical model prompts. We did not rerun V16 model extraction. Scores across different panels cannot establish an improvement from this patch.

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
export RUN="$(mktemp -d)/v17"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v17
node research/v13/score-intent.ts "$RUN" v17 | cmp - "$RUN/v17-summary.json"
```

60 批出题均一次完成。MindMem 提取调用 392 次，Mem0 调用 600 次，均完成。出题用量单列，未计入平均提取 Token。

All 60 generation batches completed on the first attempt. All 392 MindMem calls and 600 Mem0 calls completed. Authoring usage is reported separately from extraction.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
