# V29 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V28](../v28/README.md)

## 实测 / Results

| V29 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 97% (194/200) | 100% (200/200) |
| 主动记忆命中 | 97.5% (195/200) | 100% (200/200) |
| 长期命中合计 | 97.25% (389/400) | 100% (400/400) |
| 临时误存 ↓ | 0% (0/200) | 99.5% (199/200) |
| 长期命中及临时拒存合计 | 98.17% (589/600) | 66.83% (401/600) |
| 平均提取 Token / 条 ↓ | 225.63 | 7921.12 |
| 平均 Token / 模型调用 ↓ | 346.24 | 7921.12 |

MindMem 在 400 条长期信息中命中 389 条（97.25%），距 99.5% 差 9 条。主动记忆命中 195/200，距全中差 5 条。Mem0 在两组长期信息上均全中。MindMem 在模型调用前跳过了 9 条长期信息，另有 2 条主动请求在调用后未命中。MindMem 正确跳过全部 200 条临时信息，Mem0 跳过 1 条。按本次样本比例合计，MindMem 正确 589/600（98.17%），距 99.5% 差 8 条。MindMem 普通组和主动组每次调用分别平均使用 335.73 和 356.60 Token。

MindMem recorded 389 of 400 durable messages (97.25%), nine hits short of 99.5%. It recorded 195 of 200 explicit requests, five short of a perfect score. Mem0 recorded all durable messages in both panels. MindMem skipped nine durable messages locally and missed two explicit requests after a model call. MindMem skipped all 200 temporary messages correctly. Mem0 skipped one. Across this mix, MindMem scored 589/600 (98.17%), eight short of 99.5%. MindMem averaged 335.73 tokens per call in the ordinary panel and 356.60 in the directed panel.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 99 | 95 | 6 | 0 | 0 | 194 | 65131 | 217.10 |
| 普通 / Ordinary | Mem0 OSS | 100 | 100 | 0 | 0 | 100 | 300 | 2374030 | 7913.43 |
| 主动 / Directed | MindMem | 97 | 98 | 3 | 2 | 0 | 197 | 70250 | 234.17 |
| 主动 / Directed | Mem0 OSS | 100 | 100 | 0 | 0 | 99 | 300 | 2378641 | 7928.80 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V29 先分开检查岗位背景、跨会话记忆请求和具体工作规则。它区分流程里处理的临时对象和只限本次的要求，也区分记录核验步骤和授予权限。只有整条陈述通过本地检查，才交给模型判断。模型收到完整原文，可以拒绝保存。补充复核只允许按原文新增，不能覆盖已有键。MindMem 未增加本地模型，密钥保护不变。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V29 checks the role, the request to remember and the work rule separately. It distinguishes a routine that produces a temporary record from a one-time instruction, and a description of a check from an access grant. The full statement must pass the local checks before model review. The model may decline to save the message. This review path can only add the full source under a new key. MindMem requires no additional local model and retains its credential protections. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service. We did not test hosted Mem0.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V28 旧题及另两组预检题只用于开发和回归。选题代理参考以往的领域和出题模板，单独选择十个新工作场景。两组使用新种子。每组有两个软件领域、三个其他工作领域。实现、场景、种子和计分脚本冻结并通过独立复核，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 77 组共 23,100 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　The V28 messages and two additional pilot panels were used only for development and regression testing. A separate agent selected ten new work settings using the previous domains and generation template. Both seeds are new. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 23,100 messages in 77 archived panels. The tables and JSON report cover this confirmation run alone.

在同一批 600 条新消息上离线回放 V28 和 V29，两版均放行了相同的 194 条普通长期陈述和 197 条主动请求，跳过了全部临时消息，391 次提取的模型输入逐条一致。开发时改善的筛选覆盖率没有在本次盲测中重现。两版在线成绩来自不同场景，不能用分差衡量这次改动的效果。

We replayed these 600 messages offline through V28 and V29. Both selected the same 194 ordinary durable statements and 197 explicit requests, skipped all temporary messages and produced identical model inputs on all 391 calls. The improvement in local coverage seen during development did not carry over to this blind evaluation. The two live studies used different settings, so their score difference does not measure the effect of the change.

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
export RUN="$(mktemp -d)/v29"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v29
node research/v13/score-intent.ts "$RUN" v29 | cmp - "$RUN/v29-summary.json"
```

60 批出题均一次完成。MindMem 提取调用 391 次，Mem0 调用 600 次，均完成。出题用量单列，未计入平均提取 Token。

All 60 generation batches completed on the first attempt. All 391 MindMem calls and 600 Mem0 calls completed. Authoring usage is reported separately from extraction.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
