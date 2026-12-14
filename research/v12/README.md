# V12 · 日期推理、自动提取与回答开销 / Calendar reasoning, extraction and answer cost

[中文首页](../../README.zh-CN.md) · [English overview](../../README.md) · [最终汇总 / Summary](summary.json) · [复现脚本 / Runner](run.sh) · [V11](../v11/README.md)

500 道新题中，MindMem 答对 463 题，Mem0 OSS 3.3.1 答对 419 题。MindMem 的筛选加回答平均用量为 268.45 Token，低于 300。公开题答对 181/200，比 Mem0 多 10 题，距 92% 还差 3 题。公开题单独计算平均为 477.22 Token。

MindMem 检索 p95 为 4.20 毫秒，但网关回答 p95 为 3,388 毫秒，比 Mem0 慢 105 毫秒，未达到 1,800 毫秒。检索加回答 p95 分别为 3,388.11 和 3,441.29 毫秒。两边的平均回答耗时差区间跨零。

中文时间题答对 63/75，低于上一轮的 66/75。中英文共 100 道间隔题全部判对，50 道先后题答对 33 道。两轮的题目、阅读器和网关负载有变化，不能单独归因于排序。

MindMem answered 463 of 500 questions correctly against 419 for Mem0 OSS 3.3.1. Mean selection and answer usage met the 300-token goal at 268.45 tokens. It averaged 477.22 on public questions alone. MindMem scored 181/200 on the public panel, ten more correct than Mem0 and three short of 92%.

Search p95 was 4.20 ms for MindMem. Gateway answer p95 reached 3,388 ms, 105 ms slower than Mem0 and above 1,800 ms. Search plus answer p95 was 3,388.11 ms for MindMem and 3,441.29 ms for Mem0. The interval for mean answer time includes zero.

MindMem scored 63/75 on Chinese time questions, down from 66/75 in V11. It got all 100 elapsed-day questions right across both languages and 33/50 ordering questions right. The question panel, shared reader and load changed between runs, so the effect of ranking alone remains uncertain.

最终新消息中，MindMem 和 Mem0 分别命中 177/200 和 186/200 条长期信息，均未达到 99%。MindMem 漏记 23 条，其中 12 条未调用模型，另有 11 条在调用后未命中。两边临时误存分别为 0/100 和 99/100。严格过滤减少了临时误存，长期提取仍落后。

On the final fresh messages, MindMem retained both identifiers in 177/200 durable cases and Mem0 in 186/200. Both missed the 99% target. MindMem missed 12 before a model call and 11 after a call. It wrote 0/100 temporary exceptions against 99/100 for Mem0. The trade-off is lower durable recall for MindMem.

## 证据与回答 / Evidence and answers

| 题组 / Panel | 系统 / Engine | 召回 / Recall | 找全 / Complete | 判对 / Correct | 条数 / Notes | 候选 / Quote tokens | 筛选加回答 / DS tokens |
|---|---|---:|---:|---:|---:|---:|---:|
| HotpotQA | MindMem | 97.58% | 189/200 | 181/200 | 10.63 | 395.80 | 477.22 |
| HotpotQA | Mem0 OSS | 93.25% | 169/200 | 171/200 | 20.00 | 751.60 | 824.63 |
| 时间 / Time | MindMem | 100.00% | 150/150 | 133/150 | 5.33 | 56.27 | 144.94 |
| 时间 / Time | Mem0 OSS | 100.00% | 150/150 | 101/150 | 20.00 | 204.79 | 331.66 |
| 变更 / Revisions | MindMem | 100.00% | 150/150 | 149/150 | 3.00 | 33.97 | 113.61 |
| 变更 / Revisions | Mem0 OSS | 100.00% | 150/150 | 147/150 | 20.00 | 223.07 | 407.55 |
| 合计 / Pooled | MindMem | 99.03% | 489/500 | 463/500 | 6.75 | 185.39 | 268.45 |
| 合计 / Pooled | Mem0 OSS | 97.30% | 469/500 | 419/500 | 20.00 | 429.00 | 551.62 |

差值均为 MindMem 减 Mem0。区间跨零时，无法据此判定稳定领先。 / Differences use MindMem minus Mem0. Intervals crossing zero are inconclusive.

