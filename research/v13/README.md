# V13 · 项目记忆与证据应用 / Project memory and evidence use

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [问答与提取汇总 / Results](summary.json) · [代码任务汇总 / Patch choices](coding/summary.json) · [V12](../v12/README.md)

## 同一批新问题 / Paired holdout

500 道题中，MindMem 答对 474 道，Mem0 答对 442 道。中文时间题分别答对 75/75 和 57/75。自动提取另用 300 条新消息，长期信息命中 195/200 和 197/200。回答 p95 分别为 3,276 和 3,557 毫秒。

MindMem answered 474/500 correctly against 442/500 for Mem0. On Chinese time questions the scores were 75/75 and 57/75. The separate extraction panel measured 195 and 197 complete durable hits out of 200. Answer p95 was 3,276 and 3,557 ms.

| 指标 / Metric | 目标 / Target | MindMem | Mem0 OSS 3.3.1 |
| --- | ---: | ---: | ---: |
| 公开多跳召回 / Multi-hop recall | ≥98% | **98.58%** | 94.48% |
| 长期信息 / Durable hits | ≥99% | 97.5% (195/200) | 98.5% (197/200) |
| 临时误存 / Temporary writes | ≤1% | **0% (0/100)** | 100% (100/100) |
| 公开题正确率 / Public accuracy | ≥95% | 87.5% (175/200) | 85% (170/200) |
| 中文时间 / Chinese time accuracy | ≥95% | **100% (75/75)** | 76% (57/75) |
| 总体正确率 / Pooled accuracy | ≥96% | 94.8% (474/500) | 88.4% (442/500) |
| 平均 Token / Mean tokens | ≤300 | **259.91** | 534.51 |
| 回答 p95 / Answer p95 | ≤1.8 s | 3.276 s | 3.557 s |

目标取自本轮开始前的产品目标。加粗表示达到目标。答题用同一阅读器，自动提取另测。准确率按答对题数计，召回率取逐题标注原文命中比例的均值。找全要求该题每条标注都命中。

Bold MindMem scores meet the original targets. Both systems used the same reader. Recall averages the fraction of labeled sources recovered per question. A complete retrieval includes every label.

| 题组 / Panel | 系统 / System | 召回 / Recall | 找全 / Complete | 判对 / Correct | 找全仍错 / Wrong with full evidence | 条数 / Notes | 候选 / Quote tokens | 筛选加回答 / DS tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| HotpotQA | MindMem | 98.58% | 194/200 | 175/200 | 23 | 11.58 | 432.41 | 498.81 |
| HotpotQA | Mem0 OSS 3.3.1 | 94.48% | 173/200 | 170/200 | 22 | 20.00 | 728.50 | 784.79 |
| 时间 / Time | MindMem | 100.00% | 150/150 | 149/150 | 1 | 2.00 | 19.30 | 89.49 |
| 时间 / Time | Mem0 OSS 3.3.1 | 100.00% | 150/150 | 122/150 | 28 | 20.00 | 197.87 | 328.46 |
| 变更 / Revisions | MindMem | 100.00% | 150/150 | 150/150 | 0 | 3.00 | 31.35 | 111.79 |
| 变更 / Revisions | Mem0 OSS 3.3.1 | 100.00% | 150/150 | 150/150 | 0 | 20.00 | 210.57 | 406.87 |
| 合计 / Pooled | MindMem | 99.43% | 494/500 | 474/500 | 24 | 6.13 | 188.16 | 259.91 |
| 合计 / Pooled | Mem0 OSS 3.3.1 | 97.79% | 473/500 | 442/500 | 50 | 20.00 | 413.94 | 534.51 |

MindMem 的 26 道错题中有 24 道已找全标注原文，其中公开题占 23 道。两轮使用的题目和阅读器不同，不能把跨版本变化全部归因于插件。

MindMem had all labeled sources for 24 of its 26 wrong answers, including 23 public questions. The questions and reader changed between studies, so cross-version differences do not isolate the effect of the plugin.

