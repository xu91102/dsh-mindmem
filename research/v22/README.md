# V22 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V21](../v21/README.md)

## 实测 / Results

| V22 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 97.5% (195/200) | 94.5% (189/200) |
| 主动记忆命中 | 96.5% (193/200) | 99% (198/200) |
| 长期命中合计 | 97% (388/400) | 96.75% (387/400) |
| 临时误存 ↓ | 0% (0/200) | 100% (200/200) |
| 长期命中及临时拒存合计 | 98% (588/600) | 64.5% (387/600) |
| 平均提取 Token / 条 ↓ | 254.00 | 7919.91 |
| 平均 Token / 模型调用 ↓ | 390.77 | 7919.91 |

MindMem 在普通组多命中 6 条，主动组少 5 条，合计 388/400，比 Mem0 多 1 条。只有 MindMem 命中的有 12 条，只有 Mem0 命中的有 11 条，双方都漏记了 1 条。相差 1 条不足以说明稳定领先。MindMem 距 99.5% 长期命中还差 10 条，主动记忆距全中还差 7 条。12 条漏记中有 10 条在调用模型前被跳过，含主动组的全部 7 条。临时误存为 0/200。平均每条 254.00 Token，每次模型调用 390.77 Token。

MindMem had six more hits on ordinary statements and five fewer on explicit requests, for 388 of 400 durable facts. Twelve hits were unique to MindMem and 11 to Mem0. Both missed one. A one-hit difference does not establish a consistent lead. MindMem fell ten hits short of 99.5% durable recall and seven short of full coverage of explicit requests. Local screening accounted for ten of 12 misses, including all seven on explicit requests. It wrote no temporary records in 200 trials. Extraction averaged 254.00 tokens per message and 390.77 per completed call.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 96 | 99 | 3 | 2 | 0 | 197 | 74839 | 249.46 |
| 普通 / Ordinary | Mem0 OSS | 94 | 95 | 0 | 11 | 100 | 300 | 2374033 | 7913.44 |
| 主动 / Directed | MindMem | 98 | 95 | 7 | 0 | 0 | 193 | 77561 | 258.54 |
| 主动 / Directed | Mem0 OSS | 99 | 99 | 0 | 2 | 100 | 300 | 2377915 | 7926.38 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V22 在本地把跨会话记忆请求与工作陈述分开检查，复核部门名称、设备检查和专业术语的含义。原有判断跳过的消息经复核后，仍需提取模型确认。模型接收完整消息，复核路径只能按原文新增记录，不能覆盖已有键。MindMem 没有增加本地模型。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V22 separates requests for future retention from the work they describe. It checks department names, equipment inspections and technical terms in context before referring uncertain statements to the existing model. The model receives the original message. The review path requires the full source and cannot overwrite an existing key. MindMem required no additional local model. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V21 的漏记仅用于开发与回归检查。选题代理参考以往的领域和出题模板，单独选择十个新工作场景。两组使用新种子。每组有两个软件领域、三个其他工作领域。独立复核后冻结实现、场景、种子和计分脚本，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 57 组共 17,100 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　V21 misses served only for development and regression checks. A separate agent selected ten new work settings using the previous domains and generation template. Both seeds are new. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 17,100 messages in 57 archived panels. The tables and JSON report cover this confirmation run alone.

在相同的 600 条消息上离线回放 V21 和 V22，两版都选中同样的 197 条普通陈述和 193 条主动记忆，并在本地跳过全部临时例外。390 次提取的系统提示与用户输入全部一致。此次盲测没有显示 V22 扩大了新题的本地准入范围，不能把两轮不同题集的分差归因于代码改动。未在新题上重跑 V21 的在线提取。

Offline replay through V21 and V22 selected the same 197 ordinary statements and 193 explicit requests. Both versions skipped every temporary exception locally. System prompts and user inputs matched for all 390 extraction calls. This study found no broader local eligibility on the new messages. Scores across different sets cannot establish an improvement from the code change. We did not run V21 online on these new messages.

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
export RUN="$(mktemp -d)/v22"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v22
node research/v13/score-intent.ts "$RUN" v22 | cmp - "$RUN/v22-summary.json"
```

60 批出题均一次完成。MindMem 提取调用 390 次，Mem0 调用 600 次，均完成。出题用量单列，未计入平均提取 Token。

All 60 generation batches completed on the first attempt. All 390 MindMem calls and 600 Mem0 calls completed. Authoring usage is reported separately from extraction.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
