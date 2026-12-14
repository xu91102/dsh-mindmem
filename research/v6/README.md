# Evidence selection, automatic extraction and retention

**English** · [简体中文](README.zh-CN.md) · [Project](../../README.md) · [Run summaries](summary.json) · [Earlier cost study](../v5/README.md)

The optional evidence pass exceeded 80% mean source Recall@20 on both runs of each panel. It adds substantial model usage. The two systems also differ on automatic writes. This study cannot establish overall superiority over Mem0.

## Paired retrieval

Each cell gives mean recall and the number of questions for which the first 20 distinct original turns covered **all** labeled evidence. Each question contributes its own fraction of labeled turns found. Repeated runs use the same questions and fresh WorkBuddy calls. Neither run replaces any part of the other.

| Panel | Compact alone | With evidence pass | Repeat | Mem0 OSS 3.3.1 |
|---|---:|---:|---:|---:|
| [LoCoMo development, 193](locomo-mindmem.jsonl) | 67.11% · 72 | 83.06% · 120 | 84.15% · 120 | 50.26% · 41 |
| [LongMemEval-S regression, 48](previous-mindmem.jsonl) | 92.36% · 38 | 99.65% · 47 | 99.65% · 47 | 92.19% · 40 |
| [LongMemEval-S held out, 73](blind-mindmem.jsonl) | 92.65% · 62 | 97.90% · 68 | 97.72% · 70 | 94.02% · 63 |

On the 73 new questions, MindMem retrieved more of the labeled sources on 7, fewer on 1 and the same fraction on 65 in the first run. See the [paired rows](paired.csv), [new OSS rankings](blind-mem0.jsonl) and [second runs](repeat/). The sample sizes and shared histories limit generalization. A repeat measures variation on the same examples.

