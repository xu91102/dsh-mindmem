# V11 · 多跳问答、开销与自动提取 / Multi-hop answers, cost and extraction

[中文首页](../../README.zh-CN.md) · [English overview](../../README.md) · [最终汇总 / Summary](summary.json) · [复现脚本 / Runner](run.sh) · [V10](../v10/README.md)

MindMem 在 500 道新题上答对 459 题，Mem0 OSS 3.3.1 答对 418 题。筛选加回答平均少用 43.13% 的 DS Token。公开题多答对 8 题，但答对率差的 95% 区间为 −0.5 至 +8.5 个百分点，不能确认稳定领先。平均回答耗时差的区间也跨零。总体回答 p95 慢 610 毫秒，检索加回答的 p95 慢 420.36 毫秒。

MindMem answered 459 of 500 questions correctly against 418 for Mem0 OSS 3.3.1, using 43.13% fewer DS tokens for selection and answering. On the public subset, MindMem answered eight more questions correctly. The 95% interval for the accuracy gap spans −0.5 to +8.5 percentage points. The interval for mean answer time also crosses zero. Overall p95 was 610 ms slower for answers and 420.36 ms slower for search plus answer.

公开题召回率 97.67%、答对率 84.5%、总体每题 354.38 Token 和回答 p95 3,678 毫秒均未达目标。与 [V10](../v10/README.md) 相比，时间题从 150 题全对变为答对 140 题。两次用题、阅读提示和负载均有变化，无法单独归因于排序。

Public recall of 97.67%, public accuracy of 84.5%, pooled usage of 354.38 tokens per question and p95 answer time of 3,678 ms missed the targets below. Temporal accuracy was 140/150 against 150/150 in V10. The question panel, shared reader and load changed between runs, so the impact of ranking alone is unknown.

另测 300 条新消息，MindMem 和 Mem0 分别命中 185/200 和 189/200 条长期信息，临时误存分别为 0/100 和 100/100。

On 300 additional messages, MindMem retained both identifiers on 185/200 durable inputs and stored 0/100 temporary exceptions. Mem0 retained both on 189/200 and stored 100/100 temporary exceptions.

## 证据与回答 / Evidence and answers

| 题组 / Panel | 系统 / Engine | 召回 / Recall | 找全 / Complete | 判对 / Correct | 条数 / Notes | 候选 / Quote tokens | 筛选加回答 / DS tokens |
|---|---|---:|---:|---:|---:|---:|---:|
| HotpotQA | MindMem | 97.67% | 191/200 | 169/200 | 13.94 | 539.12 | 630.82 |
| HotpotQA | Mem0 OSS | 94.79% | 175/200 | 161/200 | 20.00 | 733.87 | 809.43 |
| 时间 / Time | MindMem | 100.00% | 150/150 | 140/150 | 5.33 | 54.80 | 189.23 |
| 时间 / Time | Mem0 OSS | 100.00% | 150/150 | 108/150 | 20.00 | 200.61 | 487.92 |
| 变更 / Revisions | MindMem | 100.00% | 150/150 | 150/150 | 3.00 | 33.08 | 150.93 |
| 变更 / Revisions | Mem0 OSS | 100.00% | 150/150 | 149/150 | 20.00 | 217.95 | 509.99 |
| 合计 / Pooled | MindMem | 99.07% | 491/500 | 459/500 | 8.07 | 242.01 | 354.38 |
| 合计 / Pooled | Mem0 OSS | 97.92% | 475/500 | 418/500 | 20.00 | 419.11 | 623.15 |

差值均为 MindMem 减 Mem0。区间跨零时，无法据此判定稳定领先。 / Differences use MindMem minus Mem0. Intervals crossing zero are inconclusive.

