# V14 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V13](../v13/README.md#semantic)

## 实测 / Results

| V14 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 99% (198/200) | 99.5% (199/200) |
| 主动记忆命中 | 96.5% (193/200) | 100% (200/200) |
| 长期命中合计 | 97.75% (391/400) | 99.75% (399/400) |
| 临时误存 ↓ | 0% (0/200) | 97% (194/200) |
| 平均提取 Token / 条 ↓ | 243.39 | 7919.38 |
| 平均 Token / 模型调用 ↓ | 373.49 | 7919.38 |

四项目标中，临时误存和平均提取 Token 达标。长期命中 97.75%，距 99.5% 差 7 条。主动记忆命中 96.5%，距 100% 差 7 条。MindMem 比 Mem0 少命中 8 条长期消息，少误存 194 条临时例外。9 条长期漏记全部发生在本地筛选阶段。

MindMem met the temporary-write and token targets. It was seven durable hits short of 99.5% and seven directed hits short of 100%. It retained eight fewer durable messages than Mem0 and wrote records for 194 fewer temporary exceptions.

普通组漏掉 2 条，分别涉及否定式发布条件和“当前”修饰工作对象。主动组漏掉 7 条，其中 5 条包含不同的委托措辞或规则指代，另 2 条涉及流程中处理的临时事项。两组合计 391 次 MindMem 调用，调用后未再漏记。各轮样本不同，分差不能直接归因于代码修改。

All nine misses occurred before the MindMem model call. The ordinary failures involved a negative release condition and a reference to the current item. Five directed misses involved how the user referred to a practice or addressed the assistant. Two described recurring work involving temporary events. All 391 calls passed the identifier check. The panels changed between runs, so the score difference cannot isolate the effect of the code change.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 99 | 99 | 2 | 0 | 0 | 198 | 73118 | 243.73 |
| 普通 / Ordinary | Mem0 OSS | 100 | 99 | 0 | 1 | 98 | 300 | 2373586 | 7911.95 |
| 主动 / Directed | MindMem | 97 | 96 | 7 | 0 | 0 | 193 | 72915 | 243.05 |
| 主动 / Directed | Mem0 OSS | 100 | 100 | 0 | 0 | 96 | 300 | 2378044 | 7926.81 |

每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。本地先检查时限、拒存和授权，再由已配置的模型判断工作做法能否沿用。区分“登记临时设施”和“临时停用登记”，不新增本地模型。Mem0 OSS 3.3.1 使用 `infer: true` 和原有 Qwen3-Embedding-0.6B 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled the three statement options above. Local checks distinguish short-lived items from a temporary change to the procedure. The configured model judges ambiguous cases. MindMem required no additional local model. Mem0 OSS 3.3.1 used automatic inference and the existing Qwen3 embedding service.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**盲测隔离**　开发期间因独立审查发现拒存与授权边界问题，中止了一次未完成的试跑。整批转为开发验证。V14 首轮完整盲测中，MindMem 长期命中 384/400（普通 189，主动 195），临时误存 0/200，平均每条 240.99 Token。Mem0 OSS 对应为 392/400（普通 195，主动 197）、194/200 和 7919.17 Token。首轮未达命中率目标。其后分析了 12 条本地漏筛和 4 条调用后漏记，用于修改筛选和提示。首轮的 16 条回归在修订后全部读回，未计入确认批次。

**Earlier run**　We stopped an incomplete development run after review identified opt-out and access issues. In the first completed V14 evaluation, MindMem retained 384/400 durable messages (189 ordinary, 195 directed), wrote 0/200 exceptions and used 240.99 tokens per message. Mem0 retained 392/400 (195 ordinary, 197 directed), wrote 194/200 exceptions and used 7919.17 tokens per message. We used the 12 local misses and four post-call misses to revise filtering and prompting. All 16 passed a separate regression run. They do not contribute to the results above.

**确认批次**　独立复核后冻结实现、场景、种子和计分脚本，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 27 组共 8,100 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 8,100 messages in 27 archived panels. The tables and JSON report cover this confirmation run alone.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。样本量有限，零次误存不保证将来零误存。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. Zero observed errors do not guarantee future performance. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v14"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v14
node research/v13/score-intent.ts "$RUN" v14 | cmp - "$RUN/v14-summary.json"
```

实测出题成功 60 次，另有 1 次主动组响应未通过结束标记校验，仅续跑缺失批次。MindMem 提取调用 391 次，Mem0 调用 600 次，均完成。出题用量单列，未计入平均提取 Token。

All 60 generation batches completed. One additional directed generation attempt failed the finish-reason check. The runner resumed only the missing batch. All 391 MindMem calls and 600 Mem0 calls completed. Authoring usage is reported separately from extraction.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
