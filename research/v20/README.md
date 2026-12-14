# V20 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V19](../v19/README.md)

## 实测 / Results

| V20 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 95.5% (191/200) | 96.5% (193/200) |
| 主动记忆命中 | 98.5% (197/200) | 100% (200/200) |
| 长期命中合计 | 97% (388/400) | 98.25% (393/400) |
| 临时误存 ↓ | 0% (0/200) | 95.5% (191/200) |
| 长期命中及临时拒存合计 | 98% (588/600) | 67% (402/600) |
| 平均提取 Token / 条 ↓ | 253.19 | 7919.29 |
| 平均 Token / 模型调用 ↓ | 390.53 | 7919.29 |

MindMem 长期命中 388/400，比 Mem0 少 5 条。普通组少 2 条，主动组少 3 条。逐条配对，7 条仅 MindMem 命中，12 条仅 Mem0 命中。MindMem 距 99.5% 长期命中率还差 10 条，主动记忆距全中还差 3 条。12 条漏记中有 11 条发生在调用模型前。临时误存为 0/200。平均每条 253.19 Token，每次模型调用 390.53 Token。

MindMem recorded 388 of 400 durable facts, five fewer than Mem0. The gap was two ordinary statements and three explicit requests. Seven hits were unique to MindMem and 12 to Mem0. MindMem fell ten hits short of 99.5% durable recall and three short of full coverage of explicit requests. Local screening accounted for 11 of 12 misses. It wrote no temporary records in 200 trials. Extraction averaged 253.19 tokens per message and 390.53 per completed call.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 96 | 95 | 8 | 1 | 0 | 192 | 72726 | 242.42 |
| 普通 / Ordinary | Mem0 OSS | 97 | 96 | 0 | 7 | 100 | 300 | 2374285 | 7914.28 |
| 主动 / Directed | MindMem | 99 | 98 | 3 | 0 | 0 | 197 | 79190 | 263.97 |
| 主动 / Directed | Mem0 OSS | 100 | 100 | 0 | 0 | 91 | 300 | 2377287 | 7924.29 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V20 逐项检查跨会话记忆请求中的工作步骤，区分流程适用的临时事项和限时操作。独立提取时，如果检测到主动记忆请求，提示词会提醒模型判断用户希望保留的做法。新增的候选仍须模型同意，使用完整原文，不能覆盖已有键。MindMem 没有增加本地模型。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V20 checks the steps in a directed workflow and distinguishes a recurring response to a temporary event from a time-limited action. For standalone extraction, a request to remember can trigger a reminder to judge the underlying practice. Newly eligible procedures require a model decision and a full source quote. They cannot overwrite an existing key. MindMem required no additional local model. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V19 的漏记仅用于开发与回归检查。最终测评更换了全部领域和两个种子，未复用这些样本。每组有两个软件领域、三个其他工作领域。独立复核后冻结实现、场景、种子和计分脚本，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 53 组共 15,900 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　V19 misses served only for development and regression checks. We replaced all ten settings and both seeds for the final evaluation and excluded all development data. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 15,900 messages in 53 archived panels. The tables and JSON report cover this confirmation run alone.

在相同的 600 条输入上离线回放 V19 和 V20，两版都选中了同样的 192 条普通陈述和 197 条主动记忆，在本地跳过了所有临时例外。主动组有 192 次请求的提示词发生变化。这次回放只比较本地筛选和模型请求，无法从中推算 V19 的在线命中率。对照检查发现，4 条普通陈述中的“船体检…”被当作体检信息，另有 2 条含 C++ 的陈述未通过语法检查。只改动这些词即可改变本地判断。表格保留原始输入的首次实测结果。

Offline replay of the same 600 inputs through V19 and V20 selected the same 192 ordinary statements and 197 explicit requests. Both skipped all temporary exceptions locally. The prompt changed for 192 directed requests. This replay compared local decisions and model inputs. It cannot establish the V19 live hit rate. In diagnostic checks, four Chinese statements about hull inspections triggered the medical screening rule, and two statements containing C++ failed the syntax check. Changing only those terms changed local eligibility. The results retain the first live outcomes on the original inputs.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。前置记忆请求之后紧接动作词时，本地筛选仍可能把工作陈述当成命令。样本量有限，零次误存不保证将来零误存。两组来自不同场景，不能把两组的成绩差直接归因于是否要求记忆。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. When a request comes first, the local filter can mistake a procedure starting with an action verb for a command. Zero observed temporary writes do not guarantee future performance. The two panels use different settings and do not isolate the effect of requesting retention. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v20"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v20
node research/v13/score-intent.ts "$RUN" v20 | cmp - "$RUN/v20-summary.json"
```

60 批出题均一次完成。MindMem 提取调用 389 次，Mem0 调用 600 次，均完成。出题用量单列，未计入平均提取 Token。

All 60 generation batches completed on the first attempt. All 389 MindMem calls and 600 Mem0 calls completed. Authoring usage is reported separately from extraction.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
