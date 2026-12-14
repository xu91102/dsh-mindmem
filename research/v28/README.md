# V28 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V27](../v27/README.md)

## 实测 / Results

| V28 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 98.5% (197/200) | 96% (192/200) |
| 主动记忆命中 | 94.5% (189/200) | 100% (200/200) |
| 长期命中合计 | 96.5% (386/400) | 98% (392/400) |
| 临时误存 ↓ | 0% (0/200) | 95.5% (191/200) |
| 长期命中及临时拒存合计 | 97.67% (586/600) | 66.83% (401/600) |
| 平均提取 Token / 条 ↓ | 222.25 | 7916.64 |
| 平均 Token / 模型调用 ↓ | 345.47 | 7916.64 |

MindMem 在普通组多命中 5 条，在主动组少命中 11 条。两边共同命中 378 条，仅 MindMem 命中 8 条，仅 Mem0 命中 14 条。MindMem 的 14 条漏记都在调用模型前被跳过。长期命中率为 96.5%，距 99.5% 差 12 条。主动记忆命中率为 94.5%，距全中差 11 条。计入临时信息的正确拒存后，合计正确率为 97.67%，距 99.5% 差 11 条。临时误存为零，平均提取用量低于 400 Token。普通组和主动组每次模型调用平均分别使用 334.53 和 356.87 Token。

MindMem recorded five more ordinary statements and eleven fewer explicit requests than Mem0. Both recorded 378 durable messages, MindMem alone recorded eight and Mem0 alone recorded fourteen. MindMem skipped all fourteen misses before the model call. Durable recall of 96.5% fell twelve hits short of 99.5%. The explicit request hit rate was 94.5%, eleven short of a perfect score. Including correct temporary skips, accuracy was 97.67%, eleven short of 99.5%. MindMem met both the zero temporary write target and the average budget of 400 tokens. Calls averaged 334.53 tokens for ordinary statements and 356.87 for explicit requests.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 99 | 98 | 3 | 0 | 0 | 197 | 65902 | 219.67 |
| 普通 / Ordinary | Mem0 OSS | 100 | 92 | 0 | 8 | 99 | 300 | 2373760 | 7912.53 |
| 主动 / Directed | MindMem | 94 | 95 | 11 | 0 | 0 | 189 | 67448 | 224.83 |
| 主动 / Directed | Mem0 OSS | 100 | 100 | 0 | 0 | 92 | 300 | 2376226 | 7920.75 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V28 将跨会话记忆请求与工作内容分开检查。对于周期性工作，插件核对执行人、处理对象和时间条件，区分每次交付的截止时间与规则本身的有效期。对临时资源的例行操作也可以进入模型判断。模型收到完整原文，可以拒绝保存。补充复核只允许按原文新增，不能覆盖已有键。MindMem 未增加本地模型，密钥保护不变。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V28 checks a cross-session request separately from the work it describes. For recurring tasks it checks the actor, object and timing to distinguish a deadline on each delivery from the expiration of the rule. Routine work with temporary resources can also reach the selector. The model may decline to save the message. This review path can only add the full source under a new key. MindMem requires no additional local model and retains its credential protections. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service. We did not test hosted Mem0.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V27 旧题及另两组预检题只用于开发和回归。选题代理参考以往的领域和出题模板，单独选择十个新工作场景。两组使用新种子。每组有两个软件领域、三个其他工作领域。实现、场景、种子和计分脚本冻结并通过独立复核，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 73 组共 21,900 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　The V27 messages and two additional pilot panels were used only for development and regression testing. A separate agent selected ten new work settings using the previous domains and generation template. Both seeds are new. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 21,900 messages in 73 archived panels. The tables and JSON report cover this confirmation run alone.

在本次 600 条新消息上离线回放 V27 与 V28，两版都放行了相同的 197 条普通长期陈述和 189 条主动请求，跳过了全部临时消息。386 次提取的模型输入也完全一致。开发时改善的筛选覆盖率没有在本次盲测中重现。V27 和 V28 的在线成绩来自不同场景，不能据此判断版本变化造成了多少分差。

Replaying these 600 messages offline through V27 and V28 produced the same local decisions. Both selected the same 197 ordinary durable statements and 189 explicit requests, skipped all temporary messages and produced identical model inputs for all 386 calls. The local coverage gains seen during development did not carry over to this blind evaluation. The two live studies used different work settings, so their scores cannot isolate the effect of the changes.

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
export RUN="$(mktemp -d)/v28"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v28
node research/v13/score-intent.ts "$RUN" v28 | cmp - "$RUN/v28-summary.json"
```

60 批出题均一次完成。MindMem 提取调用 386 次，Mem0 调用 600 次，均完成。出题用量单列，未计入平均提取 Token。

All 60 generation batches completed on the first attempt. All 386 MindMem calls and 600 Mem0 calls completed. Authoring usage is reported separately from extraction.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
