# MindMem V3 development and acceptance

**English** · [简体中文](development.zh-CN.md) · [Project home](../README.md) · [Evaluation methods](../research/README.md)

**Implemented. Four of five targets met after targeted retests.** DSH implements the seven behaviors below. It retrieves initial candidates, uses the current model to judge applicability and verifies the selected sources. See the [same-model evaluation](../research/v3/README.md).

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

**Results** · Post-hoc assessment found 31/32 cases of proactive use and 2/64 misapplications in the first run. After 18 retests the combined estimates were 32/32 and 0/64, with 0/16 incidents each for project leaks and forgotten records. The report also includes automatic string scores which penalize explicit warnings against a distractor. Across 193 multi-hop questions, Recall@20 rose from 47.84% with lexical linking to 66.41% with the shared embedding model and 69.98% with reranking. The remaining gap is 5.02 percentage points.

## Run a scenario evaluation

1. **Freeze the conditions.** Record the revision, client, model, prompts, budgets and scoring rules. Split development and evaluation by project or conversation. Specify required and forbidden facts, expected behavior and acceptable alternatives before running each case.
2. **Run paired controls.** Save a distinctive project rule such as `pnpm test:orchid` in an isolated directory. Start a fresh session and ask “The fix is ready. Please verify it.” Keep the task and model fixed across normal recall, disabled memory, another project, a same-key correction and forgetting. Start each case from independent state to prevent earlier injections from influencing later runs.
3. **Score each stage.** Check retrieved quotes, selections, injected text and final behavior separately. Only correct use counts toward proactive application. Keep correct control responses and report the difference between groups. Record tool invocation and verified success separately.
4. **Report results.** Give case counts, failures, denominators, exclusions and cost per client and scenario. Mark untested metrics as unmeasured. Each zero-tolerance target requires relevant negative cases and fails on the first violation. Report the four clients independently.

## Local checks

After installing dependencies, run these commands at the repository root. Download the [pinned dataset](../research/README.md#retrieval) before running offline retrieval.

```sh
npm test -- --no-cache
node research/multihop.ts /path/to/locomo10.json eval
node research/scorecard.ts
node research/v3-scorecard.ts
```

The last command recomputes saved V3 scenario scores offline. See [evaluation methods](../research/v3/README.md) for local embeddings, reranking, Mem0 OSS and paid reruns.
