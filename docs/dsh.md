# MindMem for DeepSeek Harness

**English** · [简体中文](dsh.zh-CN.md) · [Back to MindMem](../README.md)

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

See the [example patch](../src/mindmem.patch.yml). Add `mindmem: sqlite` to your existing `storage-domain.config.routes`, keeping the current backend and other routes. If you already have a SQLite provider, add only the `mindmem` plugin and reuse that provider.

| Setting | Effect |
|---|---|
| `modelDirectory` | Optional local BGE directory from `DSH_MINDMEM_MODEL`. With no models or services configured, the plugin uses lexical linking. |
| `semanticPort` / `rerankPort` | Omitted by default. Enable [local Qwen3 services](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v3/README.md) explicitly. Reranking requires embeddings. Only configure trusted loopback listeners. They receive tasks, recent context and verified candidate quotes. |
| `compactSemantic` | Off by default. Set to `true` with `semanticPort`. Embed each distinct quote once and use neighboring scores within a session. Protect the strongest quarter of the shortlist, then apply a bounded length penalty. Returned quotes stay intact. Long evidence can fall outside the shortlist. See [holdout results and trade-offs](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v5/README.md). |
| `localEvidence` | Optional. Requires `semanticPort` with `compactSemantic`, `evidenceCandidates` and `rerankPort` off. Locally select verbatim project quotes for standalone read-only questions ending in a question mark. Rare alphanumeric references can connect up to three levels of records in at most half the shortlist. Extra unrelated quotes may reach the answer model. Embedding errors and oversized input fall back to the usual selection path. |
| `adaptiveEvidence` | Optional, off by default. Requires `localEvidence`. Follow named references in `Subject: text` notes. Keep up to 6 ordinary, 10 temporal or 18 named or revision-related records, within the existing candidate and context caps. Names may be inferred from the leading notes. Shared names can produce unrelated matches and shorter lists can omit evidence. |
| `structuredEvidence` | Optional, off by default. Requires `adaptiveEvidence`. For up to 256 verified originals, use title references in either direction or repeated capitalized names before vector retrieval. Prefer concise, complementary titled records and keep at most 19. With room for day offsets, temporal questions can show quotes in event order when each has one explicit date. Candidate and context caps still apply. Ambiguous names and terms can cause false matches or omissions. |
| `teamStatements` | Optional. Requires `projectStatements`. Consider English and Chinese team practices, occupational roles, coordinated workflows and recurring requirements and filter additional short-term exceptions. More messages may reach the model and log. False writes remain possible. Without a durability marker, this path cannot overwrite a key. |
| `workflowStatements` | Optional, off by default. Requires `teamStatements`. Let the model evaluate workplace procedures and recurring triggers even without a team pronoun. This includes CI/CD and scheduled demonstrations. The filter distinguishes recurring rights reviews from grants of permission. A separate request for future recall is checked independently of the work it describes. When local checks are inconclusive, the existing selector can review the complete message once. This review requires the whole quote and cannot replace an existing memory. More originals may reach the model and log. False writes remain possible. Overwriting a key still requires a durability marker. |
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

The model selector reads populated [Appendix A](https://arxiv.org/pdf/2611.16223v4#page=12) dimensions and ranked episodes. The standard write selector includes all 40 dimensions. Manual entries double as cues. Each source is verified before ranking or selection. The selector suggests a reply and independently selects states and episodes. States may link to sources outside the initial pool.

The plugin validates all references before keeping the first eight distinct selections per dimension. Excess selections discard the suggestion and proposed write. An unknown reference invalidates the selection. Before injection, the plugin checks session, event position, time, quote span, digest and current revision. Shared records must match an explicit global write. The main model receives chronological evidence. Suggestions and states appear only when all selected sources fit. Suggestions never become historical facts.

Only a successful turn can commit a logged user quote. A direct request such as “remember” or “save this in project memory” can save the first sentence even if selection fails. Detected retractions and time limits block that write. The selector also skips declarations with recognized private details in the current turn and recent history, even when workflow extraction is off. An acknowledgement-only request still allows correction of an existing key while suppressing recalled quotes and suggestions in the main request. Assistant replies and injected text cannot become evidence.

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

The test adapter in `tests/fixtures/mock-adapter.ts` comes from [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/blob/bb6cdc38265d7e445b9ae6e18ff025cc918a9b87/packages/core/agent-loop/tests/mock-adapter.ts) under the [MIT license](../LICENSES/DeepSeek-MIT.txt).