| 题组 / Panel | 仅 MindMem 对 / Only MindMem | 仅 Mem0 对 / Only Mem0 | 答对率差 / Accuracy (pp, 95%) | 召回率差 / Recall (pp, 95%) | 平均回答耗时差 / Answer (ms, 95%) |
|---|---:|---:|---:|---:|---:|
| HotpotQA | 17 | 7 | +5.00 [+0.50, +9.50] | +4.33 [+2.04, +6.79] | -181.40 [-478.99, +65.64] |
| 时间 / Time | 40 | 8 | +21.33 [+12.67, +30.67] | +0.00 [+0.00, +0.00] | -1.81 [-194.45, +207.54] |
| 变更 / Revisions | 3 | 1 | +1.33 [-1.33, +4.00] | +0.00 [+0.00, +0.00] | +232.54 [+36.99, +432.98] |
| 合计 / Pooled | 60 | 16 | +8.80 [+5.40, +12.00] | +1.73 [+0.82, +2.63] | -3.34 [-149.85, +125.68] |

中文时间题 / Chinese temporal · MindMem 63/75, Mem0 49/75. 英文时间题 / English temporal · MindMem 70/75, Mem0 52/75.

公开题中，证据已找全但仍判错的题数为 MindMem 13、Mem0 12。 / On public questions the judge rejected 13 MindMem and 12 Mem0 answers even with every labeled source present.

## 目标与开销 / Targets and cost

| 指标 / Metric | 目标 / Goal | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|---:|
| 公开题证据召回 / Public recall | ≥95% | 97.58% | 93.25% |
| 公开题正确率 / Public accuracy | ≥92% | 90.50% | 85.50% |
| 隐含事实 / Implicit hits | — | 90% | 92% |
| 长期信息 / Durable hits | ≥99% | 88.50% | 93.00% |
| 临时误存 / Temporary writes | ≤1% | 0% | 99% |
| 全部题目平均用量 / Mean selection + answer | ≤300 | 268.45 | 551.62 |
| 回答 / Answer p95 | ≤1,800 ms | 3,388.00 ms | 3,283.00 ms |

| 实测开销 / Measurement | MindMem | Mem0 OSS |
|---|---:|---:|
| 冷建索引 / Cold index (250 histories, 9,800 turns) | 347.19 s | 391.41 s |
| 直接关联命中 / Local subject reads | 500/500 | 0/500 |
| 检索 / Search mean, p50, p95 | 1.18 / 0.57 / 4.20 ms | 95.11 / 81.16 / 193.78 ms |
| 回答 / Answer mean, p50, p95 | 1,449.20 / 1,147.00 / 3,388.00 ms | 1,452.54 / 1,159.00 / 3,283.00 ms |
| 检索加回答 / Search + answer mean, p95 | 1,450.38 / 3,388.11 ms | 1,547.65 / 3,441.29 ms |
| 另计判分 / Separate judge tokens | 106.45 | 109.33 |
| 固定 20 条召回 / Fixed 20 recall | 97.58% | 97.30% |
| 同条数截取 / Matched width prefix | 80.37% | 88.18% |

## 自动提取 / Automatic extraction

| 每类 100 条 / 100 per class | MindMem | Mem0 OSS |
|---|---:|---:|
| 明示规则 / Standing rules | 87/100 | 94/100 |
| 隐含事实 / Implicit facts | 90/100 | 92/100 |
| 长期信息完整命中 / Durable hits | 177/200 | 186/200 |
| 调用前漏记 / Missed before call | 12 | 0 |
| 调用后漏记 / Missed after call | 11 | 14 |
| 临时误存 / Temporary writes | 0/100 | 99/100 |
| 正确决策 / Correct decisions | 277/300 | 187/300 |
| 提取调用 / Extraction calls | 188 | 300 |
| 每条平均用量 / Mean DS tokens | 249.22 | 7,912.21 |

出题 / Authoring · 30 calls, 51,561 DS tokens. 未完成尝试 / Incomplete attempts · 0 answer or judge, 0 generation, 0 extraction.

## 先后顺序专项 / Event ordering

