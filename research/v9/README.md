# V9 · 新题、长期记忆与规模测试 / Holdout, retention and scale

[中文首页](../../README.zh-CN.md) · [English overview](../../README.md) · [最终汇总 / Summary](summary.json) · [复现脚本 / Runner](run.sh) · [V8](../v8/README.md)

2026-12-14 · 在 500 道未参与调参的题上，MindMem 和 Mem0 OSS 分别答对 **434 题和 399 题**。MindMem 的候选原文平均少用 16.01% Token，筛选加回答平均少用 16.38%。只有 MindMem 答对 55 题，只有 Mem0 答对 20 题。时间题多答对 36 题，变更题多答对 2 题，公开多跳题少答对 3 题。长期信息完整命中率和回答均值、p95 仍落后。

On 500 held-out questions, MindMem and Mem0 OSS answered **434 and 399** correctly. MindMem used 16.01% fewer quote tokens and 16.38% fewer tokens for selection and answering. Only MindMem answered 55 correctly, and only Mem0 answered 20 correctly. The net gain comes from 36 extra temporal and two extra revision answers, offset by three fewer correct public answers. Durable extraction recall and mean and p95 answer times still trail Mem0.

| 题组 / Panel | 系统 / Engine | 召回 / Recall | 找全 / Complete | 判对 / Correct | 条数 / Notes | 候选 / Quote tokens | 筛选加回答 / DS tokens |
|---|---|---:|---:|---:|---:|---:|---:|
| HotpotQA | MindMem | 96.13% | 180/200 | 167/200 | 18.00 | 655.87 | 803.88 |
| HotpotQA | Mem0 OSS | 94.84% | 172/200 | 170/200 | 20.00 | 732.10 | 883.76 |
| 时间 / Time | MindMem | 100.00% | 150/150 | 121/150 | 9.33 | 81.76 | 292.82 |
| 时间 / Time | Mem0 OSS | 100.00% | 150/150 | 85/150 | 20.00 | 173.79 | 503.82 |
| 变更 / Revisions | MindMem | 100.00% | 150/150 | 146/150 | 18.00 | 168.95 | 479.78 |
| 变更 / Revisions | Mem0 OSS | 100.00% | 150/150 | 144/150 | 20.00 | 189.80 | 523.51 |
| 合计 / Pooled | MindMem | 98.45% | 480/500 | 434/500 | 15.40 | 337.56 | 553.33 |
| 合计 / Pooled | Mem0 OSS | 97.94% | 472/500 | 399/500 | 20.00 | 401.92 | 661.71 |

## 目标与测量 / Targets and measurements

| 指标 / Metric | V9 目标 / Target | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|---:|
| 总体证据召回 / Mean recall | ≥99% | 98.45% | 97.94% |
| 公开多跳召回 / Public recall | ≥95% | 96.13% | 94.84% |
| 公开题答对 / Public accuracy | ≥90% | 83.50% | 85.00% |
| 时间题答对 / Temporal accuracy | ≥90% | 80.67% | 56.67% |
| 候选原文 / Quote tokens | ≤350 | 337.56 | 401.92 |
| 筛选加回答 / DS tokens | ≤700 | 553.33 | 661.71 |
| 平均回答 / Mean answer | ≤1,000 ms | 1,010.47 ms | 999.09 ms |
| 回答 p95 / Answer p95 | ≤2,000 ms | 2,112.00 ms | 2,070.00 ms |
| 长期信息完整命中 / Durable hits | ≥98% | 87.00% | 94.00% |
| 临时误存 / False writes | ≤1% | 0.00% | 100.00% |
| 建索引耗时降幅 / Index time reduction | ≥25% | 9.69% | 0.00% |

| 实测开销 / Measured cost | MindMem | Mem0 OSS |
|---|---:|---:|
| 冷建索引 / Cold index (250 histories, 10,307 turns) | 318.65 s | 352.85 s |
| 检索 / Search p50 / p95 | 64.95 / 187.91 ms | 67.22 / 180.35 ms |
| 回答 / Answer p50 / p95 | 728 / 2112 ms | 734 / 2070 ms |
| 每题另计判分 / Separate judge tokens | 98.54 | 98.85 |

