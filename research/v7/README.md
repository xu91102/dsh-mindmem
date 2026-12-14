# Local selection and automatic project memory

**English** · [简体中文](README.zh-CN.md) · [Project](../../README.md) · [Summary](summary.json) · [Paired rows](paired.csv) · [Run fingerprints](freeze.json)

On 92 new cross-session temporal questions, MindMem retrieved more labeled evidence and spent **10.22% fewer WorkBuddy tokens** per question on selection and answering. The grader credited Mem0 with two more correct answers. On the first 48 earlier questions local recall fell below 95%. Both new features are optional. Implicit team facts tied. Across both durable categories MindMem retained two fewer markers, with fewer temporary writes.

| New temporal questions | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| Mean source Recall@20 | **98.88%** | 96.74% |
| Labeled sources retrieved | 214/218 | 206/218 |
| All sources present | 89/92 | 86/92 |
| Mean original quote tokens | 903.52 | 1,069.55 |
| Mean DS selection tokens | 0 | 0 |
| Mean DS selection + answer tokens | **1,490.77** | 1,660.39 |
| Grader accepted | 69/92 | **71/92** |

[MindMem](temporal/mindmem.jsonl) led on recall for six questions and tied [Mem0](temporal/mem0.jsonl) for 86. It used fewer tokens on 79. The [grader](temporal/reader.jsonl) accepted only MindMem on eight questions and only Mem0 on ten. We score the 95% retrieval target independently of answer accuracy.

## Earlier multi-session questions

| Panel | MindMem mean recall · complete | Mem0 mean recall · complete |
|---|---:|---:|
| [Tuning subset, 24](dev24/mindmem.jsonl) | 97.92% · 22 | 93.13% · 21 |
| [First 48 including the 24](previous/mindmem.jsonl) | 93.89% · 40 | 92.19% · 40 |
| [Other 73](blind/mindmem.jsonl) | 95.39% · 65 | 94.02% · 63 |

The [24 paired development answers](dev24/reader.jsonl) averaged 1,416.63 vs 1,516.17 DS tokens, with 18 vs 17 accepted. All 121 old questions were reranked locally. The 48 and 73 comparisons reuse [V5](../v5/mem0.jsonl) and [V6](../v6/blind-mem0.jsonl) SDK rankings, respectively. Their reader was not rerun beyond the 24. The optional [V6 model pass](../v6/README.md) still offers a higher-cost alternative. Its original first-run recall on these two panels was 99.65% and 97.90%.

## Automatic extraction

Each input starts with empty storage. Neither system receives a memory command. WorkBuddy DS V4.1 Flash generated new bilingual messages after each implementation was fixed. The two systems saw identical messages. MindMem used the plugin with `projectStatements` and `teamStatements` enabled, a scripted acknowledgement and a new session for `memory list`. The live model decided whether to write. Mem0 used its OSS SDK with `infer: true` and a subsequent store read. A durable hit requires the assigned tool name in a persisted record, ignoring case. A temporary error counts **any** saved record, including one without the marker.

| Final fresh panel | MindMem | Mem0 OSS |
|---|---:|---:|
| Preferences and standing rules | 22/24 | 24/24 |
| Implicit team facts | 23/24 | 23/24 |
| Durable markers retained | 45/48 | 47/48 |
| Temporary messages stored | 0/24 | 22/24 |
| Model calls | 45/72 | 72/72 |
| Mean extraction DS tokens per input | 175.63 | 7872.26 |

Both arms retained 23 of 24 implicit team facts. MindMem retained two fewer standing rules. Its three misses were two English policies rejected before extraction and one ticket description containing “password” filtered by the credential screen. Mem0 stored 22 temporary inputs, MindMem stored none. The long-term marker retention target is still short by two.

