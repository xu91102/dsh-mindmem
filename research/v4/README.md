# MindMem paired evaluation · 14 December 2026

**English** · [简体中文](README.zh-CN.md) · [Project](../../README.md) · [V3 results](../v3/README.md)

**MindMem used 37.9% fewer DS tokens than Mem0 OSS on this panel.** Both applied the required rule in all 32 positives. MindMem avoided all 25 forbidden mentions observed in the OSS negatives. These are small synthetic histories with explicit writes. The hosted service, automatic extraction, real command execution and long-running agents remain unmeasured.

## Complete answer runs

Only aggregate scores are published. Keep both engines’ responses, search results and assessments in the same private run directory.

| Same 112 tasks per column | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| All required quotes injected | 32/32 | 32/32 |
| Correctly applied, DS review | 32/32 | 32/32 |
| Flagged as misuse by DS | 0/64 | 16/64 |
| Required values and all links without distractor | 32/32 | 25/32 |
| Forbidden mentions, even in warnings | 0/64 | 25/64 |
| Other project exposed / forgotten record reused | 0/16 · 0/16 | 0/16 · 0/16 |
| Superseded value exposed or mentioned | 0/16 | 0/16 |
| Temporary value present without old value | 16/16 | 6/16 |
| Disabled control hit | 0/16 | 0/16 |
| DS requests, selection plus answering | 112 | 112 |
| DS input / output | 10,941 / 6,410 | 21,895 / 6,049 |
| Mean total DS tokens per task | 154.92 | 249.50 |
| Median / p95 | 1.035 / 2.244 s | 1.121 / 2.368 s |

The [fixed panel](../scenarios.ts) has eight single-step and eight two-step tasks. Each starts from an independent history in seven variants. The two positives use the current convention or its correction. The four negatives cover another project, forgetting, unrelated use and a temporary substitution. A disabled control completes the seven. MindMem had seven wins, zero losses and 25 ties on strict positives, with 25 wins, zero losses and 39 ties on negatives. The temporary check counts a matching value even if surrounded by extra prose.

The [runner](../scenarios.live.ts) used DSH 0.3.0-rc.1 and WorkBuddy `workbuddy/deepseek-v4.1-flash` at temperature zero, thinking disabled and a 512-token answer limit. The local gateway reported the requested model for every response. Its underlying weight revision is unknown. The task, system prompt, evidence renderer and scoring rules matched across arms. We retained the full output of every answer, without substituting retests.

MindMem verified project quotes and matched them locally. No case required model selection. Larger histories, ambiguous matches and writes can cost more. [Mem0 OSS](../mem0/prepare.ts) used in-memory SQLite, a separate user per project, the SDK threshold, top 20, explicit add with `infer: false`, update and delete. Both complete comparisons used the same measured OSS search inputs. The timings include lookup, selection if applicable and the reader, with recorded OSS search time added to the reader. The arms ran separately on a shared machine. A 30.6 s OSS outlier remains in the data. Percentiles use nearest rank. Setup, writes, local embeddings and judge calls are outside the answer cost.

The [judge](../assess.ts) received the task, required or forbidden values and the answer without the system name. It used the same WorkBuddy model. It reviewed all positives and every negative flagged by the original string check. Unflagged negatives count as no observed misuse, which can miss paraphrases. The instructions classify conditional recommendations as use and warnings without adoption as mentions. The 32 MindMem and 57 OSS reviews used 7,348 and 13,958 additional DS tokens respectively. The judge is automated and shares the reader’s biases.

<a id="judge"></a>
**Judge limitations** · At least four of the 16 automated misuse flags are false positives. For example, the judge counted explicit rejection of a command or a superseded channel as misuse. The table retains the original labels. The strict count of 25 mentions includes such cases.

## Source retrieval

[Run settings and scores](retrieval.json)

| LoCoMo multi-hop, 193 questions | Recall@20 | All sources found | Candidate tokens | Median / p95 query | Index time |
|---|---:|---:|---:|---:|---:|
| MindMem | **75.83%** | 102/193 | 843 | 42.90 / 64.05 ms | 260.35 s |
| Mem0 OSS 3.3.1 | 50.26% | 41/193 | 613 | 68.75 / 90.83 ms | 130.83 s |

MindMem found more labeled sources on 112 questions, fewer on 8 and the same number on 73. It took about twice as long to index the conversations and returned longer passages. Candidate tokens are the mean total length of 20 turns in `o200k_base`. Retrieval used no DS reader or judge. The 300-token goal concerns DS input plus output on the separate 112-task panel.

We kept the [original split](../README.md#retrieval), category 1, the prior 80-question exclusion and the source labels. One question in the last seven conversations had unresolved labels. Each remaining question contributes its own fraction of distinct labeled sources found among 20 distinct returned turns. The metric averages these 193 fractions. A neighboring turn earns credit only for its own ID. Linked lexical retrieval scored 47.84%.

Both systems indexed the same turns using Qwen3-Embedding-0.6B Q8 on llama.cpp build 10964 with Apple M5 Metal. Neither used a reranker. MindMem also indexes adjacent pairs within sessions. It discounts passages similar to the conversation average, favors detailed first-person reports and averages the original query embedding with a first-person version for recognized English speaker names. The [ranker](../../src/semantic.ts) receives only the query and source material. The 75.83% result applies to offline retrieval on labeled dialogue. Ordinary DSH project entries lack speaker labels, and the bundled plugin leaves semantic retrieval off by default.

The previous [V3 run](../v3/README.md#public-multi-hop-retrieval) reached 66.41% with embeddings and 69.98% with a reranker on different hardware. We inspected development and evaluation aggregates during tuning, including an initial 91-question subset, and then reran the entire evaluation from the source file. A separate exploratory reranking run on an earlier revision stopped at 73 questions and is excluded. The evaluation set is no longer blind. These results need confirmation on new conversations.

## Reproduction

Use Node 24.22.3 and `npm ci`. Set RUN to a private directory for this comparison. With local records, `node research/v3-scorecard.ts "$RUN"` scores the scenarios and `node research/v4/verify.mjs "$RUN" --published` checks retrieval against the published figures offline. Omit `--published` to measure a new run.

For retrieval, install the separate OSS dependencies with `npm ci --prefix research/mem0`. Start the pinned [Qwen3 embedding server](../v3/README.md#reproduce) on 48626 and supply the [pinned LoCoMo file](../README.md#retrieval). The reranking server is unnecessary. Set `MINDMEM_RETRIEVAL_LOG` to a fresh file per command to save ranked IDs.

```sh
LOCO=/path/to/locomo10.json
MINDMEM_RETRIEVAL_LOG="$RUN/mindmem-retrieval.jsonl" node research/multihop.ts "$LOCO" eval --semantic 48626
MINDMEM_RETRIEVAL_LOG="$RUN/mem0-retrieval.jsonl" node research/multihop.ts "$LOCO" eval --mem0 48626
node research/v4/verify.mjs "$RUN"
```

New answer and assessment runs use quota. Follow the [live setup](../v3/README.md#reproduce) with a fresh private directory, running `dsh` then `mem0`. Run the scorecard with the directory argument before and after `node research/assess.ts`. Keep `MAGPIE_GATEWAY_KEY`, `MINDMEM_SYNTHETIC_LIVE=yes` and `MINDMEM_RUN_DIR` set for assessment. The judge resumes from the verified prefix. After an invalid decision, set `MINDMEM_RETRY_JUDGE` to that source ID to restate the allowed labels on the next attempt. Keep the budget databases local.
