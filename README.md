<p align="center">
  <img src="plugins/mindmem/assets/icon.png" width="160" height="160" alt="MindMem dragon linking memories">
</p>

# MindMem

**English** · [简体中文](README.zh-CN.md)

**Local-first project memory for AI coding assistants.** Save a test command, a release procedure or a lesson from an incident. When you start a new session, your assistant can find the relevant rule. You can inspect the original wording, correct it or forget it.

[Quick start](#quick-start) · [Supported clients](#clients) · [Comparison with Mem0](#comparison) · [Paper and implementation](#paper) · [Apache 2.0](LICENSE)

## Pick up a project in a fresh session

Atlas ships through Cobalt. The team keeps the verification command in the Cobalt instructions. Can your assistant find it when you ask only about Atlas?

| In DeepSeek Harness (DSH) | What you can do |
|---|---|
| First session | Enter `/memory set route Atlas ships through Cobalt` and `/memory set check Cobalt requires pnpm verify` separately. |
| Fresh session in the same directory | Ask “How do I verify Atlas before release?” The assistant can follow the Cobalt reference to the second note and suggest `pnpm verify`. |
| Check the source | Enter `/memory show check` to inspect the quote and its origin. |
| Update or protect a rule | Enter `/memory set check` followed by the new rule, `/memory pin check` to keep it across expiry and eviction, or `/memory forget check` to remove it. |

Memory grants no permission to run commands. DSH isolates projects by directory except for explicit `global:` preferences. Optional [`lessonLinks`](docs/dsh.md#reusing-methods-across-trusted-projects) allow one-way reuse of execution lessons between named projects.

<a id="clients"></a>
## Choose your client

| Client | Recall & extraction capabilities | Storage & sync | Get started |
|---|---|---|---|
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | Model selection and extraction, 10 engineering dimensions, source verification, optional embeddings and [checked Python repairs](docs/repair.md). | `$DSH_HOME/storages/mindmem.sqlite` | [Build and configure](docs/dsh.md) |
| Claude Code and Codex | Manual notes and lexical recall by default. A private [repair profile](docs/repair.md) adds model selection, checked edits and correction at Stop. | `~/.mindmem/<client>.sqlite` | [Install from the marketplace](plugins/mindmem/README.md) |
| Cursor | Manual `mindmem set/pin/forget` notes + recent 5 notes at `sessionStart` (cannot filter by prompt). | `~/.mindmem/cursor.sqlite` (isolated) | [Install the local plugin](plugins/mindmem/README.md) |

Clients keep separate databases and do not sync. Claude Code and Codex save only explicit notes by default. Cursor always requires manual writes. Credential detection checks secret formats and assignments (e.g., `sk-...`, `password: ...`, `api_key=...`) without blocking engineering prose about `JWT token` or `bearer token`. After installation, send `mindmem status` as a chat message to check the hook. Then send `mindmem set check Cobalt requires pnpm verify` to save your first note.

<a id="quick-start"></a>
## Quick start with DSH

Use Node.js 22.19 or later in the 22.x series, or Node.js 24+. Run these commands from the repository root. The first two install dependencies and build the plugin. The last two need a configured DSH CLI and consume model quota.

> If you have custom storage routes, [merge the `mindmem` route first](docs/dsh.md#configuration). The example patch replaces the `storage-domain` configuration.

```sh
npm ci
npm run build
dsh --profile headless --patch ./dist/mindmem.patch.yml "memory set build This project uses pnpm"
dsh --profile headless --patch ./dist/mindmem.patch.yml "Which package manager should I use?"
```

The second session should identify `pnpm`. Keep `dist/` intact and use the same working directory, DSH home and patch across runs. Omit the leading slash on headless memory commands. [Offline checks and command reference](docs/dsh.md#quick-start)

<a id="known-limitations-and-deferred-work"></a>
### Where your data goes

The example DSH configuration stores plaintext in `$DSH_HOME/storages/mindmem.sqlite`. Each layer holds up to 96 entries (`pinned` > `manual` > auto-extracted during eviction). Pinned entries (`/memory pin KEY` or `mindmem pin KEY`) are exempt from 90-day expiry and capacity eviction; unpinned entries drop out of recall after 90 days and are removed on the next write. Use one writer per DSH home. The other three clients each keep their own SQLite file under `~/.mindmem/`.

Your model provider can see recalled quotes. DSH also sends candidates and relevant states when it uses the model for selection. Session logs can contain this text. Forgetting a key leaves existing logs and backups intact. Keep secrets out of memory. [What reaches the model](docs/dsh.md#model-experience)

<a id="comparison"></a>
<a id="benchmarks"></a>
## MindMem and Mem0 OSS

[New repair and correction study on 16 projects](research/fidelity/repair/reconsider/README.md). MindMem passed 71/96 first attempts and 76/96 within two. Mem0 OSS default passed 68 and 75, and the coding configuration passed 67 and 74. On repeats of 36 previously solved tasks, first passes were 36, 33 and 32. On 12 unsolved tasks, each got 2 first passes. **No stable lead.** Gateway outages and length stops left few comparable runs.

[Repairs on 15 additional Python projects](research/fidelity/repair/revision/README.md) · MindMem passed 66/102 first attempts and 79/102 within two. Mem0 OSS default passed 59 and 82, and its coding configuration passed 56 and 74. MindMem passed 37/45 repeats on the first attempt versus 31 and 27. **No stable lead.** Gateway failures disproportionately affected the coding configuration. The shared parser replay is separate from these scores.

[Repair comparison on 60 Python packages](research/fidelity/repair/witness/README.md) · MindMem passed 387/471 first attempts and 417/471 within two. Mem0 OSS default passed 386 and 423, and its coding configuration passed 379 and 421. A simplified MindMem configuration passed 394 and 424. **No stable lead.** Independent transfer stopped when the model quota ran out. Of 720 planned tasks, 485 completed. In 119 complete four-way comparisons, MindMem passed 100 first attempts, Mem0 passed 92 and 85, and empty memory passed 95. The second trial can no longer meet the two-attempt criterion. See the [interruption inventory](research/fidelity/repair/witness/checkpoint.json).

[Checked repairs on 50 new Python projects](research/fidelity/repair/observed/README.md) · MindMem passed 355/408 first attempts and 375/408 within two tries. Mem0 OSS default passed 343 and 371, and its coding configuration passed 352 and 368. On repeats after two earlier failures, MindMem passed 11/20 first attempts versus 8 and 7. The project-level tests did not establish a stable lead. In separate transfer trials MindMem passed 120/150 first attempts, Mem0 passed 116 and 117, and the empty control passed 121. Memory calls were interrupted in 51 of 150 matched groups. All groups remain in the totals. See the [predefined criteria](research/fidelity/repair/observed/protocol.md) and [client checks](research/fidelity/repair/contrast/hosts.md).

[Checked repairs on 25 new projects](research/fidelity/repair/conditions/README.md) · MindMem passed 71/75 repeats on the first try, including all 67 after a verified success. Both Mem0 groups passed 68/75. First attempts on backports were 38/48 for MindMem and 41 and 42 for default and coding Mem0. Across all 198 jobs per group, first passes were 166, 166 and 167 and two-attempt passes were 180, 183 and 182 respectively. In [cross-project transfer](research/fidelity/repair/conditions/transfer-results.json) first passes were 55, 62 and 59 out of 75. **No stable lead.**

[Reuse across 20 new projects](research/fidelity/repair/contrast/README.md) · First attempts passed 142/177 for MindMem, 139/177 for default Mem0 and 143/177 for coding Mem0. After revising the examples shown to the model, a [same-task follow-up](research/fidelity/repair/contrast/followup-results.json) passed 148/177 first attempts, 61/66 first attempts on repeats and 156/177 within two tries. One project accounts for the net first-pass lead over coding Mem0. The study did not establish consistent superiority. In the [cross-project follow-up](research/fidelity/repair/contrast/transfer-followup.json), MindMem and the no-memory control each passed 55/66 within two attempts, compared with 60/66 for default Mem0 and 58/66 for coding Mem0. See the separate [client checks](research/fidelity/repair/contrast/hosts.md).

[Invocation evidence on 16 new projects](research/fidelity/repair/calls/README.md) · Out of 144 jobs MindMem and Mem0 OSS with coding instructions both passed 109 first drafts and 42 of 51 repeats on the first try. Within two attempts MindMem passed 118 and Mem0 passed 115. In a separate cross-project test they passed 36 and 40 of 51. The study did not meet the predefined stability criteria.

[Execution evidence on 15 new projects](research/fidelity/repair/path/README.md) · MindMem passed 106/132 first attempts and 113/132 within two attempts in the initial study. With a single diagnosis and patch format, a rerun on the same tasks yielded **123/132** first passes versus 120 for default Mem0 and 123 for coding Mem0. All three finished 126/132 within two attempts. No stable lead. A [trusted host supplies the execution evidence](docs/dsh.md#comparing-a-failed-edit-with-the-original-execution).

[Checking past edits on 18 new projects](research/fidelity/repair/trust/README.md) · With [calibration](docs/dsh.md#checking-past-patches-against-current-code), MindMem passed 140/168 on the first attempt and 149/168 within two. The first-attempt score counts the failed draft lost during an interrupted retry. Mem0 default passed 144 and 152, Mem0 coding 138 and 149. MindMem had the prior replacement available on all 54 repeats of successful repairs. **No stable lead.** Calibration is off by default.

[Model-directed inspection on 16 new projects](research/fidelity/repair/context/README.md) · MindMem with diagnostic history passed 126/171 jobs on the first attempt and 147/171 within two attempts. Mem0 coding passed 124 and 142, Mem0 default 122 and 141. A corrected MindMem control retaining failed edits alone passed 132 and 145. **No stable lead.** The [host decides which excerpts may be sent](docs/dsh.md#model-directed-inspection-and-diagnosis).

[Failure learning on 16 new projects](research/fidelity/repair/recovery/README.md) · MindMem passed 149/180 on the first attempt, tying Mem0 coding and finishing two ahead of Mem0 default. It passed 159/180 within two attempts, versus 158 and 154. All nine unresolved edits resurfaced on repeat, but only two repeats passed immediately. No stable lead. [Host integration](docs/dsh.md#structural-checks-and-retry-feedback) is opt-in.

[Verified patch reuse on 16 new projects](research/fidelity/repair/patches/README.md) · MindMem surfaced the prior replacement in all 51 repeats with a successful initial edit. It passed 141/180 jobs on the first attempt, tied with Mem0 coding and two ahead of Mem0 default. Two-attempt passes were 146, 149 and 148 respectively. No stable lead. This opt-in feature requires a [trusted host checker](docs/dsh.md#letting-the-main-model-assess-historical-patches).

[Python repair study on 14 new projects](research/fidelity/repair/README.md) · Across three runs, MindMem passed 122/168 jobs on the first attempt with experimental condition checks and 126/168 without them. Mem0 OSS passed 133/168 with defaults and 139/168 with coding instructions. On repeated repairs the counts were 50, 51, 55 and 58 out of 63. The check stays off by default.

[12-project pytest study](research/fidelity/oss/README.md) · MindMem completed 68/216 controlled JUnit publishing jobs in validation and 142/216 on the same jobs after a file-tracking fix. Mem0 OSS default completed 109/216 and the coding configuration completed 139/216. The recheck split project wins 6–6 against the coding configuration. Neither round established a stable lead.

[PR #10 task evaluation](research/fidelity/README.md) ran real commands on generated projects. With two attempts per task, #10 with `postTurnLessons` passed 30/36, #9 passed 17/36, and Mem0 OSS with default and coding instructions passed 34/36 and 32/36 respectively in round C before review fixes. The tasks cover constrained command selection. On a separate project with 12 tasks repeated three times, #10 passed 33/36 and each Mem0 configuration passed 32/36. The one-task difference came from the first pass.

[PR #9 evaluation](research/v38/pr9.md) used WorkBuddy DeepSeek V4.1 Flash on 600 synthetic English and Chinese messages. MindMem enabled `autoExtract`. Mem0 OSS 3.3.1 ran with defaults and with custom instructions to keep durable facts only.

| Metric | MindMem recheck | Mem0 default | Mem0 durable only |
|---|---:|---:|---:|
| Ordinary statements | 190/200 | 187/200 | 179/200 |
| Explicit requests | 186/200 | 198/200 | 196/200 |
| Durable hits | 376/400 | 385/400 | 375/400 |
| Temporary writes | 0/200 | 198/200 | 0/200 |
| Extraction tokens/message | 402.23 | 7,920.45 | 7,962.59 |

MindMem initially scored 359 durable hits. The revised prompt ran on the same inputs. Each case tested extraction and readback in a fresh store. Mem0 defaults allow temporary facts. Token counts include cached input, so savings in billed cost require separate pricing data. See [paired counts](research/v38/pr9.json) and the [historical V38 study](research/v38/README.md).

### Original V13 comparison

MindMem answered **32 more questions correctly** on the 500-question holdout and used **about 51% fewer tokens** for selection and answering. Mem0 retained two more durable facts during automatic extraction. MindMem had lower p95 answer latency but took 124 ms longer on average. On six separate repository patch choices, MindMem and Mem0 each scored 5/6, compared with 4/6 without memory. This small exercise covers patch selection only.

Both systems used WorkBuddy DeepSeek V4.1 Flash for answers, extraction and blind grading, with local Qwen3-Embedding-0.6B for indexing. The questions included 200 public HotpotQA multi-hop questions, 150 time questions and 150 revision questions. The time and revision questions used synthetic histories in English and Chinese. We tested automatic extraction separately on 300 fresh synthetic messages.

| Metric | MindMem V13 | Mem0 OSS 3.3.1 |
|---|---:|---:|
| Multi-hop evidence recall · HotpotQA | **98.58%** | 94.48% |
| Overall evidence recall | **99.43%** | 97.79% |
| Public question accuracy | **87.5% (175/200)** | 85% (170/200) |
| Overall accuracy | **94.8% (474/500)** | 88.4% (442/500) |
| Chinese time question accuracy | **100% (75/75)** | 76% (57/75) |
| Automatic extraction · durable hits | 97.5% (195/200) | **98.5% (197/200)** |
| Temporary exceptions stored in error ↓ | **0% (0/100)** | 100% (100/100) |
| Mean tokens per question · selection + answer ↓ | **259.91** | 534.51 |
| Cold indexing ↓ | **425.58 s** | 495.21 s |
| Search p95 ↓ | **8.13 ms** | 310.45 ms |
| Answer p95 ↓ | **3.276 s** | 3.557 s |
| Search + answer p95 ↓ | **3.277 s** | 3.734 s |

- **Recall and accuracy** measure different outcomes. Recall averages the fraction of labeled sources found per question. MindMem found every source for 194 public questions and Mem0 for 173. The same model graded individual answers without seeing the system name.
- **Automatic extraction** required the tool name and workflow ID in a single record for a durable hit. Any record saved for a temporary exception counted as an error. This test measures those two behaviors.
- **Indexing and search.** Cold indexing covered 250 histories and 10,401 turns, with batched embeddings for MindMem and individual explicit SDK writes for Mem0. MindMem used local links for all 500 questions. Search timing excludes query embeddings computed solely for the fixed-width control.
- **Tokens and latency.** The mean includes selection and answer inputs and outputs across 500 questions. It excludes test data generation, extraction, grading and embeddings. At p95, 95% of requests finished within the time shown. Answer timing includes the complete gateway response. We summed search and answer times per question before taking p95.

V13 enabled optional `structuredEvidence` and `workflowStatements` and used a shared evaluation prompt for answers. These results cover this configuration only. We did not measure hosted Mem0, default client performance or end-to-end DSH latency. **MindMem runs without the Mem0 SDK, a Mem0 account or a separate memory service.** Only the [separate benchmark package](research/v38/mem0/package.json) declares the comparison SDK.

[Archived V13 protocol and reproduction](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v13/README.md) · [Final results](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v13/summary.json) · [Current study](research/README.md)

<a id="paper"></a>
<a id="understand-the-implementation"></a>
## From character dialogue to coding tasks

In the 2026 preprint [*We Are What We Remember: Mental-State-Driven Memory for Long-Term Character Dialogue*](https://arxiv.org/abs/2611.16223), Zhicheng Jia and colleagues studied how characters can draw on past experience during dialogue. [DOI](https://doi.org/10.48550/arXiv.2611.16223)

“What command verifies Cobalt?” asks for a fact directly. “I changed Atlas. How do I verify it?” requires the assistant to recognize which past decision applies. MindMem adapts the retrieval approach in [Section 3.2](https://arxiv.org/pdf/2611.16223v4#page=4) to DSH.

1. **Keep the source.** The [state index](src/slots.ts) uses 10 engineering-native dimensions (`project.architecture`, `project.build_test`, `project.release`, `project.conventions`, `project.dependencies`, `project.pitfalls`, `project.decisions`, `project.goals`, `user.preferences`, `team.workflows`) to link preferences, project rules and lessons to the user's own words, transparently normalizing legacy [Appendix A](https://arxiv.org/pdf/2611.16223v4#page=12) records on read.
2. **Decide what applies.** [Retrieval](src/retrieval.ts) finds candidate quotes. When model selection is needed, the [selector](src/reasoner.ts) considers the current task and relevant states.
3. **Check the original.** A selected state can lead back to a message outside the initial candidates. The [plugin](src/index.ts) rechecks the source and revision before passing evidence to the assistant.

This independent implementation uses your configured DSH model. It includes no trained weights from the authors. V13 is our own evaluation and does not reproduce the paper's MemReal-Bench results.

[DSH internals](docs/dsh.md#understand-the-implementation) · [Development and testing](docs/development.md)

## License

MindMem is available under the [Apache License 2.0](LICENSE). Third-party components retain their original licenses. The DeepSeek Harness test adapter retains its [MIT license](LICENSES/DeepSeek-MIT.txt). Earlier copies released under MIT remain available under those terms.