在主试验之外，用 100 道新题对比两种阅读提示。中英文各 50 题，每题都展示两个项目的 12 条完整记录。按重复句式合并和按相对天数逐行排列分别答对 82 / 93 题，中文分别答对 33 / 43 题。该实验不涉及检索，不计入双方 500 题成绩。

This [separate experiment](ordering.ts) followed the ordering errors in the main study. It compares two prompts on the same 100 fresh histories, with 12 complete notes each. The original prompt groups repeated sentence patterns. The [chronological prompt](chronology.ts) lists individual events with elapsed days. Both the instructions and encoding change. This comparison covers reading only and does not affect the engine scores.

| 按句式合并 / 逐条时间线 · Grouped / chronological | 判对 / Correct | 名称完全匹配 / Exact name | 平均回答 Token / Mean DS |
|---|---:|---:|---:|
| 中文 / Chinese (50) | 33 / 43 | 18 / 43 | 223.78 / 204.8 |
| 英文 / English (50) | 49 / 50 | 48 / 50 | 242.1 / 196.38 |
| 总计 / Combined (100) | 82 / 93 | 66 / 93 | 232.94 / 200.59 |

先发生的项目在每种语言中各有一半排在问题首位。两种提示在各语言内交替先答，统一用同一个 WorkBuddy 模型回答和独立盲判。完全匹配只忽略首尾空白和大小写。未完成尝试为 0 次。[专项汇总](ordering.json)。

The earlier project appears first in half of each language's questions. Prompt order alternates within each language. Both prompts use the same WorkBuddy model for answers and separate blind judgments. Exact name ignores case and surrounding whitespace. [Separate report](ordering.json).

## 盲测方法 / Holdout protocol

