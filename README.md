# MindMem

**English** · [简体中文](README.zh-CN.md)

**Keep project decisions across sessions. Trace each one to the words you used.**

MindMem is a TypeScript memory plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Save a build command, a review convention or a lesson from a previous incident. In a fresh session, DSH can look up the original message, apply the rule to the current task and show you where it came from.

[DSH quick start](#quick-start) · [Claude Code, Codex & Cursor](plugins/mindmem/README.md) · [Benchmarks](#benchmarks) · [Development and acceptance](docs/development.md) · [Paper](#paper) · [MindMem and Mem0](#comparison) · [Results and reproduction](research/v12/README.md) · [MIT](LICENSE)

| Client | How recall works | Get started |
|---|---|---|
| DeepSeek Harness | MindMem verifies original messages and uses local or model selection. | [Build the DSH patch](#quick-start) |
| Claude Code | Match the prompt to explicitly saved project notes. | [Install from the marketplace](plugins/mindmem/README.md) |
| Codex | Match the prompt to explicitly saved project notes. Both catalog paths install the same plugin. | [Install from the marketplace](plugins/mindmem/README.md) |
| Cursor | Load recent notes at session start and search older notes on demand. | [Install the local plugin](plugins/mindmem/README.md) |

The three additional clients share ranking code and use separate local databases. They never read DSH sessions. The examples, benchmarks and settings below cover DSH and its research tools.

**V12 holdout** · MindMem answered 463 of 500 questions correctly against 419 for Mem0 OSS 3.3.1. Selection and answering averaged 268.45 tokens for MindMem, 51.33% fewer than Mem0. MindMem scored 181/200 on public questions and 63/75 on Chinese temporal questions. Its p95 answer time was 3,388 ms. [Breakdown, extraction and reproduction](research/v12/README.md).

**V11 holdout** · MindMem and Mem0 OSS 3.3.1 answered 459 and 418 of 500 questions correctly. MindMem used 43.13% fewer selection and answer tokens. The eight-answer public gap remains inconclusive, and overall p95 answer time was 610 ms slower. [Public recall, automatic extraction and reproduction](research/v11/README.md).

**V10 holdout** · Across 500 questions, MindMem and Mem0 OSS 3.3.1 reached 98.98% and 97.47% mean source recall, with 467 and 447 correct answers. MindMem used 31.14% fewer DS tokens for selection and answering. The public gap was only two questions and overall p95 answer time was 207 ms slower. [Panel results, 300 extractions and reproduction](research/v10/README.md).

**V9 holdout** · On 500 questions, MindMem and Mem0 OSS reached 98.45% and 97.94% mean source recall, with 434 and 399 correct answers. MindMem used 16.38% fewer WorkBuddy DS V4.1 tokens for selection and answering. [Panel results, 300 extractions, a simulated year and a million records](research/v9/README.md).

**V8 holdout** · On all 70 eligible knowledge updates, both engines retrieved every labeled turn. MindMem answered 55 correctly against 51 for Mem0 OSS and used 9.46% fewer WorkBuddy DS V4.1 tokens for selection and answering. The [separate synthetic reference chains](research/v8/README.md) cost MindMem 0.54 more tokens per question.

**V7 local selection** · [Held-out results, usage and automatic extraction](research/v7/README.md) measure source recall, complete evidence, answer quality and total WorkBuddy DS V4.1 tokens for selection and answering. Both options default to off.

**V6 multi-hop retrieval** · With an extra model pass, mean source Recall@20 reached **83.06% and 84.15%** on two runs of 193 LoCoMo development questions. On 73 separate LongMemEval-S questions, the first run reached **97.9%** against **94.02%** for Mem0 OSS. The extra pass used about 7,681 tokens per question. Both new options default to off. [Results, automatic extraction and retention](research/v6/README.md).

**V5 holdout** · On 48 unseen LongMemEval-S questions, compact mode and Mem0 OSS achieved **92.36% and 92.19%** mean source recall. Both found 125/139 labeled turns. Compact mode cut total index time by **15.31%** and candidate tokens by **20.09%**. It reached only 67.11% on the earlier LoCoMo panel, so the original mode remains the default. [See the comparison and WorkBuddy results](research/v5/README.md).

**V4 comparison** · On 193 LoCoMo multi-hop questions, source Recall@20 was **75.83% for MindMem and 50.26% for Mem0 OSS** with the same Qwen3 embedding model and no reranking. On a separate 112-task panel, WorkBuddy DeepSeek V4.1 Flash used **154.92 and 249.50 tokens per task**, respectively. [See the results, methods and limitations](research/v4/README.md).

### One project, two sessions

| In DSH | What happens |
|---|---|
| Session A · `/memory set test Use pnpm test and start with tests for the files you changed` | MindMem links the rule to your message. |
| Session B, same directory · “The fix is ready. How do I verify it?” | Even though the question omits `pnpm`, MindMem can find the testing rule and check its source before DSH answers. |
| `/memory show test` | Inspect the key, quotation and source. |
| Start a session in another directory | The rule stays in its original project. Only explicit `global:` preferences follow you across projects. |

**Best fit** · Individual developers keeping a small set of project rules. The example retains up to 96 entries per layer for 90 days. Full chat archives, concurrent team writes and per-role access control are outside its scope.

**Data handling** · The local SQLite index stores plaintext. Your model provider receives injected quotes and, on model-selected reads, states and candidates. Requests and injected evidence appear in the session log. Keep secrets out. Deleting an index entry leaves historical sessions and backups intact.

<a id="paper"></a>
## From character memory to project memory

MindMem draws on [We Are What We Remember: Mental-State-Driven Memory for Long-Term Character Dialogue](https://arxiv.org/abs/2611.16223) by Zhicheng Jia et al. (2026). The paper distinguishes answering direct questions from applying a past experience when nobody explicitly asks about it.

[Section 3.2](https://arxiv.org/pdf/2611.16223#page=4) starts with **initial retrieval, then a decision about relevance, then a lookup of linked sources**. In the example above, the model can recognize that the testing rule matters even if the first pass missed the command. It can follow the rule back to the message containing `pnpm test`.

| Step | Paper | DSH implementation |
|---|---|---|
| Organize | Maintain 40 state dimensions linked to past episodes. | A [state index](src/slots.ts) uses those dimensions across preferences, project rules and lessons. |
| Select | A trained Mind model considers the context, states and initial candidates. | [Retrieval](src/retrieval.ts) combines lexical evidence with optional local BGE embeddings. The [selector](src/reasoner.ts) uses your DSH model. |
| Look up | Combine selected episodes with the sources of selected states. | The [plugin](src/index.ts) verifies sources before selection, checks quotes and revisions again before injection, then orders and limits the evidence. |

This is an independent adaptation. The paper's Mind model used supervised fine-tuning and reinforcement learning. This repository does not include the authors’ weights, 2,000 training examples or a replicated MemReal-Bench score.

<a id="comparison"></a>
## MindMem and Mem0

Choose MindMem when you work in DSH and want project isolation, editable keys and source checks against your session history. The plugin runs without a separate memory service. For an application serving multiple users or agents, evaluate [Mem0 Platform or self-hosted Mem0 OSS](https://docs.mem0.ai/platform/platform-vs-oss). They provide SDKs, APIs and identifiers for users, agents and runs.

<a id="benchmarks"></a>
## V4 synthetic tasks

WorkBuddy DeepSeek V4.1 Flash answered all 112 synthetic tasks for each system. We compared MindMem’s bundled DSH settings with Mem0 OSS 3.3.1 using explicit writes. Both systems used the same reader prompt. Each column represents one complete run.

| Metric | MindMem | Mem0 OSS |
|---|---:|---:|
| Applied the rule, DS review | 32/32 | 32/32 |
| Flagged as misuse by DS | 0/64 | 16/64 |
| Required values and links without distractor | 32/32 | 25/32 |
| Forbidden mentions, including warnings | 0/64 | 25/64 |
| Other project exposed / forgotten record reused | 0/16 · 0/16 | 0/16 · 0/16 |
| Temporary replacement present without old value | 16/16 | 6/16 |
| Mean DS tokens per task | 154.92 | 249.50 |
| Median / p95 latency | 1.035 / 2.244 s | 1.121 / 2.368 s |

At least four of the 16 OSS misuse flags involve rejection or historical context. The strict count includes these mentions. See [judge limitations](research/v4/README.md#judge).

The small, explicit histories let MindMem select records locally. More complex requests still incur a model selection call. [Results and methods](research/v4/README.md) cover the final comparison, the separate retrieval experiment and known limits. [V3](research/v3/README.md) retains the historical retest estimates. V4 did not measure hosted Mem0 or automatic fact extraction.

## Multi-hop retrieval with lexical linking

Suppose you tell DSH “Cobalt requires `pnpm verify`” and later “Atlas ships through Cobalt.” You ask how to verify Atlas. One record identifies the intermediate project and the other supplies the command. Our [cross-process test](scripts/smoke.mjs) includes a newer, unrelated theme setting and allows just two candidates. It checks that both relevant quotes reach the main request.

### How much evidence fits in 20 candidates?

| LoCoMo subset | Old recall | Direct¹ | New recall | All sources (old → new) | Mean tokens | Rank p50 |
|---|---:|---:|---:|---:|---:|---:|
| **Multi-hop** | 28.87% | 43.95% | **47.84%** | 21 → **47** / 193 | 781 | 0.171 ms |
| Temporal | 64.55% | 69.12% | 73.12% | 131 → 151 / 217 | 782 | 0.173 ms |
| Open-domain | 33.31% | 41.13% | 40.06% | 13 → 18 / 59 | 777 | 0.172 ms |
| Single-hop | 69.73% | 77.16% | 84.53% | 426 → 519 / 626 | 784 | 0.170 ms |

¹ The old ranker weights matching words by rarity. Direct matching adds English stemming and filters common question words. The new ranker also looks at neighboring records in a session and records sharing uncommon terms. Each version sees the same speaker names and utterances. Recall averages the fraction of labeled sources found per question. “All sources” counts questions with complete coverage.

**The new ranker completed 26 more multi-hop questions and retained all 21 previously complete sets.** Mean candidate text fell from 808 to 781 tokens. Median ranking time rose from 0.066 to 0.171 ms. Evidence was still incomplete for 146 questions. On open-domain questions, linking reduced recall by 1.07 percentage points compared with direct matching.

We used the first three [LoCoMo conversations](https://github.com/snap-research/locomo/blob/3eb6f2c585f5e1699204e3c3bdf7adc5c28cb376/data/locomo10.json) for development and the remaining seven for evaluation. We excluded adversarial questions, our earlier 80 questions and unresolvable labels. The final two columns report estimated `o200k_base` tokens for the new top 20 and median local ranking time on a prepared index. The test searches whole conversations offline, without embeddings, model selection, generation or judging. [Reproduce the comparison](research/README.md#retrieval).

### Earlier question-answering results

This 80-question LoCoMo regression panel **predates the new ranker**. The original selector, active selection capped at eight states per dimension, and research-only routing answered 67, 69 and 71 questions correctly. The final two columns cover selection and answer generation for the routed strategy. The desktop plugin keeps active selection.

| LoCoMo subset | Original | Active | Routed | Mem0 subset | Mean input tokens | Model p50 |
|---|---:|---:|---:|---:|---:|---:|
| Multi-hop (20) | 85.00% | 90.00% | 90.00% | 95.00% | 11,636 | 2.298 s |
| Temporal (21) | 95.24% | 95.24% | 95.24% | 95.24% | 11,433 | 1.669 s |
| Open-domain (18) | 61.11% | 66.67% | 66.67% | 66.67% | 20,876 | 3.515 s |
| Single-hop (21) | 90.48% | 90.48% | 100% | 90.48% | 16,644 | 2.036 s |
| **Overall (80)** | 83.75% | 86.25% | **88.75%** | 87.50% | 14,977 | 2.216 s |

- **Single-hop facts** were the strongest category. Reading BM25 candidates directly also got all single-hop answers right. It matched every routed verdict across all 80 questions while using 11,674 input tokens on average and taking 2.063 s at p50.
- **Multi-hop reasoning** scored 18/20, one behind [Mem0 on those questions](https://github.com/mem0ai/memory-benchmarks/blob/4b61c5d31b9c668a12b4f5e78064248a02c82d2b/results/platform/locomo_results.json). **Open-domain reasoning** accounted for six of the nine routed misses.
- Among 78 questions with verifiable labels, source recall was 81.86% for routing, 82.54% for capped active selection and 83.25% for direct reading. That experiment allowed 200 initial candidates, a different budget from the retrieval test above.

Against Mem0, routing recorded five wins, four losses and 71 ties. MindMem used DeepSeek V4.1 Flash as reader and judge. Mem0 used GPT-5. We sampled eight questions per conversation and used this panel for tuning. **These results do not establish an overall lead.** With a local result file, run `node research/scorecard.ts /path/to/locomo-80.json` to [check the numbers offline](research/README.md).

### Full benchmark coverage

| Full benchmark | MindMem score | Mem0 score | Mem0 tokens | Mem0 p50 |
|---|---:|---:|---:|---:|
| LoCoMo | Unmeasured | 92.5% | 7.0K | 0.88 s |
| LongMemEval | Unmeasured | 94.4% | 6.8K | 1.09 s |
| BEAM (1M) | Unmeasured | 64.1 / 100 | 6.7K | 1.00 s |
| BEAM (10M) | Unmeasured | 48.6 / 100 | 6.9K | 1.05 s |

[Mem0’s April 2026 table](https://github.com/mem0ai/mem0#new-memory-algorithm-april-2026) reports retrieval context tokens and its own latency figures. BEAM shows [mean scores](https://github.com/mem0ai/memory-benchmarks/tree/4b61c5d31b9c668a12b4f5e78064248a02c82d2b#beam) multiplied by 100. We have no comparable full-suite MindMem scores, token counts or p50 measurements yet. Neither subset model times nor local rank times support a speed comparison with Mem0.

<a id="quick-start"></a>
## Quick start

The plugin uses TypeScript. Node.js runs builds, tests and offline score checks. Python is only needed for upstream evaluation and training experiments.

Use Node.js 22.19 or later in the 22.x series, or Node.js 24+. DSH dependencies are pinned to `0.3.0-rc.1`. From the repository root, build the standalone `dist/` directory without a Harness checkout, model download or API key.

```sh
npm ci
npm run build
npm run typecheck
npm test
```

Keep `dist/` intact. The patch resolves the plugin and SQLite provider relative to itself. The example below requires a configured DSH CLI. Real sessions consume your model quota.

```sh
dsh --profile headless --patch ./dist/mindmem.patch.yml "memory set build This project uses pnpm"
dsh --profile headless --patch ./dist/mindmem.patch.yml "Which package manager should I use?"
dsh --profile headless --patch ./dist/mindmem.patch.yml "memory show build"
dsh --profile headless --patch ./dist/mindmem.patch.yml "memory forget build"
```

Use the same working directory, DSH home and patch across runs. Omit the patch to disable the plugin. The example replaces the `storage-domain` configuration and routes `mindmem` to `$DSH_HOME/storages/mindmem.sqlite`. If you have custom routes, merge this route into your configuration and reuse your SQLite provider. Building and testing leave your desktop configuration intact.

### Offline smoke tests

Pass the installed DSH JavaScript entry point. The test launches eight processes in an isolated temporary directory, uses scripted replies to check cross-session recall, acknowledgement-only writes, project isolation and linked evidence, then removes its own directory.

```sh
npm run smoke -- /path/to/@deepseek-ai/dsh/lib/bin.js
```

On Windows you can also run the built plugin with the DSH desktop runtime. Replace the path with your installation. This runs headlessly without installing the plugin or replacing personal settings. Set `DSH_MINDMEM_MODEL` to include a local embedding model.

```powershell
npm run smoke -- --desktop "C:\Program Files\DSH\DeepSeek Harness.exe"
```

The bundle resolves `@deepseek-ai/dsh-session-store` through the host entry point to share the live session instance. Repeat the smoke test after upgrading or moving DSH.

### Manage memories

| Interactive command | Action |
|---|---|
| `/memory` or `/memory search build` | List verified entries or search by relevance. |
| `/memory show lesson:build` | Inspect the quote and source. |
| `/memory set lesson:build Generate types before packaging` | Save a lesson in this directory. |
| `/memory set package Use pnpm` | Save a project rule. Set the same key again to correct it. |
| `/memory set global:language Prefer English` | Share a preference across local projects. Only manual global writes can cross directories. |
| `/memory forget lesson:build` | Remove the key immediately. |

Interactive commands run locally without a model call. Command logs include inputs and outputs. All three layers share the DSH home and retention period. In headless mode, omit the slash and send each command as a separate message. The main model sees the operation status. A successful turn commits a replacement. Lists return verified quotes within the context budget. Forgetting leaves previous injections, session logs and backups intact. Disabling the plugin retains the database.

### Configuration

See the [example patch](src/mindmem.patch.yml).

| Setting | Effect |
|---|---|
| `modelDirectory` | Optional local BGE directory from `DSH_MINDMEM_MODEL`. With no models or services configured, the plugin uses lexical linking. |
| `semanticPort` / `rerankPort` | Omitted by default. Enable [local Qwen3 services](research/v3/README.md) explicitly. Reranking requires embeddings. Only configure trusted loopback listeners. They receive tasks, recent context and verified candidate quotes. |
| `compactSemantic` | Off by default. Set to `true` with `semanticPort`. Embed each distinct quote once and use neighboring scores within a session. Protect the strongest quarter of the shortlist, then apply a bounded length penalty. Returned quotes stay intact. Long evidence can fall outside the shortlist. See [holdout results and trade-offs](research/v5/README.md). |
| `localEvidence` | Optional. Requires `semanticPort` with `compactSemantic`, `evidenceCandidates` and `rerankPort` off. Locally select verbatim project quotes for standalone read-only questions ending in a question mark. Rare alphanumeric references can connect up to three levels of records in at most half the shortlist. Extra unrelated quotes may reach the answer model. Embedding errors and oversized input fall back to the usual selection path. |
| `adaptiveEvidence` | Optional, off by default. Requires `localEvidence`. Follow named references in `Subject: text` notes. Keep up to 6 ordinary, 10 temporal or 18 named or revision-related records, within the existing candidate and context caps. Names may be inferred from the leading notes. Shared names can produce unrelated matches and shorter lists can omit evidence. |
| `structuredEvidence` | Optional, off by default. Requires `adaptiveEvidence`. For up to 256 verified originals, use title references in either direction or repeated capitalized names before vector retrieval. Prefer concise, complementary titled records and keep at most 19. With room for day offsets, temporal questions can show quotes in event order when each has one explicit date. Candidate and context caps still apply. Ambiguous names and terms can cause false matches or omissions. |
| `teamStatements` | Optional. Requires `projectStatements`. Consider English and Chinese team practices, occupational roles, coordinated workflows and recurring requirements and filter additional short-term exceptions. More messages may reach the model and log. False writes remain possible. Without a durability marker, this path cannot overwrite a key. |
| `workflowStatements` | Optional, off by default. Requires `teamStatements`. Let the model evaluate workplace procedures and recurring triggers even without a team pronoun. This includes CI/CD and scheduled demonstrations. The filter distinguishes recurring rights reviews from grants of permission. More originals may reach the model and log. False writes remain possible. Overwriting a key still requires a durability marker. |
| `evidenceCandidates` | Optional. Add one logged call to the same model for read-only turns within the existing timeout. Requires `compactSemantic`, a value above `maxCandidates` and no `rerankPort`. V6 tested 112 to select 20. Visible rows and byte limits apply. More verified quotes can reach the provider and session log. |
| `projectStatements` | Optional. Set to `true` to consider standalone English or Chinese first-person project facts. This additional path cannot replace existing keys without a durability marker. With no available memory and no prior context, eligible writes use a shorter extraction prompt. Successful completion and exact quote checks still apply. |
| `directReadLimit` | The bundled patch enables local selection for up to six verified project quotes. Omit this field to use the selector on eligible reads. |
| `simpleCandidates` / `simpleMaxTokens` | Routine read-only tasks use at most 6 initial candidates and 1,024 selector output tokens in the example. The overall limits still apply. |
| `maxCandidates` | Caps local search and the initial verified candidate pool at 20 in the example. |
| `maxEvidence` | Caps combined, deduplicated evidence at 16 in the example. |
| `role` | Public identity of the responding assistant. |
| `recentTurns` | Recent eligible user messages to include in selection. |
| `consolidateEvery` | Number of new records in a layer before an automatic write can trigger consolidation. |
| `consolidationWindow` | Recent records per consolidation, at least the trigger count. |
| `maxEntries` | Most recently updated entries to retain in each layer. |
| `maxAgeMs` | Expired sources leave selection immediately and are cleaned on the next write. |
| `maxInputBytes` | UTF-8 limit for auxiliary requests. Drop lower-ranked candidates first. Skip selection if all states still exceed the limit. |
| `maxContextBytes` | UTF-8 budget for the entire recalled message. Skip records that do not fit. |
| `maxTokens` | Maximum model output per auxiliary request. |
| `timeoutMs` | Deadline for selection and source lookup. |

<a id="understand-the-implementation"></a>
## How it works

To enable vector ranking, download `tokenizer.json`, `tokenizer_config.json` and `onnx/model_quantized.onnx` from the [pinned BGE-small-zh revision](https://huggingface.co/Xenova/bge-small-zh-v1.5/tree/75c43b069aac4d136ba6bc1122f995fedcfd2781). Place the three files directly in the model directory. The plugin checks their digests and runs ONNX locally. Invalid directories fail at startup. Older records without vectors remain eligible for lexical matches.

After a successful turn, a serial queue generates embeddings, skips exact duplicates on automatic insertion and removes expired records from the affected layer. Reads and shutdown wait for queued writes. Stale edits cannot overwrite newer records.

Manual search combines optional cosine similarity with query coverage weighted by word rarity in visible records. Recency breaks ties. Automatic recall also indexes verified quotes. It makes one pass from direct matches to adjacent visible records in each session and records linked by uncommon terms. Only the strongest link contributes to each candidate. Promoted records cannot expand again. The plugin checks current revisions again before injecting any selected evidence.

With `localEvidence` off, for a first-turn read with only verbatim project records, local selection matches significant terms and bilingual task types. It can follow one capitalized identifier to a second source. A miss injects nothing, so a paraphrase with no matching terms or topic can be missed. Ambiguous matches, recognized recall requests, past outcomes, prior dialogue, write-enabled tasks, summaries, other memory layers and configured embeddings use the model selector. The candidate and evidence caps also bound local selection.

The model selector reads populated [Appendix A](https://arxiv.org/pdf/2611.16223#page=11) dimensions and ranked episodes. The standard write selector includes all 40 dimensions. Manual entries double as cues. Each source is verified before ranking or selection. The selector suggests a reply and independently selects states and episodes. States may link to sources outside the initial pool.

The plugin validates all references before keeping the first eight distinct selections per dimension. Excess selections discard the suggestion and proposed write. An unknown reference invalidates the selection. Before injection, the plugin checks session, event position, time, quote span, digest and current revision. Shared records must match an explicit global write. The main model receives chronological evidence. Suggestions and states appear only when all selected sources fit. Suggestions never become historical facts.

Only a successful turn can commit a logged user quote. Explicit declarations beginning with “remember” or “记住” can save their first sentence if selection fails. An acknowledgement-only request still allows correction of an existing key while suppressing recalled quotes and suggestions in the main request. Assistant replies and injected text cannot become evidence.

With the example settings, ten new records in a layer allow an automatic write to trigger background consolidation over the latest 20 verified records. Summaries can link several quotes. Stale consolidation results are discarded. Deleting or replacing a source invalidates dependent summaries on the next read. Global preferences skip consolidation.

<a id="model-experience"></a>
## What reaches the model

When it calls the selector, the plugin logs the auxiliary request as `plugin:mindmem/request`. The selector matches subjects, attributes and intermediate links, even when an index cue omits the value. The main request receives a logged `mindmem` message containing source locations and quotes marked as untrusted. The reader should check names and dates and acknowledge missing evidence. A memory cannot authorize an action. Pending automatic writes include a status message. Lists request exact keys and quotes. Unverifiable sources are omitted. Selector failure leaves the main request available.

**Token use** · An eligible turn can add one selection request, bounded recall text and a later consolidation request. Evidence review can add one more call on read-only turns. Management commands bypass selection. Read-only requests omit write instructions and skip selection when there are no visible records. The example allows up to 4,096 output tokens per auxiliary call and 30 seconds for selection and verification. A reasoning model may run out of tokens before producing JSON.

**KV cache** · Evidence follows the reusable prefix. Older messages remain visible until compaction.

<a id="known-limitations-and-deferred-work"></a>
## Limits

Use a private DSH home and one writing host at a time. The plugin screens common credential patterns but cannot detect every secret. Disable it for sensitive tasks. By default, automatic learning requires a durable-intent marker in English or Chinese. Both modes suppress automatic writes for recognized refusals such as “skip storing this conversation”. Only local root sessions qualify. Remote runs, sub-sessions and sessions whose working directory changed are excluded. The selector can miss or misapply preferences. Correct them by key.

## Sources

The public QA scripts run separately from the desktop plugin. The repository includes split definitions, reproduction scripts and aggregate results. Per-question logs stay local. User sessions, weights and credentials stay outside the repository.

The test adapter in `tests/fixtures/mock-adapter.ts` comes from [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/blob/bb6cdc38265d7e445b9ae6e18ff025cc918a9b87/packages/core/agent-loop/tests/mock-adapter.ts) under the [MIT license](LICENSE).
