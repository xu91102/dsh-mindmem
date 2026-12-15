# V32 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V31](../v31/README.md)

## 实测 / Results

| V32 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 95.5% (191/200) | 96% (192/200) |
| 主动记忆命中 | 94.5% (189/200) | 98.5% (197/200) |
| 长期命中合计 | 95% (380/400) | 97.25% (389/400) |
| 临时误存 ↓ | 0% (0/200) | 98% (196/200) |
| 长期命中及临时拒存合计 | 96.67% (580/600) | 65.5% (393/600) |
| 平均提取 Token / 条 ↓ | 219.55 | 7919.91 |
| 平均 Token / 模型调用 ↓ | 345.75 | 7919.91 |

MindMem 在 400 条长期消息中命中 380 条，距 99.5% 还差 18 条。主动记忆漏掉 11 条。20 条长期漏记中有 19 条在本地被跳过，1 条在调用后未命中。主动组涉及听力门诊工作的场景中有 5 条在本地被跳过，全部计入漏记。200 条临时消息均未写入，每条消息和每次调用的平均提取用量都低于 400 Token。

MindMem recorded 380 of 400 durable facts, 18 short of 99.5%. Eleven misses were explicit requests. Local checks skipped 19 durable messages and one more missed after a model call. The count includes five local skips in the directed hearing clinic setting. No temporary message produced a write in 200 trials. Mean extraction usage stayed under 400 tokens per message and per call.

表中统计完成后的结果。将首次未完成的提取计为漏记时，MindMem 和 Mem0 的长期命中分别为 378/400 和 386/400，主动命中为 189/200 和 196/200，合计为 578/600 和 390/600。临时误存数没有变化。

The table reports completed results. Counting unfinished first attempts as misses gives MindMem and Mem0 respectively 378/400 and 386/400 durable hits, 189/200 and 196/200 explicit hits, and 578/600 and 390/600 overall. Temporary writes are unchanged.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 94 | 97 | 9 | 0 | 0 | 191 | 64049 | 213.50 |
| 普通 / Ordinary | Mem0 OSS | 97 | 95 | 0 | 8 | 100 | 300 | 2374619 | 7915.40 |
| 主动 / Directed | MindMem | 93 | 96 | 10 | 1 | 0 | 190 | 67682 | 225.61 |
| 主动 / Directed | Mem0 OSS | 99 | 98 | 0 | 3 | 96 | 300 | 2377330 | 7924.43 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V32 在本地检查人员完成培训等明确的截止条件。每笔订单的签收或每次设备维护的结束仍可属于长期规则。对跨会话请求，先核对前面的工作陈述，再判断“这项标准”指的是长期做法还是一项限时任务。符合条件的团队做法交给模型复核，模型可以拒绝保存。补充复核只允许用完整原文新增，不能覆盖已有键。MindMem 未增加本地模型，密钥保护不变。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V32 checks for specific endpoints such as staff finishing training. A deadline for each order or each maintenance task can still be part of an ongoing rule. For cross-session requests referring to a standard, it checks the preceding statement separately for a practice and any independent limit. The model can decline to store a proposed practice. The additional review path only adds full source quotations under new keys. MindMem requires no additional local model and retains its credential protections. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service. We did not test hosted Mem0.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯或有明确期限的临时例外。主动组要求跨会话记住长期信息，临时题明确要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Ordinary temporary items cover a single task or short period. The directed panel explicitly requests retention across sessions for durable items and limits temporary instructions to one occasion. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V31 消息只用于开发和回归。选题代理参考以往的领域和出题模板，单独选择十个新工作场景。两组使用新种子。每组有两个软件领域、三个其他工作领域。实现、场景、种子和计分脚本冻结并通过独立复核，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 85 组共 25,500 条历史消息及此前废弃的 360 条草稿均无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　The V31 messages were used only for development and regression testing. A separate agent selected ten new work settings using the previous domains and generation template. Both seeds are new. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 25,500 messages in 85 archived panels and from 360 previously discarded drafts. The tables and JSON report cover this confirmation run alone.

在相同的 600 条新消息上离线回放，V31 和 V32 选中了相同的 191 条普通消息和 190 条主动消息，所有提取提示相同。这批新题没有显示本地筛选带来增益。另对 25,500 条历史消息做离线回归，送交模型的长期信息从 16,883 条增至 16,885 条，临时信息从 1 条降至 0 条。回归只比较是否送交模型，不计入盲测成绩。

On the same 600 fresh messages, an offline replay of V31 and V32 selected the same 191 ordinary and 190 directed messages with identical extraction prompts. These inputs showed no gain from the filter change. In a separate offline regression on 25,500 earlier messages the filter sent 16,885 durable inputs to the model, up from 16,883, and zero temporary inputs, down from one. This regression measures routing alone and is excluded from the blind test.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。本地筛选仍依赖句式，未覆盖所有到期条件。间接提醒的识别仅覆盖部分岗位和工作做法，仍可能漏掉少见的表达或混淆工具名与人名。这次临时误存率只反映 200 条样本的结果。两组来自不同场景，不能把两组的成绩差直接归因于是否要求记忆。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. Local checks depend on phrasing and do not cover all expiry conditions. Indirect reminders are recognized for a limited set of team practices. Checks may miss unusual wording or confuse a tool name with a person. The temporary write rate describes only these 200 examples. The two panels use different settings and do not isolate the effect of requesting retention. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

请从 [V32 实测提交](https://github.com/xu91102/dsh-mindmem/tree/ab67512c5a57fa6cf91f1c894a386fdc32b7d2fd) 运行本页命令。后续版本调整了跨会话记忆请求的识别方式。

Run these commands from the [measured V32 commit](https://github.com/xu91102/dsh-mindmem/tree/ab67512c5a57fa6cf91f1c894a386fdc32b7d2fd). Later versions changed the handling of cross-session requests.

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v32"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v32
node research/v13/score-intent.ts "$RUN" v32 | cmp - "$RUN/v32-summary.json"
```

60 批出题均一次完成。普通组有 2 次 MindMem 提取超时和 2 次 Mem0 提取中断，主动组另有 1 次 Mem0 提取中断。核对每个分片的原始输入和已完成记录，从首条缺失消息续跑。普通组分别续跑 MindMem 77 条和 Mem0 73 条，主动组续跑 Mem0 49 条。5 条首次中断的消息均为长期信息，补齐后全部命中。MindMem 完成 381 次提取，Mem0 完成 600 次。中断请求用量未知，均值只统计已完成的提取调用。脚本自动续跑仅适用于出题，提取中断需单独核对本地记录。

All 60 generation batches completed on the first attempt. Two MindMem calls timed out and two Mem0 calls were interrupted in the ordinary panel. One Mem0 call was interrupted in the directed panel. After checking each shard's inputs and completed records, we resumed from its first missing message. This covered 77 ordinary MindMem messages and 73 ordinary and 49 directed Mem0 messages. All five interrupted inputs were durable and scored hits on completion. MindMem completed 381 extraction calls and Mem0 completed 600. Usage for interrupted attempts is unknown. Means cover completed extractions only. The runner automatically resumes generation only. An extraction interruption requires a separate check of local records.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