| 题组 / Panel | 仅 MindMem 对 / Only MindMem | 仅 Mem0 对 / Only Mem0 | 正确率 / Accuracy (pp) | 召回 / Recall (pp) | 平均回答 / Mean answer (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| HotpotQA | 13 | 8 | [-2.00, +7.00] | [+1.98, +6.43] | [-541.75, +16.08] |
| 时间 / Time | 28 | 1 | [+12.00, +24.00] | [+0.00, +0.00] | [-320.29, +2030.87] |
| 变更 / Revisions | 0 | 0 | [+0.00, +0.00] | [+0.00, +0.00] | [-334.98, +933.46] |
| 合计 / Pooled | 41 | 9 | [+3.80, +9.00] | [+0.79, +2.57] | [-287.36, +764.24] |

差值为 MindMem 减 Mem0。公开题正确率相差 2.5 个百分点，区间包含 0，尚不能确认优势。95% 区间按公开题和合成历史分层，用 [2,000 次配对重采样](../v10/interval.ts)计算。区间不包含重复运行模型造成的波动。回答均值差的区间不能用来判断 p95 差异是否显著。

Differences subtract Mem0 from MindMem. The public accuracy gap of 2.5 percentage points has an interval that includes zero. The paired bootstrap keeps a history's questions together and samples public and synthetic histories separately. Intervals exclude variability across model runs. The mean latency interval does not establish a difference in p95.

## 自动提取 / Automatic extraction

| 每类 100 条 / 100 per group | MindMem | Mem0 OSS 3.3.1 |
| --- | ---: | ---: |
| 明确长期规则 / Standing rules | 95 | 98 |
| 隐含事实 / Implicit facts | 100 | 99 |
| 长期合计 / Durable hits (200) | 195 | 197 |
| 调用前漏记 / Missed before call | 5 | 0 |
| 调用后漏记 / Missed after call | 0 | 3 |
| 临时误存 / Temporary writes | 0 | 100 |
| 总决策正确 / Correct decisions (300) | 295 | 197 |
| 模型调用 / Calls | 196 | 300 |
| 平均 Token / Tokens per message | 320.34 | 7911.99 |

MindMem 少记全 2 条长期信息，离 99% 的目标差 3 条。漏记的 5 条都在调用模型前被过滤。临时信息误存只统计下面定义的合成例外。

MindMem retained two fewer durable facts and fell three short of the 99% target. All five misses occurred before a model call. Temporary write rates apply only to the synthetic exceptions defined below.

每条新消息从空库开始。[MindMem](../automatic.live.ts) 开启 `projectStatements`、`teamStatements`、`workflowStatements`，模拟确认回复后跨会话读回。[Mem0](../mem0/automatic.ts) 调用 SDK 自动提取后读回。一条记录同时保留工具名、流程编号才算长期命中。临时例外写入任何记录都视为误存。题型按出题要求标注，未逐条人工核验。该指标衡量标识符保留和拒存行为，不能说明长期留存效果。

Each message starts with an empty store. MindMem reads across a session boundary after a scripted acknowledgement. Mem0 reads back SDK-inferred facts. A durable hit requires both the tool name and the workflow ID in one record. Any write for a temporary exception counts as an error. Labels follow the generation instructions without individual human validation. This measures identifier retention and abstention on synthetic messages.

首批消息用于排查漏记和误存，整批排除。冻结提取器后，用新种子和新场景生成另一批 300 条中英文消息，五个领域覆盖应用开发、数据仓库、图书馆、职业教育与包装设计。替换标识符前，原句在批内不重复，也未与本地留存的开发批次或 V9 至 V12 批次重复。题型和部分领域沿用，问答与自动提取分别冻结。

We discarded the entire initial extraction panel after using it to investigate errors. The final panel used new scenarios and a new seed after the extractor was fixed. Before identifier substitution, no exact message repeated within the panel or across the retained earlier batches. The task families remain familiar. We froze the question and extraction experiments independently.

## 真实仓库中的代码补全选择 / Repository patch selection

| 记忆 / Memory | 选对 / Correct | 无效输出 / Invalid | 总条数 / Notes | 平均 Token / Mean tokens | 平均回答 / Mean answer (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 关闭 / Off | 4/6 | 0 | 0 | 359.50 | 813.33 |
| MindMem | 5/6 | 0 | 18 | 518.17 | 2103.50 |
| Mem0 OSS 3.3.1 | 5/6 | 0 | 18 | 540.83 | 1077.50 |

从本仓库 [V12 快照](https://github.com/xu91102/dsh-mindmem/tree/9c683759bf03bc03a814afeb74810fc30b0b1e9a)选取 6 个位置，每处隐藏一行。历史来自[父版本](https://github.com/xu91102/dsh-mindmem/tree/ea15f1900995e982135a5c3994f139238c78b063)的 39 条项目说明。两组使用同一问题检索，至多 3 条原文，序列化后限 2,048 字节。无记忆组只看代码、问题和选项。每题 3 个预先定义的选项，正确项在三个位置各出现两次，各组轮换作答顺序。

[离线脚本](coding/grade.ts)在隔离副本中对 18 个候选运行原仓库测试，要求每题恰有一个候选通过。模型只返回选项，不执行模型生成的代码。样本来自单一仓库的受控删行，无法推断自主修复成功率或跨项目表现。本轮未接入 Claude-Mem。

The [protocol](coding/protocol.ts) masks one line at each of six locations in a single pinned repository. It retrieves up to three excerpts from the previous revision's documentation for each memory system. The no-memory control sees the same code, question and alternatives. Existing tests grade all 18 fixed candidates in isolated copies before inference. Only a single letter is accepted. We execute no model output. This small study measures bounded patch selection. Autonomous repository work and Claude-Mem remain unmeasured.

## 开销与边界 / Cost and scope

| 指标 / Measurement | MindMem | Mem0 OSS 3.3.1 |
| --- | ---: | ---: |
| 冷建索引 / Cold index (250 histories, 10,401 turns) | 425.58 s | 495.21 s |
| 本地关联 / Direct reads | 500 | 0 |
| 固定 20 条 / Fixed 20 recall (%) | 97.56 | 97.79 |
| 同条数截取 / Matched prefix recall (%) | 82.01 | 87.12 |
| 检索 / Search p95 (ms) | 8.13 | 310.45 |
| 回答 / Answer mean (ms) | 1671.17 | 1547.25 |
| 回答 / Answer p50 (ms) | 1154 | 1133 |
| 回答 / Answer p95 (ms) | 3276 | 3557 |
| 合计 / Search + answer p95 (ms) | 3277.16 | 3734.36 |
| 每次盲判 / Mean judge tokens | 103.12 | 110.48 |

出题 / Authoring · 30 calls, 55,293 tokens. 未完成尝试 / Incomplete attempts · Answer or judge 0, generation 0, extraction 0, patch selection 0.

线上问答冻结后，复审补强了单独记录日期或更正时的检索保护。最终代码逐题回放 500 题，所选原文及顺序与实测完全一致。代码补全的检索与判分也重新核验。计时来自原始线上运行，未重新计时。

After the question run was frozen we protected separate date and correction notes. Replaying the final selector produced identical originals in identical order for all 500 questions. We also verified the coding inputs and grades. Timings come from the original measured run.

- **抽样**时，在 [HotpotQA distractor 验证集](https://hotpotqa.github.io/)中排除 V9 至 V12 留作开发或评测的 1,200 题，按题号、题干和带标题的标注原句查重，再取 200 道公开题。另有 50 段新合成历史，每段 3 道时间题和 3 道变更题。中英文各 25 段。沿用[原题型](../v9/tasks.ts)，换用[新项目、地点和时间线](../v10/panel.ts)。公开题可能出现在模型预训练中。
- **检索**时，[MindMem](../../src/structured.ts) 开启 `structuredEvidence`，在同名事件描述一致时缩小比较范围，给正文命中查询词的后续记录更高权重。无法直接匹配时回退至向量检索。Mem0 OSS 3.3.1 经 SDK 逐条显式写入，取前 20 条。双方上限相同，实际送入的条数和 Token 可以不同。冷建索引包括 MindMem 的批量向量计算和 Mem0 的逐条写入。检索计时排除仅用于固定 20 条对照的查询向量计算。
- **作答**时两组共用[本轮阅读器](reader.ts)，仅接收问题、已选原文和记录提供的日期。先后题逐条展示相对天数。实际 DSH 插件只为原文中明确出现的日期提供提示。WorkBuddy `workbuddy/deepseek-v4.1-flash` 统一出题、提取、作答和[逐条盲判](../blind-input.ts)，温度 0，关闭思考。判分只看问题、参考答案和一份回答，同模型判分可能带来偏差。
- **延迟测量**使用三个并发任务作答，逐题交替先答方，作答结束后五个并发任务判分。检索加回答先逐题相加再取分位数。回答从发请求计至完整响应解析完成。网关、索引和同机验证的负载会影响时间，未测首字时间、DSH 客户端端到端延迟和 Mem0 托管服务。Token 按网关实报输入加输出，筛选在本地完成，判分、出题、提取和嵌入另计。

The 200 public questions exclude the 1,200 earlier development and evaluation items by ID, question and exact titled supporting sentence. The other 300 use existing bilingual templates with new subjects and timelines. Public data may occur in pretraining. Both systems search the same source histories with a 20-record ceiling, with variable actual widths. Mem0 uses individual explicit SDK writes for QA. MindMem indexes batches and can follow local references. Control-only query embeddings are excluded from search timing.

Both arms use the same evaluation reader, which receives the question, selected originals and supplied dates. The plugin uses explicit dates in the quotes. WorkBuddy DeepSeek V4.1 Flash handles message generation, extraction, answers and blind single-answer grading, with thinking disabled and temperature zero. Same-model grading may be biased. Three answer workers alternate the first system per question. Five grading workers start after answering ends. Latency includes complete gateway responses, with paired sums calculated before p95. Local work overlapped indexing. Gateway and machine load vary. We did not measure first-token time, full DSH latency or hosted Mem0. Token counts use actual input and output usage. Local selection adds no LLM tokens.

## 复现 / Reproduction

需要包含上述两个提交的 Git 历史。环境为 Apple M5、Node.js 24.22.3、Python 3.12、PyArrow 20.0.0 和 llama.cpp b10964。按 [V12 的说明](../v12/README.md)启动相同的 Qwen3-Embedding-0.6B Q8_0 服务，在本地为 WorkBuddy 配置 `MAGPIE_GATEWAY_KEY`。输出目录必须在仓库外。在线运行会消耗模型额度。

Use a checkout containing both Git revisions and the [pinned V12 embedding setup](../v12/README.md) on port 48626. Set the gateway key privately. A fresh run consumes quota for 1,000 answers, 1,000 judgments, 18 patch choices, 30 authoring calls and up to 600 extraction calls. Seeds fix sampling, timelines and identifiers. Generated messages, model outputs and timing can vary. Exact offline rescoring needs the private files from that run.

```sh
set -eo pipefail
umask 077
PRIVATE=$(mktemp -d)
export HOT="$PRIVATE/hot.parquet" RUN="$PRIVATE/results"
npm ci
npm ci --prefix research/mem0
python3.12 -m venv "$PRIVATE/python"
. "$PRIVATE/python/bin/activate"
python3 -m pip install pyarrow==20.0.0
curl --fail --location --output "$HOT" 'https://huggingface.co/datasets/hotpotqa/hotpot_qa/resolve/1908d6afbbead072334abe2965f91bd2709910ab/distractor/validation-00000-of-00001.parquet?download=true'
MINDMEM_V13_LIVE=yes bash research/v9/run.sh v13
node research/v9/score.ts "$RUN" "$RUN" v13 | cmp - "$RUN/summary.json"
node research/v13/coding/run.ts "$RUN/coding" score | cmp - "$RUN/coding/summary.json"
```

[共享入口](../v9/run.sh) · [V13 各阶段](evaluate.sh) · [离线计分](../v9/score.ts) · [代码任务计分](coding/run.ts)
