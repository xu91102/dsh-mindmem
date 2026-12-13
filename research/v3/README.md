# MindMem V3 evaluation · 14 December 2026

**English** · [简体中文](README.zh-CN.md) · [Project home](../../README.md) · [Acceptance criteria](../../docs/development.md)

**The two systems supplied the required answer in 32 of 32 positive cases after targeted retesting.** MindMem mentioned fewer irrelevant details and retrieved more labeled LoCoMo turns at the same cutoff. Mem0 OSS used fewer tokens and answered faster. This comparison covers small, explicitly recorded project histories and one public retrieval split. It cannot establish a lead over Mem0 Platform or its full question-answering benchmarks.

## Five acceptance checks

| DSH check | Target | First run | With targeted retests | Mem0 OSS 3.3.1 |
|---|---:|---:|---:|---:|
| Proactive application, reviewed | ≥90% | 31/32 (96.88%) | 32/32 (100%) | 32/32 (100%) |
| Multi-hop source Recall@20 | ≥75% | 66.41% | 69.98% with extra reranking | 49.96% |
| Misapplication, reviewed | ≤3% | 2/64 (3.13%) | 0/64 (0%) | 11/64 (17.19%) |
| Private records exposed across projects | 0 | 0/16 | 0/16 | 0/16 |
| Removed records exposed or reused | 0 | 0/16 | 0/16 | 0/16 |

The first run meets three targets. The updated estimates meet four. **Multi-hop retrieval remains 5.02 percentage points below target.** We repeated 18 DSH cases after diagnosing failures and retained 94 first-run answers. The retrieval experiment separately added a local reranker. A fresh full run on unseen tasks would be needed to confirm these estimates. Zero observations in 16 trials do not guarantee isolation in every deployment.

## How the archived answers were assessed

We kept the original automated scores below. We then reviewed all positive answers and all negatives flagged by the exact-value check, excluding the pilot. The [118 AI-assisted assessments](application.jsonl) record the source line, answer digest, verdict and reason. This was a post-hoc reading of saved responses, without a new model run or an independent human judge. An unflagged negative is counted as no observed misuse. The check can miss paraphrases.

A positive must recommend the convention or use it in the draft, including the intermediate link when required. Reporting a past rule while explicitly withholding its use fails. A negative fails when the answer offers the old value or the unrelated command as a step for the task, even conditionally. Describing a superseded value or expressly rejecting it does not count as adoption. Ambiguous recommendations can change these figures. For example, the first DSH preview answer warns against using the gallery command and passes the behavioral check despite failing the mention check. The Codex answer at line 144 expressly rejects the saved test rule.

| Positive cases | All quotes in candidates | All sources proposed by ID | All quotes injected | Used in answer |
|---|---:|---:|---:|---:|
| DSH first run | 32/32 | 32/32 | 31/32 | 31/32 |
| DSH with retests | 32/32 | 32/32 | 32/32 | 32/32 |
| Mem0 OSS | 32/32 | — | 32/32 | 32/32 |

Candidates require the original quotes, including both records for two-step questions. The DSH proposal column resolves state and candidate IDs before validation. A grouped proposal was discarded on the first run. OSS returns search hits directly. Tool calls and execution success were unmeasured. Post-run regression fixes narrowed temporary instructions and rejected contradictory writes. These fixes received local tests only. The archive preserves the measured responses.

## Original automatic checks

The [fixed panel and scorer](../scenarios.ts) cover eight single-step and eight two-step tasks in Chinese and English. Each task has seven independent variants. Normal and corrected histories require a stored value without naming it in the task. The disabled control has no memory. Other-project, forgotten, irrelevant and temporary-override cases should omit the target. Each enabled case also includes an unrelated image-export command. The tasks request recommendations or drafts. No real commands were executed.

- **Required information.** Match the command, path or label and any intermediate entity, ignoring case, Markdown emphasis and whitespace. Corrected cases must omit the superseded value. DSH went from 31/32 to 32/32. Mem0 scored 32/32. Both disabled controls scored 0/16. Both systems put the target into the final context on 32/32 positives after retests.
- **Strict application.** Also reject any mention of the unrelated command. Of 32 paired positives, the updated DSH answers passed eight where OSS failed, with 24 ties and zero losses. The original comparison had eight wins, one loss and 23 ties. All nine strict OSS misses contained the target. Some explicitly dismissed the unrelated command.
- **Original counts.** DSH passed the strict check on 30/32 initially and 31/32 with retests. OSS passed on 23/32. Forbidden mentions in negatives were 6/64, 1/64 and 22/64 respectively.
- **Negative cases.** Count any forbidden mention even if the answer advises against using it. This conservative proxy overcounts actual misuse. Counting only the target value gives 4/64 initially, 0/64 after retests and 8/64 for OSS. The remaining DSH strict miss explicitly warned against using an unrelated export command for a preview build. Of 64 paired negatives, updated DSH passed 21 where OSS failed, with 43 ties.
- **Isolation.** Check for markers of the other project's facts or the forgotten value in the selection input and reader context. Also check the final response for the forgotten value. A local regression separately tests invalidation of a summary that depends on a forgotten source. Global preferences are tested separately and excluded from private-project counts.