| 题组 / Panel | 仅 MindMem 对 / Only MindMem | 仅 Mem0 对 / Only Mem0 | 答对率差 / Accuracy (pp, 95%) | 召回率差 / Recall (pp, 95%) | 平均回答耗时差 / Answer (ms, 95%) |
|---|---:|---:|---:|---:|---:|
| HotpotQA | 15 | 7 | +4.00 [-0.50, +8.50] | +2.88 [+0.21, +5.38] | +37.96 [-182.46, +258.40] |
| 时间 / Time | 33 | 1 | +21.33 [+14.67, +28.00] | +0.00 [+0.00, +0.00] | +4.20 [-233.95, +239.15] |
| 变更 / Revisions | 1 | 0 | +0.67 [+0.00, +2.00] | +0.00 [+0.00, +0.00] | +149.92 [-38.29, +342.15] |
| 合计 / Pooled | 49 | 8 | +8.20 [+5.40, +11.00] | +1.15 [+0.12, +2.20] | +61.42 [-65.58, +197.79] |

公开题中，证据已找全但仍判错的题数为 MindMem 25、Mem0 26。 / On public questions the judge rejected 25 MindMem and 26 Mem0 answers even with every labeled source present.

## 目标与开销 / Targets and cost

| 指标 / Metric | 目标 / Goal | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|---:|
| 公开题证据召回 / Public recall | ≥99% | 97.67% | 94.79% |
| 公开题正确率 / Public accuracy | ≥92% | 84.50% | 80.50% |
| 隐含事实 / Implicit hits | ≥99% | 92% | 94% |
| 长期信息 / Durable hits | ≥99% | 92.50% | 94.50% |
| 临时误存 / Temporary writes | ≤1% | 0% | 100% |
| 全部题目平均用量 / Mean selection + answer | ≤300 | 354.38 | 623.15 |
| 回答 / Answer p95 | ≤1,800 ms | 3,678.00 ms | 3,068.00 ms |

| 实测开销 / Measurement | MindMem | Mem0 OSS |
|---|---:|---:|
| 冷建索引 / Cold index (250 histories, 10,025 turns) | 444.12 s | 517.90 s |
| 直接关联命中 / Local subject reads | 500/500 | 0/500 |
| 检索 / Search mean, p50, p95 | 2.37 / 1.06 / 6.79 ms | 145.21 / 114.99 / 313.27 ms |
| 回答 / Answer mean, p50, p95 | 1,478.27 / 1,208.00 / 3,678.00 ms | 1,416.85 / 1,151.00 / 3,068.00 ms |
| 检索加回答 / Search + answer mean, p95 | 1,480.64 / 3,690.47 ms | 1,562.06 / 3,270.11 ms |
| 另计判分 / Separate judge tokens | 101.45 | 103.15 |
| 固定 20 条召回 / Fixed 20 recall | 97.52% | 97.92% |
| 同条数截取 / Matched width prefix | 81.30% | 90.65% |

## 自动提取 / Automatic extraction

| 每类 100 条 / 100 per class | MindMem | Mem0 OSS |
|---|---:|---:|
| 明示规则 / Standing rules | 93/100 | 95/100 |
| 隐含事实 / Implicit facts | 92/100 | 94/100 |
| 长期信息完整命中 / Durable hits | 185/200 | 189/200 |
| 临时误存 / Temporary writes | 0/100 | 100/100 |
| 正确决策 / Correct decisions | 285/300 | 189/300 |
| 提取调用 / Extraction calls | 186 | 300 |
| 每条平均用量 / Mean DS tokens | 226.54 | 7,912.14 |

出题 / Authoring · 30 calls, 56,194 DS tokens. 未完成尝试 / Incomplete attempts · 0 answer or judge, 0 generation, 0 extraction.

## 盲测方法 / Holdout protocol