| 检索对照 / Retrieval control | MindMem | Mem0 OSS |
|---|---:|---:|
| 固定取前 20 条 / Fixed 20 | 97.67% | 97.94% |
| 同条数截取 / Matched width prefix | 97.26% | 97.72% |
| 实际送给模型 / Sent to reader | 98.45% | 97.94% |

## 盲测方法 / Holdout protocol

[HotpotQA](https://hotpotqa.github.io/) 采用 distractor 验证集。保留 20 至 128 条互异非空句子、标注齐全且跨至少两个标题的样本，按固定种子排列。跳过开发用的前 200 题和同题干记录，顺取 200 题。两边收到相同的标题和原句。时间与变更题来自 50 段新生成的历史，中英文各半。每段含 6 个项目、36 条记录，共享历史的 6 道题分别考察日期差、事件先后、办公室变更和跨记录定位。题型已知，题目未用于调参。300 组“历史和问题”有 220 个不同题干，其中 55 个在不同历史下有不同答案。500 道题与 V9 开发集没有重复题干。模板题不能代表自然对话。

The [converter](prepare.py) keeps 20–128 distinct nonempty titled sentences with all labels present across at least two titles. The [split](tasks.ts) skips the development block and repeats of its questions in a seeded permutation, then takes 200 eligible examples. Public data can be familiar to a pretrained model. Each of 50 new synthetic histories has six projects, 36 dated records and six questions about intervals, order and revisions. Half the histories use Chinese. The templates were known and questions within a history are correlated. The 300 distinct history–question pairs have 220 different question texts, 55 of which have different answers across histories. Headline means weight questions equally.

两边共享本机 Qwen3 向量服务，均允许最多 20 条原文。MindMem 使用 [本地排序](../../src/semantic.ts) 和 [自适应筛选](../../src/adaptive.ts)，普通、时间、带名称或变更线索的问题分别最多选 6、10、18 条。原文中有多个标签时，即使问题未指明名称，也可能由排名靠前的原文推断出名称，触发 18 条上限。Mem0 OSS 3.3.1 通过 SDK 逐条显式写入，取搜索前 20 条。两边实际候选数不同。开发阶段调整了保留宽度。最终测试期间补了一项只在调用方上限小于自适应宽度时生效的关联修复，本轮上限为 20，未走该分支。

Both arms use the same Qwen3 embedding endpoint and a ceiling of 20 originals. MindMem can stop at 6, 10 or 18 depending on the question and the labels in the notes. A subject inferred from the leading notes can also trigger the 18-note cap. Mem0 OSS 3.3.1 uses explicit SDK writes and top 20. The report includes two retrieval-only controls. `fixed20RecallPct` uses the prior MindMem ranking without adaptation or the original SDK results. `sameWidthPrefixRecallPct` truncates each of those lists to the count selected by adaptive MindMem for that question. Neither control produced extra answers. The small-budget repair during evaluation only applies below the adaptive width, so it cannot affect results at 20.

[统一阅读提示](input.ts)只接收问题及选中的完整原文。日期按时间排序，附相对于最早入选日期的天数。两边均无模型筛选调用。回答和[逐条判分](../blind-input.ts)都用 WorkBuddy 的 `workbuddy/deepseek-v4.1-flash`，温度为 0，关闭思考。评判只看题目、标准答案和本次回答，看不到系统名和对方回答。判分并非人工核验，可能有同模型偏差。召回率逐题计算命中标注的比例后取平均，找全要求命中该题全部标注。候选 Token 按 o200k_base 逐条计原文。筛选加回答统计网关实际输入和输出，含日期与提示，出题、提取、判分和向量服务另计。

The shared reader receives whole selected notes, sorted by date when present, with day offsets relative to the earliest selected note. The same WorkBuddy DS V4.1 Flash model generates answers and grades each against its reference with no engine label or opposing answer. This introduces possible judge bias. Source recall averages per-question label coverage. Complete requires all annotated sources. Quote tokens sum o200k_base over individual originals. Selection plus answering counts actual gateway input and output including formatting. Neither arm calls an LLM for selection. Generation, extraction, grading and embedding are separate. `wrongWithAllSources` counts incorrect judgments despite complete evidence.

冷建索引逐段交替先后，MindMem 批量生成原文向量，Mem0 显式写入内存库。检索计入问题向量与排序，回答耗时只计网关请求。实际分阶段执行，检索、回答和提取有重叠，回答并发为 5，每题交替先答的一方。共享服务负载会影响耗时。DSH 实际请求还要回查原话，可能重新嵌入并受上下文预算限制。没有测托管版 Mem0 或完整客户端的端到端速度。

[Ranking](rank.ts) alternates which engine indexes each history first. MindMem batches original embeddings in memory. Mem0 adds each turn via its SDK. Search includes query embedding and ranking. Gateway time covers answer calls only. Five workers alternate first answer by question. The measured stages overlapped on one machine, including extraction, so timing is load-sensitive. Live DSH may re-embed, verify originals and enforce smaller budgets. Hosted Mem0 and end-to-end clients are outside this comparison.

## 自动提取 / Automatic extraction

| 每类 100 条 / 100 per class | MindMem | Mem0 OSS |
|---|---:|---:|
| 明示规则 / Standing rules | 95 | 97 |
| 隐含事实 / Implicit facts | 79 | 91 |
| 长期信息完整命中 / Durable hits | 174/200 | 188/200 |
| 临时误存 / False writes | 0/100 | 100/100 |
| 正确决策 / Correct decisions | 274/300 | 188/300 |
| 调用次数 / Extraction calls | 181 | 300 |
| 每条平均用量 / Mean DS tokens | 236.71 | 7,912.51 |

[出题脚本](auto.ts)用同一款 WorkBuddy 模型生成五个新行业的中英文消息，三类各 100 条。两批早期消息已用于改进分类，均不进入最终统计。替换工具名及流程编号之前，最终 300 条原句互异，与开发集无完全重复。审查用独立反例发现拒存与职业判断问题，修复后全部 300 条在 MindMem 端重新实测，沿用同一批消息和原始 Mem0 对照，不按得分挑选重测。之后补充了关于对话指代的拒存保护，离线核对全部 300 条消息的拒存、临时过滤和分类条件均未变化。每条从空库开始。MindMem 开启 `projectStatements` 和 `teamStatements`，模拟普通确认回复后跨会话读回。Mem0 经 SDK 自动推断写入后读回。长期命中要求同一条记录保留工具名和流程编号，临时要求写入任何记录均算误存。标签来自预设出题组，未逐条人工确认语义。

[Generation](generate.ts) covers five new sectors and two languages. Both systems received the same 300 new messages after development. Review identified separate refusal and personal-statement counterexamples. After fixing those cases, we reran the entire MindMem arm on the unchanged inputs and kept the original Mem0 control. Only that full rerun is reported for MindMem. An additional refusal fix for conversation references left all three admission checks unchanged on all 300 inputs in offline replay. Each starts empty. MindMem uses a live classifier and scripted acknowledgement with readback in another session. Mem0 uses `infer: true` and SDK readback. Durable hits require both identifiers in one record. Any temporary write is an error. Correct decisions combine durable hits with temporary abstentions. Mean extraction usage includes zero-call skips. Group labels come from the generation request. This tests marker retention and temporary scope, with no human semantic audit or multi-turn extraction test.

## 模拟一年 / Simulated year

[存储测试](year.ts)推进模拟时钟 365 天，10 个项目，每个项目检查 13 次。第 91 天更正，第 182 天删除，期间重新打开 12 次。两边均通过 **130/130** 次核对，未发现原记录丢失、旧值残留、删除后可见或串项目。MindMem 把保留窗口从默认 90 天改为 365 天，通过 180 个不同的 DSH 会话执行显式写入、遗忘和列表查询，每次重开插件和 SQLite 存储，保留同一进程的会话服务供核验原话。确认回复由离线脚本提供。Mem0 每次新建 SDK 客户端读取同一文件。此项只测显式写入后的存储状态。

Both stores matched all 130 inventories across ten projects and twelve monthly reopens with a simulated clock, including a correction and deletion. MindMem used a 365-day window and 180 separate DSH sessions with scripted acknowledgements. The [plugin probe](year.live.ts) reopened SQLite while retaining the session service to verify originals. Mem0 created new clients over one file and hashed returned texts. A real year of operation, session-log recovery and semantic recall after long delays remain untested.

## 大规模检索 / Scale

| 总条数 / Records | 项目 / Projects | MindMem p50 / p95 ms | Mem0 OSS p50 / p95 ms | 各自首条正确 / Top 1 each | 各自串项目 / Leaks each |
|---:|---:|---:|---:|---:|---:|
| 10,000 | 200 | 1.351 / 6.051 | 113.538 / 266.938 | 20/20 | 0 |
| 100,000 | 2,000 | 1.141 / 2.111 | 779.164 / 941.333 | 20/20 | 0 |
| 1,000,000 | 20,000 | 1.366 / 4.851 | 3,371.323 / 4,007.407 | 20/20 | 0 |

[多项目测试](scale.ts)每项目 50 条，预热 1 次，再测 20 次。MindMem 通过 Codex 插件 SQLite 项目过滤和关键词搜索，首条经插件写入，其余用相同表结构批量装入。Mem0 调用 OSS 内置 MemoryVectorStore，以 64 维独热向量编码同一检索键。无网络、模型或语义嵌入。后端与表示不同，不能据此推断一般语义检索的加速倍数。

The persistent probe compares the Codex plugin's project-filtered SQLite keyword search with the OSS SDK's built-in MemoryVectorStore using 64-dimensional one-hot keys. It warms up once and measures 20 queries per size, with only 50 records per project. Backends and representations differ. The results cover these configurations only. Database bytes in the summary measure the main files.

[另测单库](large.ts)将全部记录放入一个预建词法索引。MindMem 在 1 万、10 万和 100 万条下均为 100/100 次找全两跳编号关联证据。百万条建索引 3,434 ms，查询 p50 / p95 为 0.0113 / 0.0311 ms。该项只测 MindMem 内存排序函数。

A separate MindMem-only test uses one logical corpus of up to one million records. Each size recovered both ID-linked records in the top 20 on 100/100 queries. Query time excludes index construction, client access, persistence, verification and generation. No matched Mem0 result exists for this probe.

## 复现 / Reproduction

实测环境为 Apple M5、Node 24.22.3、Python 3.12、PyArrow 20.0.0、llama.cpp b10964。请先准备 [Qwen3-Embedding-0.6B Q8_0](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/tree/370f27d7550e0def9b39c1f16d3fbaa13aa67728)，文件 SHA-256 为 `06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439`。在独立终端启动仅监听本机的嵌入服务。按 [HotpotQA](https://hotpotqa.github.io/) 的许可使用公开数据。

Use Node 24, Python 3.12 with PyArrow, the pinned Qwen file above and the [HotpotQA validation split](https://huggingface.co/datasets/hotpotqa/hotpot_qa/tree/1908d6afbbead072334abe2965f91bd2709910ab/distractor). Start the embedding server from the model directory in a separate terminal.

```sh
llama-server --embedding --pooling last -np 1 -c 8192 --port 48626 -m Qwen3-Embedding-0.6B-Q8_0.gguf -ngl 99 -b 8192 -ub 8192 --host 127.0.0.1 --no-webui
```

在仓库根目录运行下列命令。预先在环境中配置 `MAGPIE_GATEWAY_KEY`，指向本机 3425 端口的 [WorkBuddy 网关](../live-gateway.ts)。**会消耗模型额度**，包含 1,000 次回答、1,000 次判分、30 次出题和至多 600 次正常提取调用。新一轮出题措辞、模型结果和耗时可能变化。仓库只保留最终汇总和脚本，本地逐条记录可离线复算。

Run from the checkout root with `MAGPIE_GATEWAY_KEY` configured privately for the local gateway on port 3425. **Live requests incur usage.** The runner executes the stages sequentially and saves all run files outside the checkout. Seeds fix the sample, timelines and marker substitutions. Newly generated messages, answers, judgments and timings can vary. Exact offline recalculation requires the corresponding private run files.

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
MINDMEM_V9_LIVE=yes bash research/v9/run.sh
node research/v9/score.ts "$RUN" "$RUN" | cmp - "$RUN/summary.json"
```
