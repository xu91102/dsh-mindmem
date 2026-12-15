# V18 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V17](../v17/README.md)

## 实测 / Results

| V18 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 96% (192/200) | 96% (192/200) |
| 主动记忆命中 | 96.5% (193/200) | 99.5% (199/200) |
| 长期命中合计 | 96.25% (385/400) | 97.75% (391/400) |
| 临时误存 ↓ | 0% (0/200) | 97.5% (195/200) |
| 长期命中及临时拒存合计 | 97.5% (585/600) | 66% (396/600) |
| 平均提取 Token / 条 ↓ | 247.60 | 7921.72 |
| 平均 Token / 模型调用 ↓ | 384.88 | 7921.72 |

MindMem 长期命中 385/400，比 Mem0 少 6 条。逐条配对，9 条仅 MindMem 命中，15 条仅 Mem0 命中。普通组持平，主动组少命中 6 条。15 条漏记中有 14 条发生在调用模型前。距离长期命中 99.5% 还差 13 条，距离主动记忆全中还差 7 条。临时误存为 0/200，平均每条 247.60 Token，每次完成的调用 384.88 Token。

MindMem recorded 385 of 400 durable facts, six fewer than Mem0. Nine were unique to MindMem and 15 to Mem0. The ordinary panel tied. MindMem captured six fewer explicit requests. Fourteen of the 15 misses occurred before a model call. MindMem fell 13 hits short of 99.5% durable recall and seven short of full coverage of explicit requests. It wrote no temporary records in 200 trials and averaged 247.60 tokens per message and 384.88 per completed call.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 96 | 96 | 8 | 0 | 0 | 192 | 73177 | 243.92 |
| 普通 / Ordinary | Mem0 OSS | 96 | 96 | 0 | 8 | 100 | 300 | 2374696 | 7915.65 |
| 主动 / Directed | MindMem | 96 | 97 | 6 | 1 | 0 | 194 | 75385 | 251.28 |
| 主动 / Directed | Mem0 OSS | 99 | 100 | 0 | 1 | 95 | 300 | 2378335 | 7927.78 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。本地先检查时限、拒存和授权，再由已配置的模型判断工作做法能否沿用。V18 结合部门名称和工作动词识别英文工作陈述，核对跨会话请求中的动作和对象，区分临时事件与长期执行的流程。模型根据完整原文决定是否写入。MindMem 不新增本地模型。Mem0 OSS 3.3.1 使用 `infer: true` 和原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled the three statement options above. V18 checks English department names alongside work verbs, identifies the requested memory and time frame, and distinguishes temporary events from routine procedures. The model decides whether to store the original statement. MindMem required no additional local model. Mem0 OSS 3.3.1 used automatic inference and the existing Qwen3 embedding service.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V17 的漏记仅用于回归测试，未计入本轮。每组有两个软件领域、三个其他工作领域。独立复核后冻结实现、场景、种子和计分脚本，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 45 组共 13,500 条历史消息无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　V17 misses served as regression tests only. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 13,500 messages in 45 archived panels. The tables and JSON report cover this confirmation run alone.

离线对照 V17 和 V18 在这 600 条输入上的筛选结果，两版选中了同样的 386 条，送给模型的内容也相同。本轮改动在这批新题上没有增加送审的长期消息。离线对照没有重新调用模型测 V17。各轮使用不同题目，不能直接用跨批次分数变化衡量改动效果。

An offline comparison ran the V17 and V18 filters on the same 600 inputs. Both selected the same 386 messages and produced identical prompts. This patch admitted no additional durable messages in this panel. We did not rerun V17 extraction with the model. Raw score changes across different panels do not isolate the effect of the patch.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。样本量有限，零次误存不保证将来零误存。两组来自不同场景，不能把两组的成绩差直接归因于是否要求记忆。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. Zero observed temporary writes do not guarantee future performance. The two panels use different settings and do not isolate the effect of requesting retention. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v18"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v18
node research/v13/score-intent.ts "$RUN" v18 | cmp - "$RUN/v18-summary.json"
```

60 批题目均生成成功。主动组另有一次响应未通过结束标记校验，脚本只补了缺失批次。出题用量单列。MindMem 完成 386 次提取调用，另有一次普通组请求在 60 秒后超时。Mem0 完成 600 次提取调用。平均值只计已返回的用量，未完成尝试的实际消耗无法核实。

All 60 generation batches completed. One additional response in the directed panel failed the finish-reason check and only the missing batch was retried. Authoring usage is separate. MindMem completed 386 extraction calls with one additional 60-second timeout in the ordinary panel. Mem0 completed 600 calls. Token means use reported usage. Costs of incomplete attempts are unknown.

**中断恢复**　普通组完成 248 条 MindMem 结果后运行中断。对照输入哈希和原始调用记录核验中断分片已完成的 8 条，在仓库外复制执行器，仅将该分片的迭代起点改为 `turns.slice(8)`。沿用同一题目、模型、调用记录和超时设置。保留原结果，依次补入缺失的 52 条。超时题重试后命中。若按首次超时计失败，普通组为 191/200，长期合计为 384/400。复现命令从空目录开始，提取中断时会停止，不自动重试。

**Recovery**　The ordinary run stopped with 248 MindMem results. We verified the eight completed rows in the interrupted shard against input hashes and the request ledger. An external copy of the runner started that shard at `turns.slice(8)` with the same inputs, model, ledger and timeout. We kept the prefix and appended the 52 missing results in order. The timed-out case passed on retry. Scoring its first attempt as a miss gives 191/200 ordinary and 384/400 durable hits. The reproduction command starts from scratch and stops on extraction failures without automatic retries.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
