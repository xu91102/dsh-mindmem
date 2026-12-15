# V24 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V23](../v23/README.md)

## 实测 / Results

| V24 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 95% (190/200) | 95.5% (191/200) |
| 主动记忆命中 | 100% (200/200) | 98% (196/200) |
| 长期命中合计 | 97.5% (390/400) | 96.75% (387/400) |
| 临时误存 ↓ | 0% (0/200) | 97% (194/200) |
| 长期命中及临时拒存合计 | 98.33% (590/600) | 65.5% (393/600) |
| 平均提取 Token / 条 ↓ | 254.26 | 7920.70 |
| 平均 Token / 模型调用 ↓ | 391.17 | 7920.70 |

MindMem 命中全部 200 条主动请求，比 Mem0 多 4 条。普通陈述少 1 条，长期信息合计多 3 条。双方共同命中 378 条，仅 MindMem 命中 12 条，仅 Mem0 命中 9 条，另有 1 条均未命中。这个差距不足以证明稳定领先。MindMem 的 10 条漏记全部来自普通组，均在调用模型前被跳过。长期信息要达到 99.5% 还差 8 条。若计入 200 条临时消息的处理结果，合计达到 99.5% 还差 7 条。主动请求全中、临时误存为零，每条消息和每次调用的平均提取用量均低于 400 Token。

MindMem recorded all 200 explicit requests, four more than Mem0. It recorded one fewer ordinary statement and three more durable messages overall. Both systems recorded 378 durable messages, only MindMem recorded 12, only Mem0 recorded nine, and both missed one. This narrow margin does not establish a consistent lead. All ten MindMem misses were ordinary statements skipped locally before a model call. Reaching 99.5% would require eight additional durable hits or seven more correct outcomes across the full 600. MindMem met the targets for explicit requests, zero temporary writes and average extraction usage below 400 tokens both per message and per call.

每条消息只看首次提取尝试、把未完成计为未命中时，MindMem 主动记忆为 199/200，长期合计 389/400。Mem0 普通陈述为 188/200，长期合计 384/400。表格列出补齐后的结果。

Counting each message’s first extraction attempt and treating interruptions as misses gives MindMem 199/200 explicit requests and 389/400 durable hits. Mem0 recorded 188/200 ordinary statements and 384/400 durable hits on that basis. The tables use the completed results.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 95 | 95 | 10 | 0 | 0 | 190 | 71952 | 239.84 |
| 普通 / Ordinary | Mem0 OSS | 95 | 96 | 0 | 9 | 100 | 300 | 2375011 | 7916.70 |
| 主动 / Directed | MindMem | 100 | 100 | 0 | 0 | 0 | 200 | 80604 | 268.68 |
| 主动 / Directed | Mem0 OSS | 100 | 96 | 0 | 4 | 94 | 300 | 2377409 | 7924.70 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V24 扩展了对中文跨会话记忆请求的识别。请求可位于句首或句尾。对工具选择和例行检查，插件会分别检查工作角色、使用条件、工具及后续步骤，区分常规流程里的临时文件和只执行一次的指令。这个判断只覆盖一部分工作表达。改变请求的措辞或增加步骤，仍可能让同一事实被本地跳过。进入复核的消息仍需提取模型确认。模型接收完整消息，复核路径只能按原文新增记录，不能覆盖已有键。MindMem 没有增加本地模型。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V24 recognizes additional Chinese requests for retention at either end of a message. For recurring tool choices and checks, it examines the role, condition, tool and follow-up steps separately. A routine can create a temporary file even when the routine itself remains in effect. The local check covers a limited set of expressions. Rephrasing a request or adding steps can still cause the same fact to be skipped. The existing selector decides whether to store a candidate. The model receives the original message. The review path requires the full source and cannot overwrite an existing key. MindMem required no additional local model. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V23 的漏记仅用于开发与回归检查。选题代理参考以往的领域和出题模板，单独选择十个新工作场景。两组使用新种子。每组有两个软件领域、三个其他工作领域。独立复核后冻结实现、场景、种子和计分脚本，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 61 组共 18,300 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　V23 misses served only for development and regression checks. A separate agent selected ten new work settings using the previous domains and generation template. Both seeds are new. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 18,300 messages in 61 archived panels. The tables and JSON report cover this confirmation run alone.

对同一批 600 条新消息做离线回放，V23 和 V24 都选中了相同的 190 条普通陈述和 200 条主动请求，并在本地跳过全部临时消息。390 次提取的系统提示和用户输入逐条一致。新规则在这批消息中没有增加送给模型的条目，无法把主动组满分归因于改动。未在新题上重跑 V23 的在线提取。

Offline replay through V23 and V24 selected the same 190 ordinary statements and 200 explicit requests from these 600 messages. Both skipped all temporary messages locally. System prompts and user inputs matched for all 390 calls. The new rules did not admit additional messages on this panel, so the perfect explicit-request score cannot be attributed to this change. We did not rerun V23 online on these messages.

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
export RUN="$(mktemp -d)/v24"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v24
node research/v13/score-intent.ts "$RUN" v24 | cmp - "$RUN/v24-summary.json"
```

共完成 60 批出题。主动组有一次生成没有正常结束，脚本只补了缺失批次。MindMem 完成 390 次提取，Mem0 完成 600 次。Mem0 普通组另有 3 次未完成尝试，MindMem 主动组有 1 次超时。两边保留了各自组内已完成的 222 条和 245 条。核对原始顺序、输入摘要和调用账本后，从各分片首条缺失消息继续，分别补齐 78 条和 55 条。每条消息使用独立记忆库，没有重复计入成功调用。Token 均值仅包含有用量记录的提取调用，无法据此估计失败请求的费用。复现脚本自动补出题批次，提取中断时会停止，本次提取续跑在本地单独完成。

Generation completed 60 batches. One interrupted batch in the directed panel was regenerated. MindMem completed 390 extraction calls and Mem0 completed 600. Mem0 had three incomplete attempts in the ordinary panel. MindMem had one timeout in the directed panel. We kept all completed observations in the affected panels (222 and 245 respectively), verified input order, hashes and call ledgers, and resumed each interrupted shard at its first missing message. This completed the remaining 78 and 55 messages in isolated stores with no duplicate successful calls. Token means use reported extraction usage. Costs of failed attempts are unknown. The script can resume generation but stops on extraction failure. We resumed extraction separately on the local machine.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
