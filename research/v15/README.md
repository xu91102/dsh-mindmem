# V15 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V14](../v14/README.md)

## 实测 / Results

| V15 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 97% (194/200) | 96.5% (193/200) |
| 主动记忆命中 | 95.5% (191/200) | 97.5% (195/200) |
| 长期命中合计 | 96.25% (385/400) | 97% (388/400) |
| 临时误存 ↓ | 0% (0/200) | 98% (196/200) |
| 长期命中及临时拒存合计 | 97.5% (585/600) | 65.33% (392/600) |
| 平均提取 Token / 条 ↓ | 240.90 | 7920.39 |
| 平均 Token / 模型调用 ↓ | 375.43 | 7920.39 |

MindMem 普通陈述多命中 1 条，主动记忆少命中 4 条，长期信息合计少命中 3 条。临时误存少 196 条。平均每条 240.90 Token，每次实际调用 375.43 Token。临时误存和用量达到目标。长期命中距 99.5% 的门槛还差 13 条，主动记忆距 100% 还差 9 条。

MindMem retained one more ordinary message and four fewer directed requests, for three fewer durable hits overall. It wrote 196 fewer temporary exceptions. It met the zero temporary write and token targets. It fell 13 hits short of the 99.5% durable target and nine short of the 100% directed target.

15 条漏记都出现在调用模型前，其中普通组 6 条、主动组 9 条，涉及委托助手记忆、指代和描述临时事项的长期流程等。385 次实际调用均通过标识符核验。各轮使用不同样本，不能把轮次间的分差归因于代码改动。

All 15 misses preceded model invocation, six in the ordinary panel and nine in the directed panel. These included delegated requests, references to earlier clauses and recurring procedures involving temporary items. All 385 model calls passed the identifier check. Samples differed between rounds, so score changes cannot isolate the effect of code changes.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 97 | 97 | 6 | 0 | 0 | 194 | 72091 | 240.30 |
| 普通 / Ordinary | Mem0 OSS | 98 | 95 | 0 | 7 | 100 | 300 | 2374553 | 7915.18 |
| 主动 / Directed | MindMem | 96 | 95 | 9 | 0 | 0 | 191 | 72450 | 241.50 |
| 主动 / Directed | Mem0 OSS | 99 | 96 | 0 | 5 | 96 | 300 | 2377681 | 7925.60 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。本地先检查时限、拒存和授权，再由已配置的模型判断工作做法能否沿用。V15 区分委托助手保存与授予操作权限，也区分处理临时事项的长期规则和限时操作。MindMem 不新增本地模型。Mem0 OSS 3.3.1 使用 `infer: true` 和原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled the three statement options above. The local checks distinguish requests for retention from permission to act. They also distinguish a temporary item from a temporary change in procedure. The configured model judges ambiguous cases. MindMem required no additional local model. Mem0 OSS 3.3.1 used automatic inference and the existing Qwen3 embedding service.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**此前三轮**　V15 首轮 600 条盲测中，MindMem 长期命中 383/400，主动记忆 189/200，临时误存 0/200，平均每条 239.58 Token。Mem0 OSS 依次为 379/400、197/200、193/200 和 7,917.33 Token。MindMem 的 17 条漏记中，15 条在调用前被跳过，2 条在调用后未命中。我们用这些失败样本调整了意图识别和工作流分类，换用 10 条新的场景描述重新出题，行业主题可能与历史样本重叠。第二轮双方长期命中均为 395/400，MindMem 和 Mem0 的主动记忆分别为 197/200、198/200，临时误存 0/200、194/200，平均每条 246.16、7,917.23 Token。MindMem 又有 5 条长期信息在本地被跳过。修正后重新冻结代码和新的场景描述。第三轮长期命中 394/400 对 391/400，主动记忆 196/200 对 197/200，临时误存 5/200 对 196/200，平均每条 248.70 对 7,919.03 Token。MindMem 误存了有期限的例外和受交班或维护窗口限制的操作。修正时限和工作流识别后再做独立确认。前三轮及其回放均未计入上表。

**Earlier evaluations**　On the first 600 V15 messages, MindMem retained 383/400 durable items including 189/200 directed requests, wrote 0/200 exceptions and used 239.58 tokens per message. Mem0 retained 379/400 including 197/200 directed requests, wrote 193/200 exceptions and used 7,917.33 tokens per message. Of the 17 MindMem misses, 15 preceded the model call and two followed it. We used these failures to revise intent detection and workflow classification, then selected ten new setting descriptions. Industry topics can overlap with earlier studies. On the second evaluation both retained 395/400. MindMem and Mem0 respectively retained 197/200 and 198/200 directed items, wrote 0/200 and 194/200 temporary cases and used 246.16 and 7,917.23 tokens per message. All five MindMem misses were local skips. We revised the checks and froze the code and fresh settings again. In the third evaluation MindMem and Mem0 retained 394/400 and 391/400 durable messages including 196/200 and 197/200 directed requests, wrote 5/200 and 196/200 exceptions and used 248.70 and 7,919.03 tokens per message. MindMem saved expiring overrides and actions bounded by shifts or maintenance windows. We revised duration and workflow checks before a fresh evaluation. The tables exclude all three earlier evaluations and all replays.

**确认批次**　用 V14 漏记作开发回归，未计入本轮。独立复核后冻结实现、场景、种子和计分脚本，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 35 组共 10,500 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　Previous misses served as development regressions only. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 10,500 messages in 35 archived panels. The tables and JSON report cover this confirmation run alone.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。样本量有限，零次误存不保证将来零误存。两组来自不同场景，不适合直接比较普通与主动措辞的因果效果。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. Zero observed temporary writes do not guarantee future performance. The two panels use different settings and do not isolate the effect of requesting retention. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v15"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v15
node research/v13/score-intent.ts "$RUN" v15 | cmp - "$RUN/v15-summary.json"
```

确认测评第一次出题时，4 条草稿缺少必需的工具名。校验在任一系统提取之前终止。我们保留失败记录，沿用冻结的代码、场景和种子，在新目录从头生成两组。下列调用数和 JSON 只覆盖完整的确认测评。已缓存的无效草稿不会在续跑时自动替换，遇到这种错误需要使用新的 `RUN` 目录完整重跑。

Four drafts in the first attempt to generate the confirmation set omitted the required tool name. Validation stopped before either extractor ran. We kept the failed attempt separate and restarted both panels in a fresh directory with the same frozen code, settings and seeds. The counts below and the JSON cover the completed evaluation only. An invalid cached draft persists across resumes. Use a new `RUN` directory for a full restart in that case.

出题完成 60 批，普通组另有 1 次出题超时，续跑时只补缺失批次。MindMem 提取调用 385 次，Mem0 调用 600 次，均完成。出题用量单列，未计入平均提取 Token。

Generation completed 60 batches. One additional ordinary generation attempt timed out. The runner resumed only the missing batch. All 385 MindMem calls and 600 Mem0 calls completed. Authoring usage is reported separately from extraction.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