[Inputs](panel.ts) · [Generation prompts and usage](generation.json) · [MindMem](auto/auto-team.jsonl) · [Mem0](auto/auto-mem0.jsonl). Each language contributes twelve inputs per category. The final panel uses 72 new sentences and names. The prompts target project statements and stable rules. This tests one-turn extraction and retention of a marker, not full semantic fidelity, multi-turn corrections or hosted Mem0. The generator and extractors share a model family. The reported costs include actual input and output for extraction only, with zero for skipped calls. Generation, grading, local embeddings and scripted acknowledgements are separate.

### Earlier iterations

The table shows retained durable markers on each first attempt and on a complete replay with the final classifier. We used the failures for development. No answers or extractions were substituted into the first attempts. The replay reuses that panel's original Mem0 results.

| Development panel | First MindMem | Final MindMem | Mem0 | Temporary writes, final MindMem / Mem0 |
|---|---:|---:|---:|---:|
| [First](pilot/panel.ts) | 23/32 | 32/32 | 31/32 | 0 / 14 of 16 |
| [Second](round2/panel.ts) | 24/32 | 32/32 | 31/32 | 0 / 14 of 16 |
| [Third](round3/panel.ts) | 39/48 | 48/48 | 47/48 | 0 / 24 of 24 |
| [Fourth](round4/panel.ts) | 42/48 | 45/48 | 48/48 | 0 / 20 of 24 |
| [Fifth](round5/panel.ts) | 41/48 | 48/48 | 48/48 | 0 / 24 of 24 |

The [summary](summary.json) also preserves intermediate full replays. Early versions missed recurring requirements and department names. The final opt-in allows one introductory clause in short standalone statements. For qualifying first turns the model proposes a topic and decides whether to save. The plugin binds it to the original text without asking the model to transcribe it. Existing source and completion checks still apply. The extra path cannot replace an existing key without a durability marker. This can send more messages to the model and session log. Filtering can miss a fact or store an unintended statement.

## What the numbers cover

**Data.** We took all answerable temporal-reasoning questions from the [pinned LongMemEval-S file](../v5/protocol.md) with evidence in two or more user sessions. The [loader](../holdout.ts) verifies the file digest and the ordered IDs. These 92 questions have 218 distinct labeled user turns within their histories. None of these labeled texts exactly match labeled texts from the earlier 121 multi-session questions after trimming. The corpus and distractor turns can overlap. This is a turn-level temporal test, separate from the older multi-session and LoCoMo results. We fixed the ranker before scoring the new sample. The first 24 previously evaluated multi-session IDs in SHA-256 order were used for tuning.

**Retrieval.** Each question gets an isolated history. Keep complete trimmed user turns and the latest occurrence of identical text. Both systems rank 20 distinct originals. Neither receives answers, evidence annotations or dates for ranking. Mem0 OSS 3.3.1 uses explicit writes with inference off. MindMem combines an instructed query and a plain query, downweights common language, and scores distinctive terms and descriptions of events. The first eight results keep their initial scores. For the remaining slots, longer alternatives incur a further penalty. Long evidence can be missed. Mean recall averages the fraction of labeled turns found for each question. Complete coverage requires every labeled turn. Quoted tokens count each complete turn with o200k_base, excluding dates and framing.

**Usage.** The same local Qwen3-Embedding-0.6B Q8 weights served both engines. We cached vectors by exact input text. This study makes no indexing or latency claim. Selection uses zero generative calls on both arms. The [reader](../blind-input.ts) receives the same instructions and JSON format, 20 original turns with dates in rank order, current date and question. Selection plus answering counts actual WorkBuddy input and output tokens, including framing. The quote estimate is already represented in the prompt. We report extraction and grading separately. The reader order alternates by question. The same WorkBuddy DS V4.1 Flash model grades each first answer against the reference without seeing the system name or competing answer. This is an automated judgment and can be wrong.

