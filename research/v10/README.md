# V10 · 多跳问答、开销与自动提取 / Multi-hop answers, cost and extraction

[中文首页](../../README.zh-CN.md) · [English overview](../../README.md) · [最终汇总 / Summary](summary.json) · [复现脚本 / Runner](run.sh) · [V9](../v9/README.md)

2026-12-14 · MindMem 在 500 道新题中答对 **467 题**，Mem0 OSS 3.3.1 答对 **447 题**。平均证据召回率为 98.98% 和 97.47%。MindMem 候选原文平均少用 24.20% Token，筛选加回答少用 31.14%。多答对的 20 题中，14 题来自时间计算，4 题来自变更，2 题来自公开多跳题。

MindMem answered **467 of 500** held-out questions correctly against **447** for Mem0 OSS 3.3.1. Mean source recall was 98.98% versus 97.47%. MindMem used 24.20% fewer quote tokens and 31.14% fewer WorkBuddy DS tokens for selection and answering. The net gain was 14 temporal, four revision and two public answers.

**仍有差距。** 公开题答对率 83.5%，低于 92% 的目标。领先 1 个百分点的区间跨零。公开题筛选加回答平均多用 0.77 Token。总体回答均值低 38.97 ms，差异也在抽样波动范围内。回答 p95 高 207 ms，检索加回答 p95 高 124.60 ms。全部 500 题都触发了本地关联，检索速度不能外推到普通对话或需要向量回退的问题。

**Limits.** Public accuracy was 83.5%, below the 92% goal. The one-point advantage and the 38.97 ms lower mean answer time are inconclusive. MindMem used 0.77 more DS tokens per public answer. Pooled p95 rose by 207 ms for answers and by 124.60 ms for search plus answering. Every question used direct local matching. Search timing does not describe unstructured conversations or vector fallback.

自动提取的长期信息命中为 187/200，低于 Mem0 的 195/200。13 条漏记均发生在本地筛选阶段。临时误存 0/100 对 99/100。按本次策略把命中和正确拒存合计，MindMem 取得 287/300，Mem0 为 196/300。

Durable extraction trailed Mem0 at 187/200 versus 195/200. Local filters skipped all 13 missed durable messages before a model call. There were 0 versus 99 temporary writes in 100 exceptions. Including correct abstentions brings total decisions to 287/300 versus 196/300.

## 证据与回答 / Evidence and answers

| 题组 / Panel | 系统 / Engine | 召回 / Recall | 找全 / Complete | 判对 / Correct | 条数 / Notes | 候选 / Quote tokens | 筛选加回答 / DS tokens |
|---|---|---:|---:|---:|---:|---:|---:|
| HotpotQA | MindMem | 97.46% | 187/200 | 167/200 | 19.00 | 722.75 | 811.19 |
| HotpotQA | Mem0 OSS | 93.67% | 169/200 | 165/200 | 20.00 | 733.21 | 810.42 |
| 时间 / Time | MindMem | 100.00% | 150/150 | 150/150 | 5.33 | 52.93 | 191.49 |
| 时间 / Time | Mem0 OSS | 100.00% | 150/150 | 136/150 | 20.00 | 194.51 | 484.25 |
| 变更 / Revisions | MindMem | 100.00% | 150/150 | 150/150 | 3.00 | 31.78 | 150.56 |
| 变更 / Revisions | Mem0 OSS | 100.00% | 150/150 | 146/150 | 20.00 | 211.01 | 502.75 |
| 合计 / Pooled | MindMem | 98.98% | 487/500 | 467/500 | 10.10 | 314.51 | 427.09 |
| 合计 / Pooled | Mem0 OSS | 97.47% | 469/500 | 447/500 | 20.00 | 414.94 | 620.27 |

差值均为 MindMem 减 Mem0。区间跨零时，无法据此判定稳定领先。 / Differences use MindMem minus Mem0. Intervals crossing zero are inconclusive.

