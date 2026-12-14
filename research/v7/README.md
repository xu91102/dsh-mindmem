# Local selection and automatic project memory

**English** · [简体中文](README.zh-CN.md) · [Project](../../README.md) · [Summary](summary.json)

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

MindMem led on recall for six questions and tied Mem0 for 86. It used fewer tokens on 79. The grader accepted only MindMem on eight questions and only Mem0 on ten. We score the 95% retrieval target independently of answer accuracy.

## Earlier multi-session questions

| Panel | MindMem mean recall · complete | Mem0 mean recall · complete |
|---|---:|---:|
| First 48 | 93.89% · 40 | 92.19% · 40 |
| Other 73 | 95.39% · 65 | 94.02% · 63 |

The original regression comparisons reused the [V5](../v5/README.md) and [V6](../v6/README.md) SDK rankings. Current runs regenerate both baselines locally. These 121 questions measure retrieval only.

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

[Panel generator](../generate-team.ts) · [Prompts and validation](panel.ts). Each language contributes twelve inputs per category. The final panel uses 72 new sentences and names. The prompts target project statements and stable rules. This tests one-turn extraction and retention of a marker, not full semantic fidelity, multi-turn corrections or hosted Mem0. The generator and extractors share a model family. The reported costs include actual input and output for extraction only, with zero for skipped calls. Generation, grading, local embeddings and scripted acknowledgements are separate.

## What the numbers cover

**Data.** We took all answerable temporal-reasoning questions from the [pinned LongMemEval-S file](../v5/protocol.md) with evidence in two or more user sessions. The [loader](../holdout.ts) verifies the file digest and the ordered IDs. These 92 questions have 218 distinct labeled user turns within their histories. None of these labeled texts exactly match labeled texts from the earlier 121 multi-session questions after trimming. The corpus and distractor turns can overlap. This is a turn-level temporal test, separate from the older multi-session and LoCoMo results. We fixed the ranker before scoring the new sample. The first 24 previously evaluated multi-session IDs in SHA-256 order were used for tuning.

**Retrieval.** Each question gets an isolated history. Keep complete trimmed user turns and the latest occurrence of identical text. Both systems rank 20 distinct originals. Neither receives answers, evidence annotations or dates for ranking. Mem0 OSS 3.3.1 uses explicit writes with inference off. MindMem combines an instructed query and a plain query, downweights common language, and scores distinctive terms and descriptions of events. The first eight results keep their initial scores. For the remaining slots, longer alternatives incur a further penalty. Long evidence can be missed. Mean recall averages the fraction of labeled turns found for each question. Complete coverage requires every labeled turn. Quoted tokens count each complete turn with o200k_base, excluding dates and framing.

**Usage.** The same local Qwen3-Embedding-0.6B Q8 weights served both engines. We cached vectors by exact input text. This study makes no indexing or latency claim. Selection uses zero generative calls on both arms. The [reader](../blind-input.ts) receives the same instructions and JSON format, 20 original turns with dates in rank order, current date and question. Selection plus answering counts actual WorkBuddy input and output tokens, including framing. The quote estimate is already represented in the prompt. We report extraction and grading separately. The reader order alternates by question. The same WorkBuddy DS V4.1 Flash model grades each first answer against the reference without seeing the system name or competing answer. This is an automated judgment and can be wrong.

**Plugin scope.** The comparison runs the production ranker and a shared reader. It does not measure a full DSH session. To use the local path, set `semanticPort` to a trusted loopback embedding server and enable `localEvidence` in the patch. Leave `compactSemantic`, `evidenceCandidates` and `rerankPort` off. The local shortcut requires a standalone read-only question ending in a question mark and only verified verbatim project records with no slots, summaries or other layers. An embedding failure or oversized request uses the ordinary fallback if time permits. Source checks, retention, chronological rendering and byte limits still apply. The sample patch allows six simple candidates, 16 injected records and 96 entries per layer. Raise `simpleCandidates`, `maxCandidates` and `maxEvidence` to 20 for this width and provision adequate history and context capacity. The local path can pass irrelevant quotes to the answer model. Removing the opt-ins restores the previous behavior. No stored format changes.

## Reproduce

Use Node 24.22.3 and `npm ci` from the project root. Set LONG to the [pinned LongMemEval-S file](../v5/protocol.md). For a paid rerun, set RUN to a new private directory. Use [the local server settings](../v5/README.md#reproduce) with enough context for long turns. This run used llama.cpp build 10964 with 4,096 context for ordinary turns and 9,216 or 16,384 for long inputs. Batch sizes and floating-point precision can affect close ranks. Configure the local WorkBuddy gateway on 127.0.0.1 port 3425 with MAGPIE_GATEWAY_KEY in the environment. The [adapter](../live-gateway.ts) checks the returned model ID `workbuddy/deepseek-v4.1-flash`. Keep SQLite attempts, raw answers and gateway details private. Generate a single local panel for both extractors. Wording may differ on a new run. Each new result carries a SHA-256 digest of the input text. The scorecard checks it against the local panel. Older records require the matching original text to supply these digests.

```sh
npm ci --prefix research/mem0
export MINDMEM_SYNTHETIC_LIVE=yes MINDMEM_HOLDOUT_LIVE=yes MINDMEM_AUTO_LIVE=yes
mkdir -p "$RUN/auto"
for panel in temporal previous blind; do
  mkdir -p "$RUN/$panel"
  for engine in mindmem mem0; do
    node research/local-run.ts "$LONG" "$panel" "$engine" 48626 "$RUN/$panel"
  done
done
node research/blind-reader.ts "$LONG" "$RUN/temporal" --temporal
export MINDMEM_AUTO_PANEL=v7 MINDMEM_RUN_DIR="$RUN/auto"
node research/generate-team.ts
MINDMEM_PROJECT_STATEMENTS=yes MINDMEM_TEAM_STATEMENTS=yes node_modules/.bin/vitest run --config research/vitest.automatic.ts --no-cache
node research/mem0/automatic.ts 48626
node research/local-scorecard.ts "$LONG" "$RUN"
```

The last command reads local results offline. Append `--pairs` for a private CSV export.
