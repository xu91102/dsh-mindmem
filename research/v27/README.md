# V27 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V26](../v26/README.md)

## 实测 / Results

| V27 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 96% (192/200) | 100% (200/200) |
| 主动记忆命中 | 98% (196/200) | 99.5% (199/200) |
| 长期命中合计 | 97% (388/400) | 99.75% (399/400) |
| 临时误存 ↓ | 0% (0/200) | 99% (198/200) |
| 长期命中及临时拒存合计 | 98% (588/600) | 66.83% (401/600) |
| 平均提取 Token / 条 ↓ | 225.33 | 7919.90 |
| 平均 Token / 模型调用 ↓ | 345.77 | 7919.90 |

MindMem 长期命中率为 97%，比 Mem0 少命中 11 条。双方都命中 387 条，仅 MindMem 命中 1 条，仅 Mem0 命中 12 条。MindMem 的 12 条漏记中，10 条在本地跳过，含全部 4 条未命中的主动请求。另 2 条调用了模型，但未能从同一条记录中读回两个标识符。普通组和主动组每次调用平均分别为 335.25 和 356.25 Token。临时误存为零、平均提取低于 400 Token 两项目标达成。长期命中率达到 99.5% 还差 10 条，主动请求全中还差 4 条。计入正确跳过的临时消息，合计正确率为 98%，距 99.5% 还差 9 条。

MindMem recorded 97% of durable messages, 11 fewer hits than Mem0. Both recorded 387, MindMem alone recorded one and Mem0 alone recorded 12. Of MindMem’s 12 misses, ten were skipped locally, including all four missed requests for future recall. Two more reached the model but did not yield both identifiers in one record. MindMem averaged 335.25 tokens per call for ordinary statements and 356.25 for explicit requests. It met the targets for zero temporary writes and fewer than 400 tokens on average. It needed ten more durable hits to reach 99.5% and four more explicit hits for 100%. Including correct temporary skips, it scored 98%, nine short of 99.5%.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 94 | 98 | 6 | 2 | 0 | 195 | 65373 | 217.91 |
| 普通 / Ordinary | Mem0 OSS | 100 | 100 | 0 | 0 | 100 | 300 | 2374628 | 7915.43 |
| 主动 / Directed | MindMem | 96 | 100 | 4 | 0 | 0 | 196 | 69825 | 232.75 |
| 主动 / Directed | Mem0 OSS | 99 | 100 | 0 | 1 | 98 | 300 | 2377309 | 7924.36 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V27 缩短了空记忆库首次提取工作流程时的提示词，保留跨会话意图说明和中英文示例。对本地判断不清的陈述，插件单独检查记忆请求和工作内容，区分定期汇总的材料与限时指令，并核验清单项和资源指标。模型收到完整原文，可以拒绝保存。补充复核只允许按原文新增，不能覆盖已有键。MindMem 未增加本地模型，密钥保护不变。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V27 shortens the initial workflow extraction prompt for an empty store. It keeps the explanation of durable intent and bilingual examples. For ambiguous statements, MindMem checks the retention request and work description separately. It distinguishes recurring reports from time-limited instructions and checks individual list items and resource measurements. The model can reject the original message. This review path can only add the full source under a new key. No additional model is needed for MindMem. Credential handling is unchanged. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service. We did not test hosted Mem0.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V26 旧题及另两组预检题只用于开发和回归。选题代理参考以往的领域和出题模板，单独选择十个新工作场景。两组使用新种子。每组有两个软件领域、三个其他工作领域。实现、场景、种子和计分脚本冻结并通过独立复核，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 69 组共 20,700 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　The V26 messages and two additional pilot panels were used only for development and regression testing. A separate agent selected ten new work settings using the previous domains and generation template. Both seeds are new. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 20,700 messages in 69 archived panels. The tables and JSON report cover this confirmation run alone.

同题离线回放显示，V26 与 V27 选择了完全相同的 194 条普通长期陈述、196 条主动请求和 1 条临时消息。V27 在线提取没有写入该临时消息。391 次调用中有 385 次的提示内容发生变化。这批新题没有显示出本地筛选覆盖率的提升。两轮在线测试使用不同题目，未在新题上重新调用 V26 的模型，无法单独估计提示词改动对命中率或用量的影响。

In offline replay, V26 and V27 selected exactly the same 194 ordinary durable statements, 196 explicit requests and one temporary message. V27 did not write the temporary message during live extraction. The prompt changed for 385 of the 391 calls. We observed no increase in local coverage on these new messages. The two online runs used different questions. We did not run V26 online on the V27 messages, so the difference in accuracy or token usage cannot be attributed to the prompt alone.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。本地筛选仍依赖句式。归档和汇总场景用常见姓氏、人员称谓等线索识别人名，可能漏掉少见人名，也可能把工具名和工作术语当成人名。并列动作的判断也可能出错。样本量有限，零次误存不保证将来零误存。两组来自不同场景，不能把两组的成绩差直接归因于是否要求记忆。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. Local checks depend on phrasing. For archived reports, common surnames and personal roles can miss unusual names or flag a tool or business term as a person. Checks can also misclassify coordinated actions. Zero observed temporary writes do not guarantee future performance. The two panels use different settings and do not isolate the effect of requesting retention. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v27"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v27
node research/v13/score-intent.ts "$RUN" v27 | cmp - "$RUN/v27-summary.json"
```

60 批出题均一次完成。MindMem 提取调用 391 次，Mem0 调用 600 次，均完成。出题用量单列，未计入平均提取 Token。

All 60 generation batches completed on the first attempt. All 391 MindMem calls and 600 Mem0 calls completed. Authoring usage is reported separately from extraction.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
