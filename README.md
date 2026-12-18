<p align="center">
  <img src="plugins/mindmem/assets/icon.png" width="160" height="160" alt="MindMem dragon linking memories">
</p>

# MindMem

[![CI](https://github.com/xu91102/dsh-mindmem/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/xu91102/dsh-mindmem/actions/workflows/ci.yml) · [Releases](https://github.com/xu91102/dsh-mindmem/releases)

**English** · [简体中文](README.zh-CN.md)

**Zero-dependency, source-verified local project memory for AI coding assistants.** Save a test command, release workflow, or lesson from an incident once—across Claude Code, Codex, Cursor, Windsurf, Cline, Zed, and DeepSeek Harness. Recall exact original wordings, detect when referenced workspace files drift (`staleFiles`), audit or export rules cleanly, and run entirely on local SQLite with Node.js 22.19+ or 24+.

[Quick start](#quick-start) · [Supported clients](#clients) · [Comparison with Mem0](#comparison) · [Paper and implementation](#paper) · [Apache 2.0](LICENSE)

<a id="quick-start"></a>
## Quick start with npm

Use Node.js 22.19+ on the 22.x line or Node.js 24+. No API key, Python or DeepSeek Harness (DSH) is required for local MCP tools. Choose one setup per client.

**[Install in Cursor](https://cursor.com/install-mcp?name=mindmem&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIm1pbmRtZW0tYWdlbnQtcGx1Z2luQDAuMy4wIiwibWNwIl19)** · [Windsurf and other MCP clients](plugins/mindmem/README.md#mcp) · [Native hooks](plugins/mindmem/README.md#hooks) · [DSH](#dsh-quick-start)

The Cursor link opens a confirmation for `npx -y mindmem-agent-plugin@0.3.0 mcp`. Run one command below to register the server globally in Codex or for the current project in Claude Code. Restart the client if the tools do not appear.

```sh
# Codex
codex mcp add mindmem -- npx -y mindmem-agent-plugin@0.3.0 mcp
```

```sh
# Claude Code
claude mcp add --transport stdio mindmem -- npx -y mindmem-agent-plugin@0.3.0 mcp
```

**Try it across sessions.** In a scratch project, ask the agent to call `mindmem_remember` with the absolute project directory as `cwd`, key `mindmem-demo-030` and quote `Atlas uses pnpm verify`. In a fresh chat in that directory, ask it to call `mindmem_recall` with the same `cwd` and query `Atlas`. Look for `pnpm verify`. Use `mindmem_forget` with the same key to remove the example.

**Prefer a global CLI?** Run these commands in your first project. Use `mindmem add` instead of `init` if you already have a config.

```sh
npm install -g mindmem-agent-plugin@0.3.0
mindmem init --local
mindmem doctor --offline
```

The offline diagnostic checks the bundled hooks. Register them separately for automatic context. MCP clients share a local database by default and use the project path to separate notes. Only enable trusted clients. [Storage and configuration](plugins/mindmem/README.md#terminal)

### Historical comparison

**[V13 benchmark](#comparison)** · [Results](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v13/summary.json) · [Source labels](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v9/tasks.ts#L103-L115)

| Historical run | Evidence recall ↑ | Answer accuracy ↑ | Candidate noise ↓ | Search p95 ↓ |
|---|---:|---:|---:|---:|
| MindMem V13 | 99.43% | 94.8% | 20% | 8.13 ms |
| Mem0 OSS 3.3.1 | 97.79% | 88.4% | 90% | 310.45 ms |

Recall, accuracy and search time cover 500 questions. Noise counts results outside the two labeled sources per question on 300 synthetic time and revision questions. Both found all 600 sources. MindMem returned 150 extra results out of 750 and Mem0 returned 5,400 out of 6,000. Extra results may still help. With both lists fixed at 20, overall recall was **97.56% vs 97.79%**. These figures describe the archived V13 configuration. The [code repair study](#comparison) found no consistent winner.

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
| Claude Code & Codex (Hooks) | Native hooks with English Porter stemming + optional OpenAI-compatible chat `endpoint` (auto-learning & dual-span `quotes`) + optional `/v1/embeddings` cross-language retrieval + workspace `staleFiles` drift detection. Optional [Python repair profile](docs/repair.md) loads dynamically when configured. | `~/.mindmem/<client>.sqlite` (or opt-in `shared.sqlite`) | [Install & CLI setup](plugins/mindmem/README.md) |
| Cursor, Windsurf, Cline, Zed (`mindmem mcp`) | Zero-dependency stdio MCP server (`mindmem_recall`, `mindmem_remember`, `mindmem_list`, `mindmem_show`, `mindmem_forget`, `mindmem_status`), supporting optional `/v1/embeddings` cross-language search and `staleFiles`. Cursor also includes native `sessionStart` hooks. | `~/.mindmem/shared.sqlite` (default for MCP) | [Configure MCP](plugins/mindmem/README.md#mcp) |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | Model selection and extraction, 10 engineering dimensions, source verification, separated v5 `vectors`/`archive` tables, optional embeddings and [checked Python repairs](docs/repair.md). | `$DSH_HOME/storages/mindmem.sqlite` | [Build and configure](docs/dsh.md) |

All adapters share the canonical zero-dependency policy and quotation engine in `plugins/mindmem/core/`. By default native hooks keep separate per-client databases (`--shared` or `sharedStore: true` shares `~/.mindmem/shared.sqlite`; `mindmem mcp` defaults to `shared.sqlite` so all MCP hosts interoperate). Credential detection checks secret formats and assignments (e.g., `sk-...`, `password: ...`, `api_key=...`) without blocking engineering prose about `JWT token` or `bearer token`. Run `mindmem doctor` in a project directory or send `mindmem status` in chat to verify setup.

<a id="dsh-quick-start"></a>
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

[New repair and correction study on 16 projects](https://github.com/xu91102/mindmem-benchmarks/blob/5e139a38b76746b00e3581d99f14bba36bd54fe7/research/fidelity/repair/reconsider/README.md). MindMem passed 71/96 first attempts and 76/96 within two. Mem0 OSS default passed 68 and 75, and the coding configuration passed 67 and 74. On repeats of 36 previously solved tasks, first passes were 36, 33 and 32. On 12 unsolved tasks, each got 2 first passes. **No stable lead.** Gateway outages and length stops left few comparable runs.

[Evaluation and reproduction guide](https://github.com/xu91102/mindmem-benchmarks#setup) · [Earlier studies, including transfer failures and interrupted trials](https://github.com/xu91102/dsh-mindmem/blob/15ebb2246182777e84ae58d27fa7aeeac490410f/README.md#comparison)

[PR #9 evaluation](https://github.com/xu91102/mindmem-benchmarks/blob/5e139a38b76746b00e3581d99f14bba36bd54fe7/research/v38/pr9.md) used WorkBuddy DeepSeek V4.1 Flash on 600 synthetic English and Chinese messages. MindMem enabled `autoExtract`. Mem0 OSS 3.3.1 ran with defaults and with custom instructions to keep durable facts only.

| Metric | MindMem recheck | Mem0 default | Mem0 durable only |
|---|---:|---:|---:|
| Ordinary statements | 190/200 | 187/200 | 179/200 |
| Explicit requests | 186/200 | 198/200 | 196/200 |
| Durable hits | 376/400 | 385/400 | 375/400 |
| Temporary writes | 0/200 | 198/200 | 0/200 |
| Extraction tokens/message | 402.23 | 7,920.45 | 7,962.59 |

MindMem initially scored 359 durable hits. The revised prompt ran on the same inputs. Each case tested extraction and readback in a fresh store. Mem0 defaults allow temporary facts. Token counts include cached input, so savings in billed cost require separate pricing data. See [paired counts](https://github.com/xu91102/mindmem-benchmarks/blob/5e139a38b76746b00e3581d99f14bba36bd54fe7/research/v38/pr9.json) and the [historical V38 study](https://github.com/xu91102/mindmem-benchmarks/blob/5e139a38b76746b00e3581d99f14bba36bd54fe7/research/v38/README.md).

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

V13 enabled optional `structuredEvidence` and `workflowStatements` and used a shared evaluation prompt for answers. These results cover this configuration only. We did not measure hosted Mem0, default client performance or end-to-end DSH latency. **MindMem runs without the Mem0 SDK, a Mem0 account or a separate memory service.** Only the [benchmark repository](https://github.com/xu91102/mindmem-benchmarks/blob/5e139a38b76746b00e3581d99f14bba36bd54fe7/research/v38/mem0/package.json) declares the comparison SDK.

[Archived V13 protocol and reproduction](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v13/README.md) · [Final results](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v13/summary.json) · [Current study](https://github.com/xu91102/mindmem-benchmarks#setup)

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
