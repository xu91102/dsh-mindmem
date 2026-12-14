# Compact retrieval on a second dataset

**English** · [简体中文](README.zh-CN.md) · [Project](../../README.md) · [Earlier V4 evaluation](../v4/README.md)

**On 48 unseen questions, compact mode reached 92.36% mean source recall, took 15.31% less time to index and used 20.09% fewer candidate tokens than Mem0 OSS.** Both found 125 of the 139 labeled turns. Mem0 completed more evidence sets. See the separate development regression below.

## Multi-session holdout

[Protocol](protocol.md) · [Source fingerprints](freeze.json) · [MindMem results](mindmem.jsonl) · [Mem0 results](mem0.jsonl) · [Reader and judge usage](reader.jsonl)

| 48 questions, one new index per question | MindMem compact | Mem0 OSS 3.3.1 |
|---|---:|---:|
| Mean source Recall@20 | 92.36% | 92.19% |
| Found all labeled sources | 38/48 | 40/48 |
| Total index construction | 463.516 s | 547.315 s |
| Mean tokens across 20 full quotes | 847.08 | 1,060.10 |
| Median / p95 lookup | 37 / 132 ms | 187 / 542 ms |
| Answers marked correct by DS | 37/48 | 31/48 |
| Mean DS input plus output per answer | 1,420.71 | 1,648.96 |
| Additional DS tokens for grading | 7,225 | 7,480 |

In the [paired results](paired.csv), MindMem found more evidence on 3 questions, less on 5 and the same amount on 40. Questions carry different numbers of labels. Equal weighting by question explains the 0.17 percentage point difference despite identical total hit counts. This difference does not establish a reliable recall advantage. MindMem returned fewer tokens on 47 questions and indexed faster on 40.

The [LongMemEval release](https://github.com/xiaowu0162/LongMemEval) supplies multi-session questions and turn-level evidence labels. Of 121 answerable multi-session questions in the [cleaned S dataset](https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/tree/98d7416c24c778c2fee6e6f3006e7a073259d48f), we took the first 48 in SHA-256 order of question ID. This fixed-size sample limits model usage. Every selected question remains in the denominator. We checked the schema, sample size, eligibility and input sizes before freezing retrieval. We used LoCoMo for development. The OSS job began before the MindMem freeze. We withheld results until both retrieval runs completed. The sample has now been evaluated and should not be reused as an unseen test.

Both systems indexed 11,432 original user turns in total after trimming whitespace, skipping blanks and collapsing identical text within each history. Repeated quotes map to the latest occurrence, inheriting any positive evidence label. Both systems received the same text and query. The local ranker also uses within-session adjacency. No ranker receives reference answers, gold IDs or evidence flags. Assistant turns are excluded to match user-sourced project memory. Scores here use this user-turn protocol and cannot be compared directly to full-chat leaderboard scores.

For each question we measured the fraction of distinct labeled user turns found among 20 distinct returned sources, then averaged the 48 fractions. The candidate measure sums the o200k_base lengths of all 20 original quotes. Index timing starts with the normalized history and includes embedding, local lookup preparation, or SDK initialization and explicit inserts. Lookup includes query embedding. Timings are sequential runs on one shared Apple M5 and include machine load. Indexing repeats for every question. There is no shared vector cache across runs. The optional DSH configuration embeds verified records at read time. These standalone index timings do not measure a persistent desktop cache.

## What reaches WorkBuddy

Each [reader request](../blind-input.ts) includes all 20 intact turns with their session dates, the current date and question. The reader and judge both used WorkBuddy `workbuddy/deepseek-v4.1-flash`, temperature zero and thinking disabled. Order alternated by question. No system name, retrieval label or reference answer entered reader messages. The judge saw the question, reference and one response. This automated grading can share errors with the reader. The scorecard reconstructs the request digest and reports model usage separately. Raw text remains local. The archive contains IDs, timings, SHA-256 digests, costs and decisions.

DS marked 30 pairs correct on both sides and 10 incorrect on both. MindMem alone received a correct grade on seven questions and OSS alone on one. Reader usage was 65,628 input plus 2,566 output tokens for MindMem and 76,334 plus 2,816 for Mem0. All 96 answers and 96 judgments matched the gateway usage log, with no retries.

The V4 result of 154.92 DS tokens per task came from 112 short synthetic tasks. The 48 questions here require reading substantially more evidence. Their candidate lengths, reader usage and judge usage have separate denominators. Neither evaluation measures Mem0 hosted retrieval or automatic fact extraction.

## Development regression

[Run totals](summary.json) cover all 193 LoCoMo multi-hop questions on the same machine. Tuning used this corpus. Compact recall on these long speaker-labeled conversations missed 80% and fell below V4’s 75.83%. Use the original mode when recall on similar dialogue matters most.

| LoCoMo regression | Mean recall | Complete | Mean candidate tokens | Total index time |
|---|---:|---:|---:|---:|
| [MindMem compact](compact-eval.jsonl) | 67.11% | 72/193 | 605 | 120.187 s |
| [Mem0 OSS](oss-old.jsonl) | 50.26% | 41/193 | 613 | 122.431 s |

The original [V4 result](../v4/README.md#source-retrieval) used both turn and adjacent-pair embeddings. Compact mode encodes each distinct quote once in DSH, estimates neighbor support from query similarity within the same session, and favors first-person wording for queries with known speaker names. It protects the strongest quarter of candidates, then discounts long quotes using a capped log penalty on UTF-8 bytes. Token counts are measured independently after ranking. Set `compactSemantic: true` together with `semanticPort` to enable this option. The default ranking still uses pair embeddings. Remove the option to restore pair embeddings. No stored records change.

## Reproduce

Use Node 24.22.3 and the pinned file linked above. The scorecard verifies the dataset and sample, source positions and distinctness, full quote costs and reader message digests. It needs no credentials.

```sh
npm ci
node research/blind-scorecard.ts /path/to/longmemeval_s_cleaned.json
npm ci --prefix research/mem0
```

For a fresh run, set DATA to the input file and RUN to an empty private directory. Start the [pinned embedding model](../v3/README.md#reproduce) on a trusted loopback service. We used llama.cpp build 10964, Metal and the following settings in separate shells. The larger context admits long user turns.

```sh
llama-server --embedding --pooling last -np 1 -c 16384 --port 48626 -m Qwen3-Embedding-0.6B-Q8_0.gguf -ngl 99 -b 16384 -ub 16384 --host 127.0.0.1 --no-webui
node research/blind.ts "$DATA" mem0 48626 "$RUN/mem0.jsonl"
node research/blind.ts "$DATA" mindmem 48626 "$RUN/mindmem.jsonl"
node research/blind-scorecard.ts "$DATA" "$RUN" --retrieval-only
node research/multihop.ts /path/to/locomo10.json eval --compact 48626
node research/multihop.ts /path/to/locomo10.json eval --mem0 48626
```

The following step sends public benchmark text to WorkBuddy and consumes quota. Configure `MAGPIE_GATEWAY_KEY` privately for the gateway on port 3425. Keep `private.jsonl` and the local budget database private.

```sh
MINDMEM_HOLDOUT_LIVE=yes MINDMEM_SYNTHETIC_LIVE=yes node research/blind-reader.ts "$DATA" "$RUN"
node research/blind-scorecard.ts "$DATA" "$RUN"
```