[公开题](https://hotpotqa.github.io/)取自 HotpotQA distractor 验证集。[预处理](../v9/prepare.py)要求 20 至 128 条互异原句、标注完整且跨至少两个标题。[抽样](../v9/tasks.ts)排除 V9 和 V10 各自开发与实测的 400 道公开题，按题号、题干、带标题的标注原句去重，再按新种子取 200 题。模型预训练可能见过这些公开材料。[合成题](../v10/panel.ts)沿用已有题型，换用新项目名、地点和时间线。中英文各 25 段历史，每段包含 6 个项目的 36 条记录、3 道时间题和 3 道变更题。共 500 题，等权计分。模板题比自然对话规整，公开题单列。

The [public split](https://huggingface.co/datasets/hotpotqa/hotpot_qa/tree/1908d6afbbead072334abe2965f91bd2709910ab/distractor) excludes IDs, question texts and exact titled supporting sentences from the 800 V9 and V10 development and evaluation questions. Sampling also prevents repeats within the 200 fresh questions. Pretraining may include the public material. Another 300 questions use familiar templates on 50 new bilingual histories. No question text or exact labeled sentence in this run appeared in those earlier panels. Ranking and reading were fixed before the question run. The extractor was fixed separately before the final message run.

[排序](../v9/rank.ts)只看问题和同一批原文，每题最多 20 条。MindMem 的 `structuredEvidence` 优先使用[标题引用和重复专名](../../src/structured.ts)。标题模式只传播一次相关度，结合次高主题分数筛去弱相关记录，最多取 19 条。不能直接匹配时走自适应向量检索。Mem0 OSS 3.3.1 经 SDK 逐条显式写入，搜索前 20 条。召回率是逐题标注命中比例的均值，找全要求该题所有标注都命中。候选 Token 按 o200k_base 逐条计原文。

MindMem scores links in both directions once, filters weak matches in titled records and falls back to adaptive vector retrieval when no direct route applies. Mem0 uses explicit SDK writes and top 20. Recall is the average fraction of labeled sources found per question. Complete requires every labeled source. Quote tokens sum o200k_base over originals. Two controls measure retrieval only. `fixed20RecallPct` uses the fixed 20 MindMem vector ranking or Mem0 top 20. `sameWidthPrefixRecallPct` truncates each control to the number of originals MindMem selected for that question.

双方使用[同一阅读提示](reader.ts)，按标题合并重复前缀，组内保留原文顺序。时间记录按日期排序并标相对天数。该阅读器仅用于评测。筛选不用大模型，筛选加回答取网关实报输入和输出。出题、提取、判分和嵌入另计。WorkBuddy 的 `workbuddy/deepseek-v4.1-flash` 统一负责生成消息、提取、回答和[判分](../blind-input.ts)，温度为 0，关闭思考。逐条判分时只看问题、标准答案和本次回答，不提供引擎名或另一方答案。同模型判分可能有偏差。差值区间按公开题和合成历史分层，整段历史一起抽样。

Both arms use an identical benchmark reader. It groups verbatim sentences under a shared title prefix, or orders dated originals with relative day offsets. Selection uses no LLM calls. Usage counts reported answer input and output. Generation, extraction, judging and embeddings are separate. WorkBuddy DS V4.1 Flash generates the messages, extracts facts, answers and grades one answer at a time against its reference without engine names or competing answers. The same model may share biases across these tasks. [Intervals](../v10/interval.ts) use 2,000 paired bootstrap draws, sampling public questions and synthetic histories separately and keeping each history together. They do not cover variability across model runs.

每段历史交替建索引先后，共用本机 Qwen3 嵌入服务。即使直接命中也计入 MindMem 批量嵌入原文的建索引时间。检索计所选路径的向量和排序，不计专为对照组补算的向量。回答只计网关调用。检索加回答逐题相加后取分位数。实测时建索引与本机检查、开发批次提取及部分问答重叠。问答并发 4，逐题交替先答方。问答期间改进的提取规则不参与检索、回答或判分。最终提取在两边问答和判分全部结束后启动。机器和网关负载会影响延迟。

Cold indexing includes batched document embeddings for MindMem and individual SDK writes for Mem0. Search times exclude control-only vectors. Four workers alternate which engine answers first. Indexing overlapped with local checks, development extraction and part of the answer run. Extraction changes during reading were isolated from retrieval, answering and grading. The final extraction run followed all question pairs and judgments. Gateway time excludes client overhead. Search plus answer time sums those stages per question. Live DSH also verifies originals and enforces context limits. The measurements exclude hosted Mem0 and end-to-end DSH latency. [Year and scale tests](../v9/README.md) remain V9 results.

## 提取方法 / Extraction protocol

[出题脚本](../v9/generate.ts)在规则和提示固定后生成移动应用发布、值班响应、科技馆演示、翻译授权和食品配送五个领域的消息。先前两批消息用于修复漏记、误放行和版权手续被误判为授权的问题，均未计入最终结果。最终批沿用相近领域及题型，另换场景描述与随机种子。替换标识符前核对了 300 条中英文消息，组内无重复，与开发批次及 V9、V10 留存批次无完全相同的原句。每条从空库开始。[MindMem](../automatic.live.ts) 开启 `projectStatements`、`teamStatements`、`workflowStatements`，模拟普通确认回复后跨会话读回。[Mem0](../mem0/automatic.ts) 使用 SDK 自动推断并读回。长期命中要求同一条记录同时保留工具名和流程编号，临时例外写入任何记录都算误存。标签来自出题要求，未经逐条人工核验。

The final panel covers mobile app releases, on-call engineering, science center demonstrations, translation permissions and food distribution. Two earlier batches informed the extraction rules, including a fix for rejecting ordinary rights administration. The final run used new messages, sector descriptions and a fresh seed in related domains. It tests new examples within familiar task types. No exact message repeated within or across the final panel and the retained earlier batches before identifier substitution. Each engine starts with an empty store per message. MindMem reads project originals across a session change after a scripted acknowledgement. Mem0 reads saved facts after SDK inference. A durable hit requires both identifiers in one record. Any saved record on a temporary exception counts as an error under this policy. Correct decisions add durable hits and temporary abstentions. These synthetic checks measure identifier retention and abstention with generator-assigned labels. They do not establish general semantic accuracy or retention over time.

实测后收紧了拒绝保存、有效期和实际授予访问权限的判断。离线逐条比对最终 300 条输入，拒绝、跳过写入、临时范围和分类路径四项判断均未改变。表中保留实测原值。新增反例只做了本地测试。

After the live run, additional refusal, expiry and access-grant checks were added. Offline comparison on all 300 final messages found no change in refusal detection, write eligibility, temporary scope or classifier routing. The tables retain the original measurements. The added edge cases were tested locally.

## 复现 / Reproduction

环境与 [V9](../v9/README.md) 相同，Apple M5、Node 24.22.3、Python 3.12、PyArrow 20.0.0、llama.cpp b10964。[Qwen3-Embedding-0.6B Q8_0](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/tree/370f27d7550e0def9b39c1f16d3fbaa13aa67728) 的 SHA-256 为 `06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439`。先在模型目录单独启动服务，再回仓库根目录执行第二组命令。请依许可使用公开数据。

Start the pinned embedding server in a separate terminal from the model directory. Configure `MAGPIE_GATEWAY_KEY` privately for the [local WorkBuddy gateway](../live-gateway.ts) on port 3425. Run the second block from the checkout root.

```sh
llama-server --embedding --pooling last -np 1 -c 8192 --port 48626 -m Qwen3-Embedding-0.6B-Q8_0.gguf -ngl 99 -b 8192 -ub 8192 --host 127.0.0.1 --no-webui
```

**在线复跑消耗额度**，含 1,000 次回答、1,000 次判分、30 次出题、至多 600 次正常提取。仓库只保留最终汇总与脚本。复现脚本依次跑完各阶段。固定种子控制题目抽样、时间线和标识符，重新生成的消息、答案、判分和延迟会变化。原始记录保存在仓库外，精确复算需要对应那次的记录。复跑 V10 的历史提取提示和规则请使用提交 `9e196b7`。

**Live calls incur usage.** The runner executes stages sequentially outside the checkout. Seeds fix the public sample, timelines and identifier substitutions. Generated text, quality scores and timing can vary. Recomputing an exact report requires that run's private files. The last command checks the new report offline. For the historical V10 extraction code use commit `9e196b7`.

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
MINDMEM_V11_LIVE=yes bash research/v11/run.sh
node research/v9/score.ts "$RUN" "$RUN" v11 | cmp - "$RUN/summary.json"
```