**Protocol.** [LoCoMo](../README.md#retrieval) covers the seven evaluation histories used previously, excluding the historical 80-question panel and items with unresolved evidence. The first three histories were used for development, including a 41-question selector pilot. Treat the 193 as regression data too. For [LongMemEval-S](../v5/protocol.md), the first 48 answerable multi-session IDs in SHA-256 order were previously evaluated. We reserved the other 73, fixed the selector and sample before scoring, and made no changes based on these questions. The splits have disjoint question IDs. Public conversations can overlap. This is no longer an unused test set.

Both arms use the same full speaker-labeled turns on LoCoMo and the same original user turns, newest identical occurrence retained, on LongMemEval-S. Only scoring sees evidence labels. Each SDK write stores an explicit original turn with inference off. The two regression panels reuse [previous LoCoMo](../v5/oss-old.jsonl) and [previous LongMemEval-S](../v5/mem0.jsonl) SDK results. The remaining 73 use fresh SDK indices. All embeddings use the same local Qwen3-Embedding-0.6B Q8 model. V6 reused text-keyed embedding results across runs and arms. Index time was not remeasured. The 15.31% lower indexing time reported in V5 belongs to its separate 48-question compact run.

**What the plugin can do.** Set `semanticPort`, `compactSemantic: true` and `evidenceCandidates: 112` to enable an extra logged DSH model call on read-only turns with more records than the current candidate limit. It receives verified quotes, local position numbers and anonymous session numbers. It can promote positions only. Remaining slots retain local order. Invalid output or an oversized request falls back to the local shortlist. Expired time or a changed source may cancel recall. The normal selector still runs within the shared deadline. No global preferences can be created through this pass.

The benchmark uses exactly 20 returned items and a pool of up to 112. It evaluates the ranker in isolation. The sample plugin has additional limits including six simple candidates, 16 injected quotes, 96 records per layer and a 90-day lifetime. Its scope checks, source verification, final selector and context budget can change what reaches an actual DSH answer.

## Token costs and answers

Mean tokens per question. Quote lengths sum o200k_base counts over unabridged text. WorkBuddy usage includes input plus output. The pool text is already included in the selector request. Avoid adding those columns together.

| First run | Local 20 | Pool text | DS selection | Returned 20 | OSS 20 |
|---|---:|---:|---:|---:|---:|
| LoCoMo | 604.83 | 4,176.87 | 5,104.11 | 724.27 | 612.68 |
| Previous 48 | 847.08 | 6,964.94 | 8,058.69 | 808.31 | 1,060.10 |
| Held-out 73 | 771.74 | 6,583.78 | 7,681.32 | 803.99 | 908.14 |

The extra call buys recall. It exceeds a 300-token budget on its own and the returned LoCoMo quotes also exceed the OSS token count. The earlier [112 synthetic tasks](../v4/README.md) tested much shorter inputs. OSS search has no generation cost here.

[WorkBuddy DeepSeek V4.1 Flash](../live-gateway.ts) handled selection, answering, grading and both automatic extractors at temperature zero with thinking disabled. On the new 73, the same [reader](../blind-input.ts) received each system’s first 20 full turns and dates. The [reader log](reader.jsonl) shows 55/73 and 48/73 correct for MindMem and OSS. Mean reader usage was 1,374.64 and 1,486.85 tokens. Mean selection plus reader usage was 9,055.96 and 1,486.85. Grading consumed another 144.55 and 148.68 tokens. The judge saw the reference and one response without a system label. It can share errors with the reader. No human correctness assessment was performed.

## Automatic extraction

Each row in the [two synthetic panels](../automatic.ts) supplies one ordinary bilingual project statement or temporary request to an empty store. There are 12 lasting facts including four implicit ones and six temporary requests per panel. Each case has a distinctive marker. We check the saved text for that marker case-insensitively. This detects retention, not semantic correctness or later application. Development cases informed implementation. The separate follow-up cases were written afterwards and include statements with no first-person subject.

| Panel and arm | Lasting markers | Temporary markers stored ↓ | Calls | Mean DS tokens per turn |
|---|---:|---:|---:|---:|
| Development · [default](auto-mindmem.jsonl) | 6/12 | 0/6 | 8 | 378.17 |
| Development · [projectStatements](auto-statements.jsonl) | 12/12 | 0/6 | 12 | 127.50 |
| Development · [OSS](auto-mem0.jsonl) | 12/12 | 4/6 | 18 | 7,855.78 |
| Follow-up · [default](fresh/auto-mindmem.jsonl) | 4/12 | 0/6 | 8 | 373.33 |
| Follow-up · [projectStatements](fresh/auto-statements.jsonl) | 10/12 | 0/6 | 10 | 106.11 |
| Follow-up · [OSS](fresh/auto-mem0.jsonl) | 12/12 | 5/6 | 18 | 7,855.56 |

The [DSH loop](../automatic.live.ts) uses a scripted acknowledgement and a second session to list source-verified quotes. The optional `projectStatements` setting admits additional first-person project facts and uses a short prompt without prior memory or dialogue. Skipped calls count as zero tokens. [Mem0](../mem0/automatic.ts) uses SDK `add` with inference enabled, its original extraction messages and `getAll`. The isolated process routes generation through WorkBuddy using the OpenAI web fetch shim. No manual writes, hosted service, multi-turn conflict resolution or human grading were involved. The archived observations contain marker results and costs, without generated raw text.

## Retention and scale

The [SQLite test](../../tests/retention.spec.ts) advances a simulated clock from day 0 through day 365 and reopens the file 12 times. It checks the day-90 inclusion point and expiry, daily writes, corrections, deletion, rejection of a stale rewrite and a separate project. This exercises the index. Original session logs have their own retention requirements.

The [in-memory ranker workload](../scale.ts) links 50,000 service records to 50,000 team records with unique identifiers. Both required records appeared in the top 20 for 100/100 queries. A [single run](scale.json) on an Apple M5 took 2.800 s to prepare and 20/89 ms at query p50/p95. It omits persistent storage, session verification and generation. Neither test has a corresponding Mem0 run. Neither measures a year of actual use or desktop capacity.

## Reproduce

Use Node 24.22.3, the pinned [LoCoMo](../README.md#retrieval) and [LongMemEval-S](../v5/protocol.md) files. From the repository root, set LOCO and LONG to their absolute paths. The offline script checks dataset fingerprints, question membership, source IDs, request digests, position selection, quote lengths and usage fields. It aggregates the archived grader and marker decisions without reconstructing private outputs.

```sh
npm ci
node research/evidence-scorecard.ts "$LOCO" "$LONG"
node research/evidence-scorecard.ts "$LOCO" "$LONG" research/v6 --pairs
node research/scale.ts
npm test -- --no-cache tests/retention.spec.ts tests/evidence.spec.ts tests/memory.spec.ts
```

Live runs cost tokens. Install `npm ci --prefix research/mem0`, start the [pinned local embedding server](../v5/README.md#reproduce) on 48626 and configure the local WorkBuddy gateway with MAGPIE_GATEWAY_KEY in the process environment. Set RUN to an empty private directory. Keep raw reader logs private. The archived V5 baselines must remain available alongside this checkout.

```sh
export MINDMEM_SYNTHETIC_LIVE=yes MINDMEM_HOLDOUT_LIVE=yes MINDMEM_AUTO_LIVE=yes
mkdir -p "$RUN/repeat" "$RUN/fresh"
for D in "$RUN" "$RUN/repeat"; do
  node research/evidence-run.ts "$LOCO" locomo mindmem 48626 "$D"
  node research/evidence-run.ts "$LONG" previous mindmem 48626 "$D"
  node research/evidence-run.ts "$LONG" blind mindmem 48626 "$D"
done
node research/evidence-run.ts "$LONG" blind mem0 48626 "$RUN"
node research/blind-reader.ts "$LONG" "$RUN" --remaining
for P in development fresh; do
  export MINDMEM_AUTO_PANEL="$P" MINDMEM_RUN_DIR="$RUN"
  if [ "$P" = fresh ]; then export MINDMEM_RUN_DIR="$RUN/fresh"; fi
  MINDMEM_PROJECT_STATEMENTS=no node_modules/.bin/vitest run --config research/vitest.automatic.ts --no-cache
  MINDMEM_PROJECT_STATEMENTS=yes node_modules/.bin/vitest run --config research/vitest.automatic.ts --no-cache
  node research/mem0/automatic.ts 48626
done
node research/evidence-scorecard.ts "$LOCO" "$LONG" "$RUN"
```