**Plugin scope.** The comparison runs the production ranker and a shared reader. It does not measure a full DSH session. To use the local path, set `semanticPort` to a trusted loopback embedding server and enable `localEvidence` in the patch. Leave `compactSemantic`, `evidenceCandidates` and `rerankPort` off. The local shortcut requires a standalone read-only question ending in a question mark and only verified verbatim project records with no slots, summaries or other layers. An embedding failure or oversized request uses the ordinary fallback if time permits. Source checks, retention, chronological rendering and byte limits still apply. The sample patch allows six simple candidates, 16 injected records and 96 entries per layer. Raise `simpleCandidates`, `maxCandidates` and `maxEvidence` to 20 for this width and provision adequate history and context capacity. The local path can pass irrelevant quotes to the answer model. Removing the opt-ins restores the previous behavior. No stored format changes.

**Audit trail.** The [fingerprints](freeze.json) describe the final classifier, the ranker and supporting files. The local CLI also accepts the two regression panels. It gained those flags and a type-only SDK declaration after the primary ranking run. Neither changed selection. The first 24 rankings matched byte for byte on the 48-question replay. The [sample](../holdout.ts) and [reader](../blind-input.ts) are pinned. We verified all 368 new reader and grader calls against the private attempt ledger, with no replacement or unreported retry. Earlier extraction versions have their own observations. All earlier panels are development data. We generated the last panel after fixing the classifier and did not use it to adjust the rules.

The fifth panel exposed a gap in handling polite Chinese workflow directions. The classifier now distinguishes polite phrasing from temporary scope and an effective date from an expiry. On the fourth panel, two messages mentioning design tokens were excluded by the existing credential screen, including its Chinese equivalent. We retained those misses in the denominator. Disabling that screen to improve a benchmark would expose sensitive input. The current model can still reject an ordinary project statement. Removing either opt-in does not remove entries already saved.

## Reproduce

Set LONG to the pinned cleaned JSON. Run from the project root on Node 24.22.3. These commands need no key. They validate the dataset, IDs, distinct source positions, reader prompt hashes, model identity and token fields. They cannot independently verify provider billing or regrade private answers.

```sh
npm ci
node research/local-scorecard.ts "$LONG"
node research/local-scorecard.ts "$LONG" research/v7 --pairs
```

For a paid rerun, set RUN to a new private directory. Use [the local server settings](../v5/README.md#reproduce) with enough context for long turns. This run used llama.cpp build 10964 with 4,096 context for ordinary turns and 9,216 or 16,384 for long inputs. Batch sizes and floating-point precision can affect close ranks. Configure the local WorkBuddy gateway on 127.0.0.1 port 3425 with MAGPIE_GATEWAY_KEY in the environment. The [adapter](../live-gateway.ts) checks the returned model ID `workbuddy/deepseek-v4.1-flash`. Keep SQLite attempts, raw answers and gateway details private. The script below copies only historical extraction observations. All current test data is now public and should count as regression data for future changes.

```sh
npm ci --prefix research/mem0
export MINDMEM_SYNTHETIC_LIVE=yes MINDMEM_HOLDOUT_LIVE=yes MINDMEM_AUTO_LIVE=yes
mkdir -p "$RUN/auto" "$RUN/dev24" "$RUN/temporal"
for P in dev24 temporal
do
  node research/local-run.ts "$LONG" "$P" mindmem 48626 "$RUN/$P"
  node research/local-run.ts "$LONG" "$P" mem0 48626 "$RUN/$P"
  node research/blind-reader.ts "$LONG" "$RUN/$P" "--$P"
done
export MINDMEM_AUTO_PANEL=v7 MINDMEM_RUN_DIR="$RUN/auto"
MINDMEM_PROJECT_STATEMENTS=yes MINDMEM_TEAM_STATEMENTS=yes node_modules/.bin/vitest run --config research/vitest.automatic.ts --no-cache
node research/mem0/automatic.ts 48626
cp -R research/v7/pilot research/v7/round2 research/v7/round3 research/v7/round4 research/v7/round5 "$RUN/"
for P in previous blind
do
  mkdir -p "$RUN/$P"
  node research/local-run.ts "$LONG" "$P" mindmem 48626 "$RUN/$P"
done
node research/local-scorecard.ts "$LONG" "$RUN"
```
