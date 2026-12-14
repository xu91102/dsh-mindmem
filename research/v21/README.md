# V21 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V20](../v20/README.md)

## 实测 / Results

| V21 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 96% (192/200) | 98% (196/200) |
| 主动记忆命中 | 98.5% (197/200) | 99.5% (199/200) |
| 长期命中合计 | 97.25% (389/400) | 98.75% (395/400) |
| 临时误存 ↓ | 0% (0/200) | 99% (198/200) |
| 长期命中及临时拒存合计 | 98.17% (589/600) | 66.17% (397/600) |
| 平均提取 Token / 条 ↓ | 253.12 | 7919.26 |
| 平均 Token / 模型调用 ↓ | 390.42 | 7919.26 |

MindMem 长期命中 389/400，比 Mem0 少 6 条。普通组少 4 条，主动组少 2 条。逐条配对，5 条仅 MindMem 命中，11 条仅 Mem0 命中。MindMem 距长期命中 99.5% 还差 9 条，主动记忆距全中还差 3 条。11 条漏记均发生在调用模型前。临时误存为 0/200。平均每条 253.12 Token，每次模型调用 390.42 Token。

MindMem recorded 389 of 400 durable facts, six fewer than Mem0. The gap was four ordinary statements and two explicit requests. Five hits were unique to MindMem and 11 to Mem0. MindMem fell nine hits short of 99.5% durable recall and three short of full coverage of explicit requests. Local screening accounted for all 11 misses. It wrote no temporary records in 200 trials. Extraction averaged 253.12 tokens per message and 390.42 per completed call.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 96 | 96 | 8 | 0 | 0 | 192 | 72897 | 242.99 |
| 普通 / Ordinary | Mem0 OSS | 97 | 99 | 0 | 4 | 100 | 300 | 2373987 | 7913.29 |
| 主动 / Directed | MindMem | 100 | 97 | 3 | 0 | 0 | 197 | 78975 | 263.25 |
| 主动 / Directed | Mem0 OSS | 100 | 99 | 0 | 1 | 98 | 300 | 2377571 | 7925.24 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V21 在本地复核含编程语言名、设备检查或“本次改动”的工作陈述，把明确的跨会话保留请求和陈述分开判断。已声明的默认处理范围可交给工作流提取模型。模型仍接收完整原文，新增复核路径只允许保存完整原文，不能覆盖已有键。MindMem 没有增加本地模型。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V21 checks technical names, equipment inspections and references to the current change in context. The local filter evaluates a work statement separately from its request for future retention. A default that limits eligible inputs can use the workflow prompt. The model receives the original message. The new review path requires the full source and cannot overwrite an existing key. MindMem required no additional local model. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V20 的漏记仅用于开发与回归检查。最终测评更换了全部领域和两个种子，未复用这些样本。每组有两个软件领域、三个其他工作领域。独立复核后冻结实现、场景、种子和计分脚本，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 55 组共 16,500 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　V20 misses served only for development and regression checks. We replaced all ten settings and both seeds for the final evaluation and excluded all development data. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 16,500 messages in 55 archived panels. The tables and JSON report cover this confirmation run alone.

在这 600 条消息上离线回放 V20 和 V21，两版都选中了同样的 192 条普通陈述和 197 条主动记忆，在本地跳过了全部临时例外。提示词变化涉及普通组 191 条、主动组 195 条。本轮修改没有扩大这批新题的本地准入范围。回放只比较本地筛选和模型请求，不能据此推算 V20 在新题上的在线命中率。

Offline replay of the same 600 messages through V20 and V21 selected the same 192 ordinary statements and 197 explicit requests. Both skipped all temporary exceptions locally. The prompt changed for 191 ordinary and 195 directed requests. The changes did not expand local eligibility on this set. This replay compared local decisions and model inputs. It cannot establish the V20 live hit rate on these new messages.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。对技术名称的筛选仍较保守。例如，英文用 with 加首字母大写的工具名时，本地检查可能把工具误判为人名。样本量有限，零次误存不保证将来零误存。两组来自不同场景，不能把两组的成绩差直接归因于是否要求记忆。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. Local checks may mistake a capitalized tool name after “with” for a person when screening a technical statement. Zero observed temporary writes do not guarantee future performance. The two panels use different settings and do not isolate the effect of requesting retention. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v21"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v21
node research/v13/score-intent.ts "$RUN" v21 | cmp - "$RUN/v21-summary.json"
```

60 批出题均一次完成。MindMem 提取调用 389 次，Mem0 调用 600 次，均完成。出题用量单列，未计入平均提取 Token。

All 60 generation batches completed on the first attempt. All 389 MindMem calls and 600 Mem0 calls completed. Authoring usage is reported separately from extraction.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
