# V34 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V33](../v33/README.md)

## 实测 / Results

| V34 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 96.5% (193/200) | 99% (198/200) |
| 主动记忆命中 | 94.5% (189/200) | 100% (200/200) |
| 长期命中合计 | 95.5% (382/400) | 99.5% (398/400) |
| 临时误存 ↓ | 0% (0/200) | 97.5% (195/200) |
| 长期命中及临时拒存合计 | 97% (582/600) | 67.17% (403/600) |
| 平均提取 Token / 条 ↓ | 220.49 | 7920.09 |
| 平均 Token / 模型调用 ↓ | 346.32 | 7920.09 |

MindMem 综合正确 582/600，距 99.5% 差 15 条。长期命中 382/400，距 99.5% 差 16 条。主动记忆 189/200，距全中差 11 条。18 条长期漏记都发生在调用模型之前。普通组 7 条分布在静态分析、社区药房和土地登记场景。主动组有 9 条来自电子病历工作流，另外 2 条分属活动报名和船闸交接。200 条临时消息均未写入，每条消息和每次调用的平均用量都低于 400 Token。

MindMem made 582/600 correct decisions, 15 short of 99.5%. Its 382/400 durable hits were 16 short of 99.5%, and 189/200 explicit requests were 11 short of full recall. Local filtering skipped all 18 missed durable items. The seven ordinary misses came from static analysis, community pharmacies and land registries. Nine directed misses involved electronic health record workflows, one concerned event registration and one concerned a lock shift handover. No temporary message was stored. Both mean tokens per message and mean tokens per call were below 400.

两边均在首轮完成提取。MindMem 比 Mem0 少命中 16 条长期信息，其中 11 条是主动记忆请求。MindMem 在临时信息上少误存 195 条，因此在本批 600 条消息中多判对 179 条。

Both systems completed extraction on their first attempts. MindMem missed 16 more durable items than Mem0, including 11 more explicit memory requests. It avoided 195 additional temporary writes, giving it 179 more correct decisions across the 600 messages.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 97 | 96 | 7 | 0 | 0 | 193 | 64661 | 215.54 |
| 普通 / Ordinary | Mem0 OSS | 99 | 99 | 0 | 2 | 100 | 300 | 2374248 | 7914.16 |
| 主动 / Directed | MindMem | 95 | 94 | 11 | 0 | 0 | 189 | 67633 | 225.44 |
| 主动 / Directed | Mem0 OSS | 100 | 100 | 0 | 0 | 95 | 300 | 2377805 | 7926.02 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V34 区分反复执行的工作和只在某段时间生效的要求。例如，“每个月末检查版本”和“只在下个月检查版本”适用的时间不同。跨会话记忆请求可以放在做法之前或之后。筛选器还会检查不常见的团队名称、模拟器测试和设备读数所处的语境。拒存、时限、个人信息和附加命令仍会影响筛选。通过补充复核的内容交由模型决定是否保存，只能用完整原文新增记忆，不能覆盖已有键。MindMem 没有增加本地模型，密钥保护不变。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V34 distinguishes a recurring process such as a month-end review from an override for the next month. A request to retain a practice can precede or follow it. The filter examines unfamiliar team names, simulator tests and equipment readings in context. It also checks for refusals, time limits, personal details and additional commands. The model can decline a proposed practice. The additional review path only adds a full source quotation under a new key. MindMem requires no additional local model and retains its credential protections. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service. We did not test hosted Mem0.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯或有明确期限的临时例外。主动组要求跨会话记住长期信息，临时题明确要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Ordinary temporary items cover a single task or short period. The directed panel explicitly requests retention across sessions for durable items and limits temporary instructions to one occasion. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V33 旧题和另外 600 条开发消息仅用于调试和回归。选题代理参考以往的领域和出题模板，单独选择十个新工作场景。两组使用新种子。每组有两个软件领域、三个其他工作领域。实现、场景、种子和计分脚本冻结并通过独立复核，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 93 组共 27,900 条历史消息及此前废弃的 540 条草稿均无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　The V33 messages and 600 additional development messages were used only for development and regression testing. A separate agent selected ten new work settings using the previous domains and generation template. Both seeds are new. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 27,900 messages in 93 archived panels and from 540 previously discarded drafts. The tables and JSON report cover this confirmation run alone.

将这 600 条消息分别交给 V33 和 V34 做离线回放，两版送审的消息完全相同，普通组 193 条、主动组 189 条，提示也一致。这批新题没有显示筛选改动带来增益。另对 27,300 条历史消息做本地回放，18,200 条长期信息中送审数从 18,049 增至 18,052，未减少原有送审。两版都跳过了全部 9,100 条临时消息。回放只验证本地筛选，无法证明多送审的 3 条最终会写入。

An offline replay of the 600 new messages gave identical model inputs in V33 and V34 for the same 193 ordinary and 189 directed messages. This panel showed no gain from the filter changes. In a separate replay of 27,300 older messages, the number of durable items sent for review rose from 18,049 to 18,052 out of 18,200, with no previously admitted items lost. Both versions skipped all 9,100 temporary items. This local replay cannot establish whether the three additional items would have been stored.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。本地筛选仍依赖句式，未覆盖所有到期条件。间接提醒的识别仅覆盖部分岗位和工作做法，仍可能漏掉少见的表达或混淆工具名与人名。这次临时误存率只反映 200 条样本的结果。两组来自不同场景，不能把两组的成绩差直接归因于是否要求记忆。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. Local checks depend on phrasing and do not cover all expiry conditions. Indirect reminders are recognized for a limited set of team practices. Checks may miss unusual wording or confuse a tool name with a person. The temporary write rate describes only these 200 examples. The two panels use different settings and do not isolate the effect of requesting retention. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

请从 [V34 实测提交](https://github.com/xu91102/dsh-mindmem/tree/594215e14936d21c5b02930dfe34eb812cc25505) 运行本页命令。后续版本调整了工作流和权限核对的识别方式。

Run these commands from the [measured V34 commit](https://github.com/xu91102/dsh-mindmem/tree/594215e14936d21c5b02930dfe34eb812cc25505). Later versions changed how MindMem recognizes workflows and permission checks.

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v34"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v34
node research/v13/score-intent.ts "$RUN" v34 | cmp - "$RUN/v34-summary.json"
```

确认批次的 60 次出题、382 次 MindMem 提取和 600 次 Mem0 提取均一次完成。没有中断、补跑或替换答案。出题和嵌入用量不计入提取 Token。

All 60 authoring calls, 382 MindMem extraction calls and 600 Mem0 extraction calls in the confirmation run completed on the first attempt. There were no interruptions, retries or substituted answers. Extraction totals exclude generation and embedding.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