| 题组 / Panel | 仅 MindMem 对 / Only MindMem | 仅 Mem0 对 / Only Mem0 | 答对率差 / Accuracy (pp, 95%) | 召回率差 / Recall (pp, 95%) | 平均回答耗时差 / Answer (ms, 95%) |
|---|---:|---:|---:|---:|---:|
| HotpotQA | 18 | 16 | +1.00 [-4.50, +7.00] | +3.79 [+1.42, +6.17] | -92.88 [-243.00, +53.30] |
| 时间 / Time | 14 | 0 | +9.33 [+5.33, +14.00] | +0.00 [+0.00, +0.00] | +11.99 [-116.10, +136.96] |
| 变更 / Revisions | 4 | 0 | +2.67 [+0.67, +5.33] | +0.00 [+0.00, +0.00] | -18.06 [-293.50, +241.12] |
| 合计 / Pooled | 36 | 16 | +4.00 [+1.40, +6.80] | +1.51 [+0.57, +2.45] | -38.97 [-141.93, +66.64] |

公开题中，证据已找全但仍判错的题数为 MindMem 24、Mem0 19。 / On public questions the judge rejected 24 MindMem and 19 Mem0 answers even with every labeled source present.

## 目标与开销 / Targets and cost

| 指标 / Metric | 目标 / Goal | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|---:|
| 公开题正确率 / Public accuracy | ≥92% | 83.50% | 82.50% |
| 隐含事实 / Implicit hits | ≥98% | 92% | 97% |
| 长期信息 / Durable hits | ≥98% | 93.50% | 97.50% |
| 检索 / Search p95 | ≤120 ms | 2.00 ms | 144.32 ms |
| 平均回答 / Mean answer | ≤900 ms | 1,208.45 ms | 1,247.42 ms |
| 回答 / Answer p95 | ≤1,800 ms | 2,697.00 ms | 2,490.00 ms |

| 实测开销 / Measurement | MindMem | Mem0 OSS |
|---|---:|---:|
| 冷建索引 / Cold index (250 histories, 9,976 turns) | 320.19 s | 350.32 s |
| 直接关联命中 / Local subject reads | 500/500 | 0/500 |
| 检索 / Search mean, p50, p95 | 0.79 / 0.43 / 2.00 ms | 76.74 / 70.37 / 144.32 ms |
| 回答 / Answer mean, p50, p95 | 1,208.45 / 991.00 / 2,697.00 ms | 1,247.42 / 1,047.00 / 2,490.00 ms |
| 检索加回答 / Search + answer mean, p95 | 1,209.24 / 2,697.22 ms | 1,324.16 / 2,572.62 ms |
| 另计判分 / Separate judge tokens | 101.09 | 103.14 |
| 固定 20 条召回 / Fixed 20 recall | 97.92% | 97.47% |
| 同条数截取 / Matched width prefix | 82.50% | 91.70% |

## 自动提取 / Automatic extraction

| 每类 100 条 / 100 per class | MindMem | Mem0 OSS |
|---|---:|---:|
| 明示规则 / Standing rules | 95/100 | 98/100 |
| 隐含事实 / Implicit facts | 92/100 | 97/100 |
| 长期信息完整命中 / Durable hits | 187/200 | 195/200 |
| 临时误存 / Temporary writes | 0/100 | 99/100 |
| 正确决策 / Correct decisions | 287/300 | 196/300 |
| 提取调用 / Extraction calls | 187 | 300 |
| 每条平均用量 / Mean DS tokens | 192.12 | 7,914.18 |

出题 / Authoring · 30 calls, 50,992 DS tokens. 未完成尝试 / Incomplete attempts · 0 answer or judge, 0 generation, 0 extraction.

## 盲测方法 / Holdout protocol