[公开题](https://hotpotqa.github.io/)取自 HotpotQA distractor 验证集。[预处理](../v9/prepare.py)要求 20 至 128 条互异原句、标注完整且跨至少两个标题。[抽样](../v9/tasks.ts)排除 V9、V10 各 400 道和 V11 的 200 道公开题，按题号、题干、带标题的标注原句去重，再按新种子取 200 题。模型预训练可能见过这些公开材料。[合成题](../v10/panel.ts)沿用已有题型，换用新项目名、地点和时间线。中英文各 25 段历史，每段包含 6 个项目的 36 条记录、3 道时间题和 3 道变更题。共 500 题，等权计分。模板题比自然对话规整，公开题单列。

The [public split](https://huggingface.co/datasets/hotpotqa/hotpot_qa/tree/1908d6afbbead072334abe2965f91bd2709910ab/distractor) excludes IDs, question texts and exact titled supporting sentences from the 1,000 V9, V10 and V11 development and evaluation questions. Sampling also prevents repeats within the 200 fresh questions. Pretraining may include the public material. Another 300 questions use familiar templates on 50 new bilingual histories. No question text or exact labeled sentence in this run appeared in those earlier panels. Ranking and reading were fixed before the question run. The extractor was fixed separately before the final message run.

[排序](../v9/rank.ts)只看问题和同一批原文，每题最多 20 条。MindMem 的 `structuredEvidence` 优先使用[标题引用和重复专名](../../src/structured.ts)。标题模式只传播一次相关度，降低重复覆盖同一组词的弱相关主题和长记录的排序权重，优先保留指向高相关主题的原句，最多取 19 条。不能直接匹配时走自适应向量检索。Mem0 OSS 3.3.1 经 SDK 逐条显式写入，搜索前 20 条。召回率是逐题标注命中比例的均值，找全要求该题所有标注都命中。候选 Token 按 o200k_base 逐条计原文。

MindMem scores links in both directions once, favors references to strong matches, downweights longer quotes and weak subjects that add no new query terms, and falls back to adaptive vector retrieval when no direct route applies. Mem0 uses explicit SDK writes and top 20. Recall is the average fraction of labeled sources found per question. Complete requires every labeled source. Quote tokens sum o200k_base over originals. Two controls measure retrieval only. `fixed20RecallPct` uses the fixed 20 MindMem vector ranking or Mem0 top 20. `sameWidthPrefixRecallPct` truncates each control to the number of originals MindMem selected for that question.

双方使用[同一阅读提示](reader.ts)，按标题合并重复前缀，组内保留原文顺序。对于自带事件日期的记录，间隔题将最早日期设为第 0 天，先后题合并只有项目名不同的相同句式，保留每条原文与日期的对应关系。该阅读器只用于评测。实际 DSH 插件在独立问题中可按已展示原文里的完整日期补充相对天数。它不会把消息时间当成事件日期，原文优先占用上下文预算。专项对照后增加了日期排序。仅当每条入选原文都有唯一明确日期，且附注能完整放下时才重排，保留同日顺序。此功能单独做插件测试。筛选不用大模型，筛选加回答取网关实报输入和输出。出题、提取、判分和嵌入另计。WorkBuddy 的 `workbuddy/deepseek-v4.1-flash` 统一负责生成消息、提取、回答和[判分](../blind-input.ts)，温度为 0，关闭思考。逐条判分时只看问题、标准答案和本次回答，不提供引擎名或另一方答案。同模型判分可能有偏差。差值区间按公开题和合成历史分层，整段历史一起抽样。

Both arms use an identical benchmark reader. It groups verbatim sentences under a shared title prefix, represents duration inputs as offsets from the earliest dated record, and groups repeated event descriptions for ordering questions. The dates and originals can be reconstructed. This benchmark supplies event dates and measures a shared reader. The [DSH helper](../../src/calendar.ts) separately uses explicit dates in displayed quotes if space remains. Message timestamps do not establish event dates. After the diagnostic we added chronological display to DSH for records with one explicit date each, with ties kept stable. The display change was tested separately and does not take part in extraction or in the reader scores. Selection uses no LLM calls. Usage counts reported answer input and output. Generation, extraction, judging and embeddings are separate. WorkBuddy DS V4.1 Flash generates the messages, extracts facts, answers and grades one answer at a time against its reference without engine names or competing answers. The same model may share biases across these tasks. [Intervals](../v10/interval.ts) use 2,000 paired bootstrap draws, sampling public questions and synthetic histories separately and keeping each history together. They do not cover variability across model runs.

每段历史交替建索引的先后顺序，共用本机 Qwen3 嵌入服务。即使本地直接命中也计入 MindMem 批量嵌入原文的建索引时间。检索只计所选路径的向量和排序。回答耗时为网关请求发出到客户端解析响应的时间。检索加回答逐题相加后取分位数。实测时部分索引与本机检查、开发批次提取和问答重叠。三个并发任务逐题交替先答方，所有回答完成后五个并发任务判分，期间没有并行出题或提取。提取改动与问答独立，最终提取在问答和判分全部完成后启动。机器及网关负载会影响延迟。

Cold indexing includes batched document embeddings for MindMem and individual SDK writes for Mem0. Search times exclude control-only vectors. Indexing overlapped with local checks, development extraction and part of the answer run. Three workers alternate which engine answers first. Five workers grade only after all answers finish. We kept message generation and extraction traffic separate from both phases. Gateway time runs from request dispatch to parsing a complete response. Search plus answer sums the stages per question. Live DSH also verifies originals and enforces context limits. These measurements exclude hosted Mem0 and end-to-end DSH latency. [Year and scale tests](../v9/README.md) remain V9 results.

## 提取方法 / Extraction protocol

[出题脚本](../v9/generate.ts)在规则和提示固定后生成软件库维护、科研计算、职业培训、纪录片制作与公共交通检修五个领域的中英文消息。第一批实测暴露了审批核验、演示、条件触发等漏筛，转为开发集。最终评测另取一整批新消息，更换场景描述和随机种子，保留相近领域与题型。替换标识符前核对了 300 条消息，组内无重复，与保留的开发批次及 V9 至 V11 批次均无完全相同的原句。每条从空库开始。[MindMem](../automatic.live.ts) 开启 `projectStatements`、`teamStatements`、`workflowStatements`，模拟普通确认回复后跨会话读回。[Mem0](../mem0/automatic.ts) 使用 SDK 自动推断并读回。长期命中要求同一条记录同时保留工具名和流程编号，临时例外写入任何记录都算误存。标签来自出题要求，未经逐条人工核验。

The first extraction run exposed missed procedures, including rights reviews and demonstrations. It became development data. After freezing the extractor, we replaced that entire panel for both engines. The final run used a fresh seed and new descriptions of related sectors covering software libraries, research computing, vocational training, documentary production and transit maintenance. The task templates are familiar. No exact message repeated within or across the final panel and the retained earlier batches before identifier substitution. Each engine starts with an empty store per message. MindMem reads project originals across a session change after a scripted acknowledgement. Mem0 reads saved facts after SDK inference. A durable hit requires both identifiers in one record. Any saved record on a temporary exception counts as an error under this policy. Correct decisions add durable hits and temporary abstentions. These synthetic checks measure identifier retention and abstention with generator-assigned labels. They do not establish general semantic accuracy or retention over time.

漏记按是否发起模型调用拆分。调用后漏记包含模型未提议保存和未通过插件校验等情形，日志不能区分所有具体原因。

Misses are split by whether the extractor called the model. A miss after a call may reflect abstention or local validation. The logs cannot distinguish every cause.

实测后补强了授权、拒绝和保留周期的判断。对最终 300 条消息逐条离线比较，四项本地判断均未变化。旧版 15 条漏筛也全部通过本地准入，未重新计为模型写入成功。

Post-run checks tightened handling of grants, refusals and retention periods. We replayed the local refusal, write exclusion, time scope and classification checks on all 300 messages. None of those decisions changed. The 15 missed V11 examples now pass local screening. Their live scores remain unchanged.

## 复现 / Reproduction

环境与 [V9](../v9/README.md) 相同，Apple M5、Node 24.22.3、Python 3.12、PyArrow 20.0.0、llama.cpp b10964。[Qwen3-Embedding-0.6B Q8_0](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/tree/370f27d7550e0def9b39c1f16d3fbaa13aa67728) 的 SHA-256 为 `06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439`。先在模型目录单独启动服务，再回仓库根目录执行第二组命令。请依许可使用公开数据。

Start the pinned embedding server in a separate terminal from the model directory. Configure `MAGPIE_GATEWAY_KEY` privately for the [local WorkBuddy gateway](../live-gateway.ts) on port 3425. Run the second block from the checkout root.

```sh
llama-server --embedding --pooling last -np 1 -c 8192 --port 48626 -m Qwen3-Embedding-0.6B-Q8_0.gguf -ngl 99 -b 8192 -ub 8192 --host 127.0.0.1 --no-webui
```

**在线复跑消耗额度**，含主试验各 1,000 次回答和判分、附加顺序题各 200 次回答和判分、30 次出题、至多 600 次正常提取。仓库只保留最终汇总与脚本。复现脚本依次跑完各阶段。固定种子控制题目抽样、时间线和标识符，重新生成的消息、答案、判分和延迟会变化。原始记录保存在仓库外，精确复算需要对应那次的记录。复跑 V11 的历史提取提示和规则请使用提交 `50c2b20`。

**Live calls incur usage.** The runner executes stages sequentially outside the checkout. Seeds fix the public sample, timelines and identifier substitutions. Generated text, quality scores and timing can vary. Recomputing an exact report requires that run's private files. The last two commands check both reports offline. For the historical V11 extraction code use commit `50c2b20`.

```sh
umask 077
PRIVATE=$(mktemp -d)
export HOT="$PRIVATE/hot.parquet" RUN="$PRIVATE/results"
npm ci
npm ci --prefix research/mem0
python3.12 -m venv "$PRIVATE/python"
. "$PRIVATE/python/bin/activate"
python3 -m pip install pyarrow==20.0.0
curl --fail --location --output "$HOT" 'https://huggingface.co/datasets/hotpotqa/hotpot_qa/resolve/1908d6afbbead072334abe2965f91bd2709910ab/distractor/validation-00000-of-00001.parquet?download=true'
MINDMEM_V12_LIVE=yes bash research/v12/run.sh
node research/v9/score.ts "$RUN" "$RUN" v12 | cmp - "$RUN/summary.json"
node research/v12/ordering.ts "$RUN" score | cmp - "$RUN/ordering.json"
```
