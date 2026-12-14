# MindMem evaluation

**English** · [简体中文](README.zh-CN.md) · [Project home](../README.md) · [Question split](locomo-split.ts) · [Mem0 results](https://github.com/mem0ai/memory-benchmarks/blob/4b61c5d31b9c668a12b4f5e78064248a02c82d2b/results/platform/locomo_results.json)

[V13 results and reproduction](v13/README.md) cover 500 questions, 300 messages and six patch choices graded by repository tests.

[V12 results and reproduction](v12/README.md) separate 200 public questions from 300 bilingual time and revision questions and report missed writes before and after model calls on 300 fresh messages.

[V11 results and reproduction](v11/README.md) cover 500 new questions and automatic extraction on 300 fresh workflow messages.

[V10 results and reproduction](v10/README.md) cover 500 new questions, 300 extraction messages and search and answer latency. Use a new, absent directory outside the checkout for `RUN`.

[V9 results and reproduction](v9/README.md) cover 500 multi-hop, temporal and revision questions, 300 extraction messages, a simulated year and up to one million records. For V9 set `RUN` to a new, absent subdirectory outside the checkout.

[V8 results and reproduction](v8/README.md) cover knowledge updates, synthetic chains and automatic extraction. We publish aggregate measurements, split definitions and scripts. For older runs, set `umask 077` and use `RUN=$(mktemp -d)` outside this checkout. Keep source datasets, generated panels, per-question logs, credentials and local databases private. Scorecards read files from that run and work offline. Fresh model outputs and timings may vary.

[V7 local selection](v7/README.md) compares cross-session temporal reasoning, selection plus answer usage and bilingual automatic extraction.

[V6 repeated retrieval](v6/README.md) reports two runs on development and held-out questions, automatic extraction, a simulated year and 100,000 synthetic records.

[V5 holdout](v5/README.md) compares 20 complete turns, indexing and WorkBuddy answers on a separate dataset and reports LoCoMo regressions independently.

[V4 results](v4/README.md) report the final 112-task comparison and the 193-question retrieval results. [V3 same-model evaluation](v3/README.md) covers DS responses on 112 scenarios, retrieval on 193 questions and cost. The earlier lexical experiments and historical QA follow below.

<a id="retrieval"></a>
## Multi-hop retrieval at 20 candidates

Download the raw [pinned LoCoMo JSON](https://github.com/snap-research/locomo/blob/3eb6f2c585f5e1699204e3c3bdf7adc5c28cb376/data/locomo10.json). Run both commands from the repository root. The script verifies the SHA-256 digest before parsing. After the download the evaluation runs offline.

```sh
node research/multihop.ts /path/to/locomo10.json dev
node research/multihop.ts /path/to/locomo10.json eval
```

- **Split** · We developed the ranker on the first three conversations in file order and evaluated it on the last seven. We excluded adversarial questions, the 80 earlier questions and missing or unresolvable evidence labels. Development retained 360 questions and excluded one for labels. Evaluation retained 1,095 questions and excluded four for labels (one multi-hop, two open-domain, one single-hop). Our earlier 80-question panel covered all conversations, so only the questions are disjoint from that panel.
- **Inputs** · Each conversation supplies all its turns, newest first. Both cue and quote contain the speaker and text. Keys are empty. Ranking uses question text, historical turns and session membership. Answers and evidence labels play no role in scoring candidates. We normalize and deduplicate references following [evidence_ids](benchmark.py). Recall averages the share of labeled turns found per question. A complete result contains every labeled turn in its top 20.
- **Variants** · `old` uses the original rarity-weighted lexical ranking retained for manual search. `direct` adds stemming and filtering of common English question words. `linked` also gives one round of support from the first 20 direct matches to neighboring records in a session and records sharing rare terms. All use the [plugin rankers](../src/retrieval.ts). We disable embeddings and run no model selection or question answering.
- **Cost** · We encode each speaker and utterance together with `o200k_base`, sum across the top 20 and report the mean per question. Each ranker gets one warm-up and one timed call per question. The median covers ranking on an already prepared index. Index construction, source reads, token counting, network and models are excluded. We measured on Windows with Node.js 24.22.3 and an Intel Core i5-13600KF. Latency varies by machine.
- **Desktop differences** · The experiment uses full conversations from both speakers. DSH works from eligible, unexpired, verifiable user records, rebuilds its local index, checks sources and enforces byte limits. The default retains 96 records per layer, takes 20 candidates and injects up to 16 records. This experiment cannot measure final answer quality or end-to-end latency.

| Evaluation subset | Old complete | Direct complete | Linked complete | Gained | Lost |
|---|---:|---:|---:|---:|---:|
| Multi-hop (193) | 21 | 40 | 47 | 26 | 0 |
| Temporal (217) | 131 | 141 | 151 | 25 | 5 |
| Open-domain (59) | 13 | 17 | 18 | 6 | 1 |
| Single-hop (626) | 426 | 471 | 519 | 103 | 10 |

The last two columns compare linked and old results question by question. Multi-hop recall was 28.87%, 43.95% and 47.84% respectively. Links contributed 3.89 percentage points over direct matching. See the [full retrieval results](early-results.md#benchmarks) for token and timing data.

## Earlier question-answering experiment

The [MindMem paper](https://arxiv.org/abs/2611.16223) separates direct question answering (DQA) from situational memory use (SMR). “What test command does this project use?” tests the first. “The fix is ready. Please verify it” tests whether the assistant applies the convention without a reminder. A different project should produce no such recall.

The following results predate the linked ranker. They measure public QA. The [offline host test](../scripts/smoke.mjs) launches eight processes per runtime with scripted replies for writes, retrieval, acknowledgements, linked evidence and project isolation. It checks the evidence reaching the model. In an earlier small live desktop test the model followed two formatting conventions on paraphrased requests but also added an unsupported progress claim. Faithfulness needs a separate test.

### Recompute the scorecard

Run `node research/scorecard.ts /path/to/locomo-80.json` with a local JSON array. Each row contains `id`, `category`, `route`, `mem0` and the four arms `strict`, `bounded`, `adaptive` and `control`. Each arm includes a binary `score`, source `recall`, input tokens (`input`) and summed model time (`ms`). The [script](scorecard.ts) checks sample counts, IDs and ranges, then reports scores, routes, misses and cost by category. No Python or API key is needed. It reuses saved verdicts without generating or judging new answers.

- **Sampling** · A [fixed sample](sample.py) with seed `261116223` draws eight non-adversarial questions per conversation, stratified by category. Conversation index 8 starts at question index 16. We examined failures during tuning. The panel has 18 open-domain questions out of 80 versus 96 out of 1,540 in the published full suite.
- **Pairing** · Match `question_id` and `category_name` to Mem0 Platform's `cutoff_results.top_200.score`. Mem0 used GPT-5 to read and judge. We used `deepseek-v4.1-flash` in both roles with the [upstream harness](https://github.com/mem0ai/memory-benchmarks/tree/4b61c5d31b9c668a12b4f5e78064248a02c82d2b). These differences confound model, judge and memory effects.
- **Sources** · [Per-question recall](source_metrics.py) averages the fraction of distinct labeled messages retrieved. Two questions with unverifiable labels have `null` recall and still count for accuracy. Mem0's file lacks comparable source IDs.
- **Cost** · We reconstructed selection and answering from original request records, including cached results. P50 is the median. For 80 observations p95 is the 76th sorted value. Consolidation, indexing, judging, cache reads and client overhead are excluded. Total model inputs differ from Mem0's retrieved context tokens.

| Research arm | Correct / 80 | Recall (78) | Mean input tokens | Model p50 | Model p95 |
|---|---:|---:|---:|---:|---:|
| Original `strict` | 67 | 80.56% | 28,457 | 3.595 s | 6.457 s |
| Active `bounded` | 69 | 82.54% | 28,479 | 3.638 s | 6.478 s |
| Routed `adaptive` | 71 | 81.86% | 14,977 | 2.216 s | 6.034 s |
| Direct BM25 `control` | 71 | 83.25% | 11,674 | 2.063 s | 3.667 s |

[Routing](client.py) sent 65 questions directly to the reader and 15 through selection. One valid empty selection fell back to the original candidates. Routing saved 47.37% of input tokens over the original but used about 28.3% more than direct reading, with identical verdicts. The experiment allows 200 candidates. The [desktop patch](../src/mindmem.patch.yml) keeps a 20-candidate pool, 16 evidence slots and no research routing.

### What went wrong?

All nine routed misses have verifiable labels. Source coverage alone cannot explain the final verdict.

| Evidence | Misses | What to check |
|---|---|---|
| Missing | 3 | Distinguish people and topics, then retrieve intermediate references. |
| Partial | 3 | Look for missing events and double counting across time. |
| Complete | 3 | Hold quotes fixed and check names, dates and unsupported conclusions. |

On 19 labeled multi-hop questions, `bounded` recalled 82.28% versus 74.21% for direct reading. Both answered 18 of 20 correctly. Across all 80, bounded selection recovered three answers and lost five against direct reading.

### What would establish a lead?

1. Compare a pinned Mem0 Platform version, reproducible OSS and BM25 separately. Match histories, questions, model, prompts, judge and token budget. Identify uncontrolled platform differences.
2. Freeze routing and split by conversation. Report full benchmarks and paired 95% confidence intervals by resampling conversations. Set targets and acceptable regressions in advance for every category.
3. Measure writes, consolidation, retrieval, selection and generation separately. Compare accuracy, cost and end-to-end p50 and p95 at matching budgets. Test whether routing can match direct reading at equal or lower input cost.
4. Test real coding tasks for appropriate recall, inappropriate application, stale rules, abstention and faithfulness. Include corrections, forgetting, missing sessions and same-key rules in other projects. Require zero cross-project injections and zero reuse of forgotten entries in those tests.

[Full benchmark availability](early-results.md#benchmarks) is reported separately. [BEAM](https://github.com/mem0ai/memory-benchmarks/tree/4b61c5d31b9c668a12b4f5e78064248a02c82d2b#beam) uses mean scores, which differ from pass rates.

## Why some research scripts use Python

The plugin, builds, offline scorecard and retrieval comparison use TypeScript or Node.js. Running the upstream QA and judging workflow in Python preserves its preprocessing. [Training](train.py) uses PyTorch. The plugin never starts a Python process.

For the separate research environment use Python 3.12 and `research/requirements.txt`. Put the [pinned benchmark repository](https://github.com/mem0ai/memory-benchmarks/tree/4b61c5d31b9c668a12b4f5e78064248a02c82d2b) on `PYTHONPATH`. From `research/` run `python -m unittest discover` and `python train.py --smoke`. The training smoke test uses synthetic examples. Full training requires verified samples, and MemReal-Bench requires separate dataset access.

Pass a consolidator and embedding service to `snapshots.build` to create role-specific examples. Filter by visibility and time before processing. Finish pending consolidation before evaluation. Direct questions reuse the same history without a recent scene. The [offline example](test_snapshots.py) checks that hidden turns and scoring labels stay out of requests.

`benchmark.py` measures BM25 source coverage. `run_public.py` replaces the upstream memory client and sends public conversations to `BENCH_BASE_URL` using `BENCH_MODEL` and `BENCH_API_KEY`. Share one `--ledger` and `--max-new-requests` across processes and retries. Chat and embedding calls consume quota before dispatch. Output directories cache plaintext replies. Start a new directory after model, input or prompt changes.

`--policy strict` uses original active QA. `bounded` retains up to eight validated states per dimension at inference. `adaptive` allows direct reading of initial candidates on factual questions and valid empty selections. Inference queries or empty initial results trigger chronological consolidation and active recall. Use a separate output directory per policy. `requests` tracks digests and cache hits. `calls` counts only new requests. Research routing stays outside desktop sessions and training.