[公开题](https://hotpotqa.github.io/)来自 HotpotQA distractor 验证集。[转换脚本](../v9/prepare.py)保留含 20 至 128 条互异原句、标注齐全且跨至少两个标题的记录。[抽样脚本](../v9/tasks.ts)排除 V9 开发与盲测两组的题号、题干和完全相同的带标题标注句，再按新种子排列。第一组 200 题用于处理同名主题，最终盲测使用下一组 200 题。两组之间也排除相同题号、题干与标注原句。模型预训练可能见过公开题。[时间和变更题](panel.ts)沿用已知题型，换用新名称、地点和日期。先前一整批 500 道问答均不计分。最终 50 段历史中英文各半，每段有 6 个项目、36 条记录和 6 道题。500 个题干互异。模板题无法代表自然对话。

The [public split](https://huggingface.co/datasets/hotpotqa/hotpot_qa/tree/1908d6afbbead072334abe2965f91bd2709910ab/distractor) excludes V9 development and test IDs, question texts and exact titled supporting sentences. After reserving a further 200 eligible questions for development, the sampler takes the next 200 without repeating any of those IDs, prompts or labeled sentences. The entire earlier 500-question run was set aside after detecting collisions among subjects sharing short names. A pretrained model may know public examples. The remaining 300 questions share 50 new bilingual project histories with familiar templates. Each history contributes three temporal and three revision questions. All 500 question texts are distinct. Each question counts equally.

[排序](../v9/rank.ts)只使用问题和相同的原文，双方最多取 20 条。MindMem 的 `structuredEvidence` 优先使用[标题关联和重复专名](../../src/structured.ts)，标题模式最多取 19 条。未命中时回退到 V9 自适应向量检索。Mem0 OSS 3.3.1 用 SDK 逐条显式写入，搜索前 20 条。表中召回率为逐题标注命中比例的均值，找全要求命中某题全部标注。候选 Token 按 o200k_base 逐条计原文。

MindMem tries linked titles and recurring names before adaptive vector retrieval. Mem0 uses explicit SDK writes and top 20. Recall averages the fraction of labeled sources retrieved for each question. Complete requires every label. Quote tokens sum o200k_base over originals. The report also gives retrieval-only controls. `fixed20RecallPct` uses fixed-width MindMem vector ranking or Mem0 top 20. `sameWidthPrefixRecallPct` truncates each control to that question's actual MindMem count. Neither control generated additional answers.

两边使用[同一阅读提示](reader.ts)，公开题按标题合并重复前缀，组内恢复原文顺序。带日期时按时间排序并标相对天数。筛选无大模型调用，筛选加回答按网关实报输入和输出计费量统计。出题、提取、判分和嵌入另计。WorkBuddy 的 `workbuddy/deepseek-v4.1-flash` 统一负责生成消息、提取、回答和[判分](../blind-input.ts)，温度为 0，关闭思考。[判分](../v9/read.ts)逐条进行，只看问题、标准答案和本次回答，不提供引擎名或另一方答案。同模型判分可能有偏差。区间按公开题和合成历史分层，对整段历史做 2,000 次配对自助抽样，反映当前样本的不确定性，不涵盖模型重跑的波动。

Both arms use the same reader. Public sentences are grouped on the first `: ` delimiter in order of subject relevance, keeping source order within each group. A colon inside a title can lead to a shared prefix. Each quoted line can be reconstructed. Dated records use relative day offsets. Selection uses no LLM calls. DS usage counts measured input and output, excluding dataset generation, extraction, judging and embeddings. WorkBuddy DS V4.1 Flash writes the extraction panel, extracts facts, answers and grades individual answers against references without engine names or competing answers. Judgments may share model biases. [Intervals](interval.ts) show 95% percentile ranges for the differences in accuracy, mean recall and mean gateway time from 2,000 paired bootstrap draws. Public questions and synthetic histories are sampled separately, keeping the questions in each history together. They do not capture variability across model runs.

冷建索引逐段交替先后，共用本机 Qwen3 嵌入服务。MindMem 批量构建原文向量，Mem0 逐条写入。检索只计所选路径所需的问题向量和排序，直接命中后为对照组额外生成的向量不计入。回答只计网关耗时。检索加回答逐题相加后取分位数。实测时检索与回答部分重叠，问答并发为 4，逐题交替先答方。开发阶段的提取和部分本机测试与建索引重叠。问答期间改进的提取规则不参与检索、回答或判分。最终自动提取在全部问答判分后启动。耗时受负载影响。

Cold indexing counts MindMem's batched document embeddings even on local hits and Mem0's per-record SDK writes. Search measures the selected path, excluding vectors computed solely for controls. Four workers alternate first engine by question. Indexing overlapped with development extraction, local checks and then reading. The final extraction panel ran after all answer judgments. Answer time covers the gateway call. The sum uses paired per-question durations. Live DSH also verifies originals and enforces context budgets and may re-embed documents. These measurements exclude end-to-end client overhead and hosted Mem0. The [simulated year and scale probes](../v9/README.md) remain V9 results.

## 自动提取方法 / Extraction protocol

[生成脚本](../v9/generate.ts)在规则和提示固定后生成家具展厅、舞蹈教学、铁路货运、建筑设计和体育转播五个领域的中英文消息。三个早期批次用于改进岗位、演示场景与有效期判断，均不计分。最终五个领域中有两个明确包含演示场景。替换标识符之前检查了最终 300 条原句，组内无重复，与先前开发批次及 V9 评测消息无完全重复。每条从空库开始。[MindMem](../automatic.live.ts) 开启 `projectStatements`、`teamStatements`、`workflowStatements`，模拟普通确认回复后跨会话读回。[Mem0](../mem0/automatic.ts) 经 SDK 自动推断并读回。长期命中要求同一条记录同时包含工具名和流程编号，临时例外写入任何记录都算误存。标签来自出题要求，未经逐条人工核验。审查后加强了中文拒存判断，离线复核 300 条消息，拒存、时效和提取分类均未改变。

A new five-domain bilingual panel was generated after tuning on three earlier V10 batches. Two of the five final domains explicitly include demonstrations to test the distinction between recurring duties and examples. None of the earlier drafts matched the final sentences before identifier replacement. The comparison uses the same 300 inputs with isolated stores. MindMem reads project originals after a scripted acknowledgement and session change. Mem0 uses SDK inference and reads back saved facts. Durable hits require both identifiers in a single record. Any write on a temporary exception counts as an error under this policy. The correct count adds durable hits and temporary abstentions. A post-run fix protects explicit Chinese refusals of consent. Offline checks confirmed unchanged refusal, expiry and classification decisions on all 300 messages. These checks measure identifier retention and abstention on synthetic messages with generator-assigned labels. They do not establish semantic accuracy in general or persistence over time.

## 复现 / Reproduction

环境与 [V9](../v9/README.md) 相同，Apple M5、Node 24.22.3、Python 3.12、PyArrow 20.0.0、llama.cpp b10964。[Qwen3-Embedding-0.6B Q8_0](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/tree/370f27d7550e0def9b39c1f16d3fbaa13aa67728) 的 SHA-256 为 `06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439`。先在模型目录单独启动服务，再回仓库根目录执行第二组命令。请依许可使用公开数据。

Start the pinned embedding server in a separate terminal from the model directory. Configure `MAGPIE_GATEWAY_KEY` privately for the [local WorkBuddy gateway](../live-gateway.ts) on port 3425. Run the second block from the checkout root.

```sh
llama-server --embedding --pooling last -np 1 -c 8192 --port 48626 -m Qwen3-Embedding-0.6B-Q8_0.gguf -ngl 99 -b 8192 -ub 8192 --host 127.0.0.1 --no-webui
```

**在线复跑消耗额度**，含 1,000 次回答、1,000 次判分、30 次出题、至多 600 次正常提取。仓库只保留最终汇总与脚本。复现脚本依次跑完各阶段。固定种子控制题目抽样、时间线和标识符，重新生成的消息、答案、判分和延迟会变化。原始记录保存在仓库外，精确复算需要对应那次的记录。计分入口按已发布汇总校验问答和自动提取两个种子，拒绝混入其他版本或开发批次的种子。

**Live calls incur usage.** The runner executes stages sequentially outside the checkout. Seeds fix the public sample, timelines and identifier substitutions. Generated text, quality scores and timing can vary. Recomputing an exact report requires that run's private files. The scorer checks both input seeds against the published study. The last command checks the new report offline.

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
MINDMEM_V10_LIVE=yes bash research/v10/run.sh
node research/v9/score.ts "$RUN" "$RUN" v10 | cmp - "$RUN/summary.json"
```
