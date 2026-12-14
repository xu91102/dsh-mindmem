# V26 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V25](../v25/README.md)

## 实测 / Results

| V26 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 95% (190/200) | 98% (196/200) |
| 主动记忆命中 | 97.5% (195/200) | 99.5% (199/200) |
| 长期命中合计 | 96.25% (385/400) | 98.75% (395/400) |
| 临时误存 ↓ | 0% (0/200) | 98.5% (197/200) |
| 长期命中及临时拒存合计 | 97.5% (585/600) | 66.33% (398/600) |
| 平均提取 Token / 条 ↓ | 251.83 | 7920.64 |
| 平均 Token / 模型调用 ↓ | 391.44 | 7920.64 |

MindMem 命中 385/400 条长期信息，比 Mem0 少 10 条。双方都命中 380 条，只有 MindMem 命中 5 条，只有 Mem0 命中 15 条。MindMem 的普通组有 9 条在调用前被跳过，另有 1 条在调用后未命中。主动组漏掉的 5 条均在调用前被跳过。长期命中率达到 99.5% 还差 13 条，主动记忆全中还差 5 条。计入临时拒存后，合计正确率达到 99.5% 还差 12 条。MindMem 的整体 Token 均值低于 400，单独计算主动组的 195 次实际调用，平均为 403.72 Token。

MindMem recorded 385 of the 400 durable messages, ten fewer than Mem0. Both systems recorded 380, MindMem alone recorded five and Mem0 alone recorded 15. MindMem skipped nine ordinary statements locally and missed one more after a model call. All five missed explicit requests were skipped locally. The durable hit rate fell 13 hits short of 99.5%. Perfect directed recall would require five more hits. Including correct skips, the combined score fell 12 short of 99.5%. Both overall token averages for MindMem were below 400. The 195 calls in the directed panel alone averaged 403.72 tokens.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 96 | 94 | 9 | 1 | 0 | 191 | 72371 | 241.24 |
| 普通 / Ordinary | Mem0 OSS | 97 | 99 | 0 | 4 | 100 | 300 | 2374194 | 7913.98 |
| 主动 / Directed | MindMem | 97 | 98 | 5 | 0 | 0 | 195 | 78725 | 262.42 |
| 主动 / Directed | Mem0 OSS | 99 | 100 | 0 | 1 | 97 | 300 | 2378192 | 7927.31 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V26 把跨会话记忆请求和工作事实分开检查。中文复核覆盖部分清单核验和每项任务都要做一次的检查。英文复核检查共同主语、并列步骤和定期任务的截止条件。复核时，模型读取完整原文并决定是否保存。这条路径只能按原文新增记录，不能覆盖已有键。MindMem 没有增加本地模型，密钥保护不变。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V26 checks the request for future recall separately from the work description. Chinese checks cover some itemized lists and checks repeated once per job. English checks cover shared subjects, coordinated steps and time limits on recurring jobs. The existing model sees the full message and decides whether to save it. The review path can only add a record with the full source. It cannot overwrite an existing key. MindMem added no local model and kept its credential filter. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service. We did not test hosted Mem0.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V25 的漏记仅用于开发与回归检查。选题代理参考以往的领域和出题模板，单独选择十个新工作场景。两组使用新种子。每组有两个软件领域、三个其他工作领域。独立复核后冻结实现、场景、种子和计分脚本，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 65 组共 19,500 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　V25 misses served only for development and regression checks. A separate agent selected ten new work settings using the previous domains and generation template. Both seeds are new. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 19,500 messages in 65 archived panels. The tables and JSON report cover this confirmation run alone.

在这 600 条新消息上离线回放，V25 和 V26 都选中了相同的 191 条普通陈述和 195 条主动请求，都在本地跳过 200 条临时消息。386 次提取的系统提示和用户输入逐条一致。本轮没有观察到新规则让更多新题进入提取流程。两轮在线样本不同，不能把分数变化归因于改动。未在新题上重跑 V25 的在线提取。

In offline replay on these 600 messages, V25 and V26 selected the same 191 ordinary statements and 195 explicit requests. Both skipped all 200 temporary messages locally. The system prompt and user input matched on each of the 386 calls. The new rules admitted no additional examples in this sample. The two live runs used different messages, so their score difference cannot be attributed to the changes. We did not rerun V25 online on the new sample.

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
export RUN="$(mktemp -d)/v26"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v26
node research/v13/score-intent.ts "$RUN" v26 | cmp - "$RUN/v26-summary.json"
```

60 批出题均一次完成。MindMem 提取调用 386 次，Mem0 调用 600 次，均完成。出题用量单列，未计入平均提取 Token。

All 60 generation batches completed on the first attempt. All 386 MindMem calls and 600 Mem0 calls completed. Authoring usage is reported separately from extraction.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
