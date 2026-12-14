# V31 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V30](../v30/README.md)

## 实测 / Results

| V31 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 92.5% (185/200) | 96.5% (193/200) |
| 主动记忆命中 | 98% (196/200) | 99.5% (199/200) |
| 长期命中合计 | 95.25% (381/400) | 98% (392/400) |
| 临时误存 ↓ | 0.5% (1/200) | 98% (196/200) |
| 长期命中及临时拒存合计 | 96.67% (580/600) | 66% (396/600) |
| 平均提取 Token / 条 ↓ | 222.15 | 7920.02 |
| 平均 Token / 模型调用 ↓ | 346.20 | 7920.02 |

MindMem 在 400 条长期消息中命中 381 条，距 99.5% 还差 17 条。其中 16 条在本地被跳过，3 条在调用后未命中。主动记忆漏了 4 条。普通组有 1 条以复训完成为截止条件的临时安排被写入。每条消息和每次模型调用的平均提取用量均低于 400 Token。

MindMem recorded 381 of 400 durable facts, 17 short of 99.5%. Local checks skipped 16 durable messages and three more missed after a model call. Four misses were explicit requests. In the ordinary panel one temporary practice ending on completion of refresher training was stored. Mean extraction usage stayed under 400 tokens both per message and per call.

表中为完成后的成绩。Mem0 主动组有 1 次提取中断，按首次未完成计为漏记时，主动命中 198/200，长期命中 391/400，合计 395/600。MindMem 提取没有中断。

The table reports completed results. Counting one interrupted Mem0 request as a first-attempt miss gives 198/200 explicit hits, 391/400 durable hits and 395/600 overall. MindMem had no interrupted extractions.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 93 | 92 | 13 | 2 | 1 | 188 | 63151 | 210.50 |
| 普通 / Ordinary | Mem0 OSS | 95 | 98 | 0 | 7 | 100 | 300 | 2374355 | 7914.52 |
| 主动 / Directed | MindMem | 97 | 99 | 3 | 1 | 0 | 197 | 70137 | 233.79 |
| 主动 / Directed | Mem0 OSS | 100 | 99 | 0 | 1 | 96 | 300 | 2377657 | 7925.52 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。在 V30 盲测结束后的同题对照中，旧提示在 200 条主动请求中多命中 6 条，且每次调用平均仍低于 400 Token。V31 因此恢复 V29 提示。对“不要忘记”这类间接请求，本地检查区分明确的跨会话提醒、遗忘指令和限时例外。符合条件的团队做法交给模型复核，模型可以拒绝保存。补充复核只允许用完整原文新增，不能覆盖已有键。MindMem 未增加本地模型，密钥保护不变。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. After the V30 blind test, the earlier prompt recorded six more hits on the same 200 explicit requests and still averaged under 400 tokens per call. V31 therefore restores the V29 prompt. Local checks distinguish a Chinese request not to forget a work practice across conversations from an instruction to forget or a temporary override. The model can decline to store a proposed practice. The additional review path only adds full source quotations under new keys. MindMem requires no additional local model and retains its credential protections. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service. We did not test hosted Mem0.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯或有明确期限的临时例外。主动组要求跨会话记住长期信息，临时题明确要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Ordinary temporary items cover a single task or short period. The directed panel explicitly requests retention across sessions for durable items and limits temporary instructions to one occasion. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V30 消息只用于开发和回归。选题代理参考以往的领域和出题模板，单独选择十个新工作场景。两组使用新种子。每组有两个软件领域、三个其他工作领域。实现、场景、种子和计分脚本冻结并通过独立复核，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 83 组共 24,900 条历史消息及此前废弃的 120 条草稿和本轮废弃的 240 条草稿均无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　The V30 messages were used only for development and regression testing. A separate agent selected ten new work settings using the previous domains and generation template. Both seeds are new. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 24,900 messages in 83 archived panels and from 120 previously discarded drafts and 240 more set aside in this study. The tables and JSON report cover this confirmation run alone.

把同一批 600 条消息离线交给 V30 和 V31 的本地筛选，两版都送出普通组 188 条、主动组 197 条，包含同一条临时例外。普通组的提示相同，主动组有 193 条提示不同。回放只核对是否调用及提示内容，没有用 V31 的回复推算 V30 的命中率。

On an offline replay of the same 600 messages, the V30 and V31 local filters selected the same 188 ordinary and 197 directed messages, including one temporary exception. Ordinary prompts matched and 193 directed prompts differed. This comparison covers routing and prompts only. We did not reuse V31 responses to estimate V30 accuracy.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。本地筛选仍依赖句式。间接提醒的识别仅覆盖部分岗位和工作做法，仍可能漏掉少见的表达或混淆工具名与人名。这次临时误存率只反映 200 条样本的结果。两组来自不同场景，不能把两组的成绩差直接归因于是否要求记忆。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. Local checks depend on phrasing. Indirect reminders are recognized for a limited set of team practices. Checks may miss unusual wording or confuse a tool name with a person. The temporary write rate describes only these 200 examples. The two panels use different settings and do not isolate the effect of requesting retention. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

请从 [V31 实测提交](https://github.com/xu91102/dsh-mindmem/tree/96c4e5f45afbbcb1f24b6c22b6b64f2ec6134cdb) 运行本页命令。后续版本已调整工作流的有效期判断。

Run these commands from the [measured V31 commit](https://github.com/xu91102/dsh-mindmem/tree/96c4e5f45afbbcb1f24b6c22b6b64f2ec6134cdb). Later versions changed how the filter checks when a practice expires.

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v31"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v31
node research/v13/score-intent.ts "$RUN" v31 | cmp - "$RUN/v31-summary.json"
```

第一轮出题有一条草稿缺少指定的流程编号。校验在提取前停止，整批 240 条草稿废弃，已报告的 39,624 个出题 Token 单列。保持实现、种子、场景和计分规则不变，从空目录重新生成。确认批次完成 60 次出题，主动组另有两次响应未正常结束，只补缺失批次。MindMem 完成 385 次提取。Mem0 主动组的一次提取中断，核对已完成记录后续跑该分片剩余的 44 条，共完成 600 次提取。中断尝试的用量未知。均值仅含已完成提取的模型用量。脚本自动续跑仅适用于出题，提取中断后需单独核对本地记录。

One draft lacked the required workflow ID. Validation halted before extraction. We set aside the entire initial batch of 240 drafts and its 39,624 reported generation tokens, then regenerated in a fresh directory with unchanged code, seeds, settings and scoring. The confirmation run completed 60 generation calls. Two additional directed generation attempts ended prematurely and only missing batches were retried. MindMem completed 385 extraction calls. After one interrupted Mem0 request in the directed panel, we checked completed records and resumed the remaining 44 messages in that shard, bringing Mem0 to 600 completed calls. Usage for interrupted attempts is unknown. Means include completed extractions only. Automatic resumption in the runner covers generation only. An extraction interruption requires a separate check of local records.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
