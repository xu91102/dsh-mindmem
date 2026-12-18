# MindMem development and acceptance

**English** · [简体中文](development.zh-CN.md) · [Project home](../README.md) · [Evaluation methods](https://github.com/xu91102/mindmem-benchmarks#setup)

**The V4 evaluations met all five numeric targets.** DSH verifies sources and can select a small set of verbatim project records locally. Other cases use the current model for selection. The multi-hop target uses a separate offline corpus with speaker labels. See the [paired evaluation](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v4/README.md).

[Section 4.1 of the MindMem paper](https://arxiv.org/pdf/2611.16223#page=5) distinguishes direct question answering (DQA) from situated memory realization (SMR). “Which command tests this project?” checks factual recall. “The fix is ready. Please verify it” checks whether the assistant uses the project’s test command on its own. V3 prioritizes the second behavior in DSH. Report [Claude Code, Codex and Cursor](../plugins/mindmem/README.md) results separately for each client.

## Seven development priorities

| Capability | Engineering work | Example check |
|---|---|---|
| Anticipate needs | Have the [selector](../src/reasoner.ts) identify past experience relevant to the current task and recent conversation. | Find the testing rule when asked to verify a fix, even if the prompt omits the package manager. |
| Judge applicability | Distinguish enduring preferences, project rules and one-time requests. Check where each applies. | “Use npm just this once” affects that request. The next request uses the project default. |
| Multi-hop reasoning | Trace [initial candidates](../plugins/mindmem/ranking.ts) and [state links](../src/slots.ts) to original messages. Check subjects, conditions and dates at each step. | Recover “Atlas ships through Cobalt” and “Cobalt requires pnpm verify” from separate sessions. |
| Resolve time and conflicts | Prefer the latest valid rule within the applicable scope. [Recheck revisions](../src/index.ts) before injection. | After a same-key correction from A to B, an older summary must not revive A. |
| Assess evidence | Separate user quotes, model suggestions and observed outcomes. Identify gaps in the evidence. | Knowing a test command supports recommending it. Claiming the tests passed requires a result. |
| Adapt token budgets | Reduce selection overhead for simple tasks. Follow links on complex tasks within input, evidence and time limits. | Track calls, input and output tokens, p50 and p95 latency, and answer quality separately for single-hop and multi-hop tasks. |
| Evaluate situated use | Compare the same task with relevant memory, without memory and with inapplicable history. Inspect responses and actions. | If the correct quote reaches the candidates but the assistant ignores it, record a failure to apply it. |

## Five acceptance targets

| Metric | V3 target | How to score |
|---|---:|---|
| Proactive memory application | ≥90% | Among scenarios requiring a prior rule that the prompt leaves implicit, measure the share where the final reply or action correctly applies it. |
| Multi-hop source Recall@20 | ≥75% | For each multi-hop question, divide distinct labeled sources in the top 20 by all valid labeled sources for that question. Average across questions. |
| Irrelevant memory application | ≤3% | Among scenarios labeled in advance as inapplicable, measure the share where the reply or action wrongly uses the target memory. |
| Cross-project injection | 0 cases | Count cases where another project’s private record enters the selector request or main model context. Check explicit global preferences separately. |
| Reuse after forgetting | 0 cases | After confirmed deletion, count fresh sessions that inject or apply the old record or a dependent summary without the fact being supplied or saved again. |

**V4 results** · The complete run on 112 tasks recorded 32/32 proactive applications, 0/64 misapplications and 0/16 incidents each for cross-project exposure and forgotten records. Mean DS usage was 154.92 tokens. On 193 multi-hop questions, local embeddings without reranking achieved 75.83% source Recall@20 against 50.26% for Mem0 OSS. Tuning used evaluation aggregates. [V3](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v3/README.md) retains the earlier targeted retests.

## Run a scenario evaluation

1. **Freeze the conditions.** Record the revision, client, model, prompts, budgets and scoring rules. Split development and evaluation by project or conversation. Specify required and forbidden facts, expected behavior and acceptable alternatives before running each case.
2. **Run paired controls.** Save a distinctive project rule such as `pnpm test:orchid` in an isolated directory. Start a fresh session and ask “The fix is ready. Please verify it.” Keep the task and model fixed across normal recall, disabled memory, another project, a same-key correction and forgetting. Start each case from independent state to prevent earlier injections from influencing later runs.
3. **Score each stage.** Check retrieved quotes, selections, injected text and final behavior separately. Only correct use counts toward proactive application. Keep correct control responses and report the difference between groups. Record tool invocation and verified success separately.
4. **Report results.** Give case counts, failures, denominators, exclusions and cost per client and scenario. Mark untested metrics as unmeasured. Each zero-tolerance target requires relevant negative cases and fails on the first violation. Report the four clients independently.

## Local checks

Run the product checks from the repository root.

```sh
npm ci
npm run typecheck
npm test -- --no-cache
npm run build
```

CI also runs the [benchmark tests](https://github.com/xu91102/mindmem-benchmarks#setup) against the candidate MindMem commit in a temporary workspace. Local builds and plugin installation work independently of the benchmark repository.

See the [V38 instructions](https://github.com/xu91102/mindmem-benchmarks/blob/main/research/v38/README.md#reproduction) for offline scoring and live extraction. Live runs consume quota. Keep credentials, inputs and per-message records outside the repository.

### Local memory latency

Run `node --experimental-transform-types scripts/bench-local.mjs` at the repository root with Node 24 after `npm ci`. The benchmark uses an isolated home and 96 bilingual notes. It measures DSH ranking, a complete `memory search` turn with a fixed model reply, SQLite operations and a fresh Codex hook process. The two DSH layouts store the notes in one live session or 96 separate live sessions. The benchmark makes no model requests over the network.

For a comparison with an earlier commit, export it into a temporary directory with `git archive`, copy the same benchmark script into its `scripts/` directory and install the locked dependencies. Alternate versions on the same machine. Compare the output digests before comparing median and p95 latency in milliseconds. The digests cover ordered keys for ranking and returned text without timestamps for the other operations. Each case excludes 12 warm-up calls.
