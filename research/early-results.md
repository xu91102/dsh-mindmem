# Earlier evaluations · V4 and LoCoMo

**English** · [简体中文](early-results.zh-CN.md) · [Back to MindMem](../README.md) · [See V12 results and methods](v12/README.md)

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

At least four of the 16 OSS misuse flags involve rejection or historical context. The strict count includes these mentions. See [judge limitations](v4/README.md#judge).

The small, explicit histories let MindMem select records locally. More complex requests still incur a model selection call. [Results and methods](v4/README.md) cover the final comparison, the separate retrieval experiment and known limits. [V3](v3/README.md) retains the historical retest estimates. V4 did not measure hosted Mem0 or automatic fact extraction.

## Multi-hop retrieval with lexical linking

Suppose you tell DSH “Cobalt requires `pnpm verify`” and later “Atlas ships through Cobalt.” You ask how to verify Atlas. One record identifies the intermediate project and the other supplies the command. Our [cross-process test](../scripts/smoke.mjs) includes a newer, unrelated theme setting and allows just two candidates. It checks that both relevant quotes reach the main request.

### How much evidence fits in 20 candidates?

| LoCoMo subset | Old recall | Direct¹ | New recall | All sources (old → new) | Mean tokens | Rank p50 |
|---|---:|---:|---:|---:|---:|---:|
| **Multi-hop** | 28.87% | 43.95% | **47.84%** | 21 → **47** / 193 | 781 | 0.171 ms |
| Temporal | 64.55% | 69.12% | 73.12% | 131 → 151 / 217 | 782 | 0.173 ms |
| Open-domain | 33.31% | 41.13% | 40.06% | 13 → 18 / 59 | 777 | 0.172 ms |
| Single-hop | 69.73% | 77.16% | 84.53% | 426 → 519 / 626 | 784 | 0.170 ms |

¹ The old ranker weights matching words by rarity. Direct matching adds English stemming and filters common question words. The new ranker also looks at neighboring records in a session and records sharing uncommon terms. Each version sees the same speaker names and utterances. Recall averages the fraction of labeled sources found per question. “All sources” counts questions with complete coverage.

**The new ranker completed 26 more multi-hop questions and retained all 21 previously complete sets.** Mean candidate text fell from 808 to 781 tokens. Median ranking time rose from 0.066 to 0.171 ms. Evidence was still incomplete for 146 questions. On open-domain questions, linking reduced recall by 1.07 percentage points compared with direct matching.

We used the first three [LoCoMo conversations](https://github.com/snap-research/locomo/blob/3eb6f2c585f5e1699204e3c3bdf7adc5c28cb376/data/locomo10.json) for development and the remaining seven for evaluation. We excluded adversarial questions, our earlier 80 questions and unresolvable labels. The final two columns report estimated `o200k_base` tokens for the new top 20 and median local ranking time on a prepared index. The test searches whole conversations offline, without embeddings, model selection, generation or judging. [Reproduce the comparison](README.md#retrieval).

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

Against Mem0, routing recorded five wins, four losses and 71 ties. MindMem used DeepSeek V4.1 Flash as reader and judge. Mem0 used GPT-5. We sampled eight questions per conversation and used this panel for tuning. **These results do not establish an overall lead.** With a local result file, run `node research/scorecard.ts /path/to/locomo-80.json` to [check the numbers offline](README.md).

### Full benchmark coverage

| Full benchmark | MindMem score | Mem0 score | Mem0 tokens | Mem0 p50 |
|---|---:|---:|---:|---:|
| LoCoMo | Unmeasured | 92.5% | 7.0K | 0.88 s |
| LongMemEval | Unmeasured | 94.4% | 6.8K | 1.09 s |
| BEAM (1M) | Unmeasured | 64.1 / 100 | 6.7K | 1.00 s |
| BEAM (10M) | Unmeasured | 48.6 / 100 | 6.9K | 1.05 s |

[Mem0’s April 2026 table](https://github.com/mem0ai/mem0#new-memory-algorithm-april-2026) reports retrieval context tokens and its own latency figures. BEAM shows [mean scores](https://github.com/mem0ai/memory-benchmarks/tree/4b61c5d31b9c668a12b4f5e78064248a02c82d2b#beam) multiplied by 100. We have no comparable full-suite MindMem scores, token counts or p50 measurements yet. Neither subset model times nor local rank times support a speed comparison with Mem0.
