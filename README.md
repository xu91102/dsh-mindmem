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

Recalled text never grants permission to run a command. DSH keeps projects separate by directory. Only preferences you explicitly save with `global:` follow you across directories.

<a id="clients"></a>
## Choose your client

| Client | Recall & extraction capabilities | Storage & sync | Get started |
|---|---|---|---|
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | Full pipeline: LLM-first `autoExtract` (replacing legacy regex rules), 10 engineering slots, source-event verification, `pin`/`unpin`, optional local BGE/Qwen3 embeddings. | `$DSH_HOME/storages/mindmem.sqlite` (isolated) | [Build and configure](docs/dsh.md) |
| Claude Code and Codex | Manual `mindmem set/pin/forget` notes + per-prompt lexical 1-hop recall (no LLM extraction or session history verification). | `~/.mindmem/<client>.sqlite` (isolated) | [Install from the marketplace](plugins/mindmem/README.md) |
| Cursor | Manual `mindmem set/pin/forget` notes + recent 5 notes at `sessionStart` (cannot filter by prompt). | `~/.mindmem/cursor.sqlite` (isolated) | [Install the local plugin](plugins/mindmem/README.md) |

Clients keep separate databases and do not sync. Claude Code, Codex and Cursor save only explicit notes. Credential detection checks secret formats and assignments (e.g., `sk-...`, `password: ...`, `api_key=...`) without blocking engineering prose about `JWT token` or `bearer token`. After installation, send `mindmem status` as a chat message to check the hook. Then send `mindmem set check Cobalt requires pnpm verify` to save your first note.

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

[The V38 extraction study](research/v38/README.md) used WorkBuddy DeepSeek V4.1 Flash on 600 fresh English and Chinese messages. Each system received the same synthetic messages in isolated empty stores. They included 200 ordinary statements, 200 explicit requests for future recall and 200 temporary exceptions.

MindMem retained **396 of 400 durable messages**, three more than Mem0, and used **97.1% fewer extraction tokens per message**. Mem0 retained two more explicit requests.

Both systems retained the same 196 requests. Only MindMem retained one of the remaining four, and only Mem0 retained the other three. [See the paired counts](research/v38/README.md) or [recompute them](research/v38/paired.ts).

| V38 automatic extraction | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| Ordinary statements | 99.5% (199/200) | 97% (194/200) |
| Explicit memory request hit rate | 98.5% (197/200) | 99.5% (199/200) |
| All durable messages | 99% (396/400) | 98.25% (393/400) |
| Temporary writes ↓ | 0% (0/200) | 97.5% (195/200) |
| Durable hits plus correct temporary skips | 99.33% (596/600) | 66.33% (398/600) |
| Extraction tokens per message ↓ | 228.60 | 7919.29 |
| Tokens per model call ↓ | 346.36 | 7919.29 |

A durable hit requires the tool name and workflow ID in one stored record. Any write on a temporary exception counts as an error. This study rewards temporary skips, so the combined score depends on the mix. Per-message usage counts local skips as zero. Note on methodology: archived V38 ran Mem0 OSS 3.3.1 with its default 36 KB `ADDITIVE_EXTRACTION_PROMPT` without `customInstructions` or `excludes` and without prompt-cache discounting, whereas durable hit rates on the 400 standing/directed messages were 396/400 vs 393/400. `research/v38/` now includes an opt-in `MEM0_FAIR_INSTRUCTIONS=yes` mode and split durable/temporary rate reporting. See [scoring, review fixes and reproduction](research/v38/README.md).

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