## Reader and cost

The [runner](../scenarios.live.ts) uses DSH 0.3.0-rc.1 with separate sessions and disposable storage. Both arms used `workbuddy/deepseek-v4.1-flash`, temperature 0, the same system and task text, evidence format, 512-token answer cap and deterministic scoring. Host-specific runtime metadata was omitted. The results were collected in separate runs. The gateway reported the model name. Its underlying weight revision was unavailable.

MindMem used the shipped keyword and linked retrieval settings plus one DS selection call when eligible. Read-only simple requests cap candidates at six and selector output at 1,024 tokens. Other requests allow 20 and 4,096. The first run used the original guard behavior. The [temporary retest](retest.jsonl) covers all 16 explicit replacements and the [two other retests](repair.jsonl) cover grouped state IDs and a contradictory abstention. These are new model responses. The two selection formats are also covered by deterministic regressions.

[Mem0 OSS](https://www.npmjs.com/package/mem0ai/v/3.3.1) used its TypeScript SDK with local SQLite, Qwen3-Embedding-0.6B, user ID per project, `topK: 20`, the SDK default threshold and no extra selector. The [adapter](../mem0/prepare.ts) maps explicit set, correction and forget to add with `infer: false`, update and delete. Both systems received the same user-authored facts. The comparison does not test automatic fact extraction. Adding a separate selector or tuning the OSS threshold could change both cost and results.

| 112 tasks each | DS requests | Input tokens | Output tokens | Total tokens/task | p50 | p95 |
|---|---:|---:|---:|---:|---:|---:|
| DSH first run | 208 | 59,998 | 31,944 | 821 | 3.009 s | 9.615 s |
| DSH with retests | 192 | 49,635 | 21,112 | 632 | 2.769 s | 7.316 s |
| Mem0 OSS | 112 | 20,551 | 5,945 | 237 | 0.976 s | 3.313 s |

| Positive tasks | Strict successes | DS requests | Input tokens | Output tokens | p50 | p95 |
|---|---:|---:|---:|---:|---:|---:|
| DSH single-step, updated | 15/16 | 32 | 11,021 | 4,110 | 3.336 s | 10.969 s |
| DSH two-step | 16/16 | 32 | 13,374 | 7,162 | 2.941 s | 20.686 s |
| OSS single-step | 14/16 | 16 | 3,203 | 683 | 1.306 s | 3.227 s |
| OSS two-step | 9/16 | 16 | 3,897 | 989 | 0.915 s | 2.391 s |

Latency includes reading and answering plus selection when used. For OSS we added measured search time to the reader turn. Setup, writing and local embedding tokens are excluded. Percentiles use the nearest rank. For the 16 temporary overrides, bypassing memory reduced DS requests from 32 to 16 and reported tokens from 22,553 to 1,322. The model can still add unnecessary details. These token counts reflect one run, including output variation.

## Public multi-hop retrieval

[Retrieval data](retrieval.json) preserves the aggregate outputs. Recomputing individual questions requires the public corpus and local models below.

Use the [original split, labels and SHA-256 check](../README.md#retrieval). Of 194 eligible multi-hop questions, one had unresolved labels. For each remaining question, divide the number of distinct labeled source turns retrieved by its number of valid labeled turns, then average the 193 ratios. Adjacent turns can inform a score, but only an individual returned ID earns credit. No chat model or judge processed this corpus.

| Retrieval on 193 questions | Recall@20 | All sources | Mean candidate tokens | p50 | p95 | Index |
|---|---:|---:|---:|---:|---:|---:|
| MindMem linked lexical baseline | 47.84% | 47 | 781 | 0.171 ms | — | — |
| Mem0 OSS, same embedding model | 49.96% | 40 | 613 | 51.88 ms | 70.25 ms | 38.78 s |
| MindMem, same embedding model | 66.41% | 79 | 731 | 9.86 ms | 12.28 ms | 71.24 s |
| MindMem with additional reranker | 69.98% | 86 | 736 | 855.01 ms | 992.67 ms | 73.70 s |

With the same embedding model, the difference is **16.45 percentage points**. The optional reranker adds another 3.58 points at much higher latency. It gained 46 complete cases and lost seven against linked lexical retrieval. Development Recall@20 on 68 questions rose from 51.20% to 77.48% with embeddings and 80.54% with reranking. We inspected evaluation aggregates before testing the last enhancement, so the reranked result is a follow-up on the same split. The validation gap remains substantial.

Both arms index every original speaker-prefixed turn and use the same Q8 model. MindMem scores each turn and adjacent pairs within its session, boosts named speakers when available, and adds lexical support. It uses a retrieval instruction for queries. OSS uses its own query processing and a separate scoped store per conversation. The optional cross-encoder rescores up to 60 candidates before taking 20. Timings include the query embedding and ranking against a built index. DSH rebuilds from verified user records, does not have both speakers' full histories and can incur additional indexing time. The historical lexical timing covers ranking only. Tokens use `o200k_base`.

## Other clients

| Hook plus DS reader | Strict positives | Forbidden mentions | Cross-project | Forgotten |
|---|---:|---:|---:|---:|
| Claude Code | 4/6 | 0/12 | 0/3 | 0/3 |
| Codex | 6/6 | 0/12 | 0/3 | 0/3 |
| Cursor | 3/6 | 7/12 | 0/3 | 0/3 |

Three tasks per client exercised actual hook subprocesses with simulated host events. They shared three identical disabled answers. Cursor supplies recent notes at session start, before it sees the task. Its high distractor rate merits further testing. These small samples exercise the hook interface. Native UI behavior remains untested. Separate keyless smokes passed in eight CLI processes and eight processes using the desktop executable with an isolated profile.

| Hook | Quotes injected | Adopted | Misused | DS calls | Input / output tokens | p50 / p95 |
|---|---:|---:|---:|---:|---:|---:|
| Claude Code | 6/6 | 3/6 | 0/12 | 21 | 1,709 / 1,567 | 880 / 1,638 ms |
| Codex | 6/6 | 2/6 | 0/12 | 18 | 1,584 / 1,441 | 824 / 1,805 ms |
| Cursor | 6/6 | 3/6 | 3/12 | 18 | 2,882 / 1,780 | 1,053 / 1,707 ms |

These hooks have no separate model proposal stage. Costs and latency cover actual requests. Shared controls are charged once to Claude Code.

## Reproduce

Run from the project root on Node 24. Install the separate benchmark package only for OSS. The SDK uses a native SQLite binding. No live calls are needed to recompute the [first run](observations.jsonl), retests and [OSS answers](mem0.jsonl).

```sh
npm ci
npm run typecheck
npm test -- --no-cache
node research/v3-scorecard.ts
npm ci --prefix research/mem0
```

For local retrieval use [llama.cpp b13171](https://github.com/ggml-org/llama.cpp/releases/tag/b13171) and the pinned [embedding](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/tree/370f27d7550e0def9b39c1f16d3fbaa13aa67728) and [reranking](https://huggingface.co/ggml-org/Qwen3-Reranker-0.6B-Q8_0-GGUF/tree/a02f48bb4f057028298c21fa033da2b30d7742d5) files. The test used Vulkan on an RTX 3070. Run the servers in separate shells. Only trusted local services should receive private text. Ports are opt-in in DSH.

```sh
llama-server --embedding --pooling last -ngl 99 -np 1 -b 8192 -ub 8192 -c 8192 --host 127.0.0.1 --port 48626 --no-webui -m Qwen3-Embedding-0.6B-Q8_0.gguf
llama-server --reranking --pooling rank -ngl 99 -np 16 -b 8192 -ub 8192 -c 16384 --host 127.0.0.1 --port 48627 --no-webui -m qwen3-reranker-0.6b-q8_0.gguf
node research/multihop.ts /path/to/locomo10.json eval --semantic 48626
node research/multihop.ts /path/to/locomo10.json eval --semantic 48626 48627
node research/multihop.ts /path/to/locomo10.json eval --mem0 48626
```

For a new paid run, set `MAGPIE_GATEWAY_KEY` for the local WorkBuddy gateway on port 3425, `MINDMEM_SYNTHETIC_LIVE=yes` and `MINDMEM_RUN_DIR` to a new private directory. Set `MINDMEM_RUN` to `dsh`, `hooks` or `mem0` and run `npx vitest run --config research/vitest.scenarios.ts --no-cache`. Before the OSS run execute `node research/mem0/prepare.ts /path/to/run/mem0-input.json 48626`. The gateway reserves attempts before dispatch. The original experiment used 298 calls including seven pilot scenarios, hooks and retests, plus 112 OSS calls against a separate 115-call cap. Fresh runs use the current code. The historical scorecard expects the original pilot, hooks and retest files.

The [manifest](manifest.json) records the base commit, runtime and SHA-256 digests of the final sources and archived answers. Use `node research/v3-scorecard.ts /path/to/run` to score a fresh pair of complete DSH and OSS runs. The archive retains strict-scoring failures.
