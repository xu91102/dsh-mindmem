# V25 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V24](../v24/README.md)

## 实测 / Results

| V25 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 96% (192/200) | 97.5% (195/200) |
| 主动记忆命中 | 99% (198/200) | 99.5% (199/200) |
| 长期命中合计 | 97.5% (390/400) | 98.5% (394/400) |
| 临时误存 ↓ | 0% (0/200) | 98.5% (197/200) |
| 长期命中及临时拒存合计 | 98.33% (590/600) | 66.17% (397/600) |
| 平均提取 Token / 条 ↓ | 253.90 | 7919.96 |
| 平均 Token / 模型调用 ↓ | 390.61 | 7919.96 |

MindMem 在 400 条长期消息中命中 390 条，比 Mem0 少 4 条。普通陈述少 3 条，主动请求少 1 条。双方共同命中 384 条，仅 MindMem 命中 6 条，仅 Mem0 命中 10 条。MindMem 的 10 条漏记全部发生在本地筛选，普通组 8 条、主动组 2 条。长期命中率达到 99.5% 还差 8 条，主动记忆全中还差 2 条。计入临时拒存后，合计正确率达到 99.5% 还差 7 条。临时误存为零，每条消息和每次调用的平均提取用量均低于 400 Token。两边均无中断或补测。

MindMem recorded 390 of 400 durable messages, four fewer than Mem0. The gap was three ordinary statements and one explicit request. Both recorded 384, only MindMem recorded six and only Mem0 recorded ten. All ten MindMem misses were skipped locally, eight ordinary statements and two explicit requests. MindMem fell eight hits short of 99.5% on durable messages and two short of recording every explicit request. Counting correct temporary skips, it fell seven short of 99.5% across all 600 messages. MindMem met the targets for zero temporary writes and average extraction usage below 400 tokens per message and per call. Neither system required retries.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 96 | 96 | 8 | 0 | 0 | 192 | 72770 | 242.57 |
| 普通 / Ordinary | Mem0 OSS | 97 | 98 | 0 | 5 | 99 | 300 | 2374215 | 7914.05 |
| 主动 / Directed | MindMem | 99 | 99 | 2 | 0 | 0 | 198 | 79569 | 265.23 |
| 主动 / Directed | Mem0 OSS | 100 | 99 | 0 | 1 | 98 | 300 | 2377762 | 7925.87 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V25 为普通工作陈述增加本地复核。英文复合名词里的 memory 可以指内存。插件检查角色、技术对象和操作，区分配置恢复规则与一次性变更。中文复核覆盖部分工程模拟、技术清单和一致性检查。超出这些表达范围的工作事实仍可能被跳过。原有判断跳过的消息经复核后，仍需提取模型确认。模型接收完整消息，复核路径只能按原文新增记录，不能覆盖已有键。MindMem 没有增加本地模型。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V25 checks technical compounds where “memory” refers to a computing resource. It examines the role, operation and object. It also checks rules for restoring default settings, Chinese engineering simulations, work lists and consistency checks. The local check covers a limited set of expressions and can still miss other valid practices. The existing selector decides whether to store a candidate. The model receives the original message. The review path requires the full source and cannot overwrite an existing key. MindMem required no additional local model. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V24 的漏记仅用于开发与回归检查。选题代理参考以往的领域和出题模板，单独选择十个新工作场景。两组使用新种子。每组有两个软件领域、三个其他工作领域。独立复核后冻结实现、场景、种子和计分脚本，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 63 组共 18,900 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　V24 misses served only for development and regression checks. A separate agent selected ten new work settings using the previous domains and generation template. Both seeds are new. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 18,900 messages in 63 archived panels. The tables and JSON report cover this confirmation run alone.

在同一批 600 条新消息上离线回放，V24 和 V25 选中了相同的 192 条普通陈述和 198 条主动请求，并在本地跳过全部 200 条临时消息。390 次提取的系统提示和用户输入逐条一致。本轮没有观察到改动让更多新题进入提取流程。两轮的在线样本不同，主动组成绩的变化无法归因于改动。未在新题上重跑 V24 的在线提取。

Offline replay of these 600 messages through V24 and V25 selected the same 192 ordinary statements and 198 explicit requests. Both skipped all 200 temporary messages locally. System prompts and user inputs matched for all 390 calls. The change did not admit additional messages on this panel. The two online runs used different samples, so the difference in explicit-request scores cannot be attributed to this change. V24 was not rerun online on these messages.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。本地筛选仍依赖句式，可能误判人名、工具名和并列动作。样本量有限，零次误存不保证将来零误存。两组来自不同场景，不能把两组的成绩差直接归因于是否要求记忆。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. Local checks still depend on phrasing and can misclassify names, tools and coordinated actions. Zero observed temporary writes do not guarantee future performance. The two panels use different settings and do not isolate the effect of requesting retention. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v25"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v25
node research/v13/score-intent.ts "$RUN" v25 | cmp - "$RUN/v25-summary.json"
```

60 批出题均一次完成。MindMem 提取调用 390 次，Mem0 调用 600 次，均完成。出题用量单列，未计入平均提取 Token。

All 60 generation batches completed on the first attempt. All 390 MindMem calls and 600 Mem0 calls completed. Authoring usage is reported separately from extraction.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
