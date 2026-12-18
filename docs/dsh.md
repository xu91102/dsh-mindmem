# MindMem for DeepSeek Harness

**English** · [简体中文](dsh.zh-CN.md) · [Back to MindMem](../README.md)

<a id="quick-start"></a>
## Quick start

The plugin uses TypeScript and converges security policy, verbatim quotation alignment, and retention invariants in shared zero-dependency primitives under `plugins/mindmem/core/`. Node.js runs builds, tests and offline score checks. Python is only needed for upstream evaluation and optional repair verification.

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

Pass the installed DSH JavaScript entry point. Eight isolated processes check recall, writes, isolation and linked evidence with scripted replies. On macOS set `MINDMEM_TEST_PYTHON` to an absolute CPython 3.12 path to add four [repair checks](repair.md) covering a missing receipt, rejection, correction, reuse and changed settings.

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
| `/memory set global:language Prefer English` | Share a preference across local projects. Only manual global writes cross directories by default. |
| `/memory pin package` and `/memory unpin package` | Protect or unprotect a key from 90-day expiry and capacity eviction (`pinned` > `manual` > auto-extracted). |
| `/memory forget lesson:build` | Remove the key immediately. |

Interactive commands run locally without a model call. Command logs include inputs and outputs. All three layers share the DSH home and retention period. In headless mode, omit the slash and send each command as a separate message. The main model sees the operation status. A successful turn commits a replacement. Lists return verified quotes within the context budget. Forgetting leaves previous injections, session logs and backups intact. Disabling the plugin retains the database.

### Configuration

See the [example patch](../src/mindmem.patch.yml). Add `mindmem: sqlite` to your existing `storage-domain.config.routes`, keeping the current backend and other routes. If you already have a SQLite provider, add only the `mindmem` plugin and reuse that provider.

**Upgrade and rollback**  Stop writers and take a SQLite backup of the actual store before upgrading. The example uses `$DSH_HOME/storages/mindmem.sqlite`. The plugin reads v1, v2, v3 and v4. The first successful write upgrades to v5 (with separate `vectors` and `archive` tables) even with post-turn learning disabled. Older versions reject v5. To roll back, stop writers and restore the pre-upgrade backup. The restored database excludes later changes.

| Setting | Effect |
|---|---|
| `modelDirectory` | Optional local BGE directory from `DSH_MINDMEM_MODEL`. With no models or services configured, the plugin uses lexical linking. |
| `semanticPort` / `rerankPort` | Omitted by default. Enable [local Qwen3 services](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v3/README.md) explicitly. Reranking requires embeddings. Only configure trusted loopback listeners. They receive tasks, recent context and verified candidate quotes. |
| `semanticModel` | Optional embedding model ID sent to `semanticPort`. Defaults to `Qwen3-Embedding-0.6B`. |
| `archiveEvicted` | Off by default. When enabled, non-expired evicted entries spill into the cold `archive` table (up to 512 per bucket) for `memory search` and up to eight automatic recall candidates. Archived patches follow the same `reviewPatchRecall` policy. Replay outcomes apply only to the exact revision shown, including after eviction. |
| `compactSemantic` | Off by default. Set to `true` with `semanticPort`. Embed each distinct quote once and use neighboring scores within a session. Protect the strongest quarter of the shortlist, then apply a bounded length penalty. Returned quotes stay intact. Long evidence can fall outside the shortlist. See [holdout results and trade-offs](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v5/README.md). |
| `localEvidence` | With `semanticPort` alone, use compact ranking for verified project and decision records. The model still selects the evidence. |
| `adaptiveEvidence` | Requires `localEvidence`. Ask the model to select intermediate states in linked questions. |
| `structuredEvidence` | Requires `adaptiveEvidence`. Use local candidates and let the model request calendar computations on cited dates. |
| `postTurnLessons` | Off by default. Set to `true` in the MindMem plugin configuration to enable task lessons and reuse feedback independently. |
| `lessonLinks` | Empty by default. With post-turn learning, authorize up to 32 one-way links from an exact `from` directory to a `to` directory. |
| `verifiedPatchTools` | Empty by default. Trusted single-edit regression tool names. Requires `postTurnLessons` and `directLessonLimit`. |
| `learnPatchFailures` | Off by default. Requires `verifiedPatchTools`. Learn a local counterexample only after a trusted rejection. |
| `calibratePatches` | Report verification counts, file and request matches. The [bundled checker](repair.md) also binds each receipt to a private profile. |
| `reviewPatchRetention` | Enabled by the repair profile. Custom hosts opt in with `verifiedPatchTools`. The model selects receipts before the turn ends. |
| `synthesizeRepairs` | Requires failure learning. Cite a checked success and failure to propose a condition, counterexample and test. The bundled checker also requires a current event and allows one case to support a question. |
| `preflightLessons` | Off by default. With `postTurnLessons`, ask the current model to check conditions before including execution lessons. |
| `directLessonLimit` | Optional positive integer up to `maxEvidence`. Requires post-turn learning. Let the main model assess small sets of execution lessons directly. |
| `autoExtract` | Defaults to true. Every eligible user message can reach the model for assessment. Set false to disable inferred writes of user facts. Manual writes, execution learning and retention are independent. |
| `projectStatements` / `teamStatements` / `workflowStatements` | Deprecated. Accepted in old combinations only. The model decides whether a statement is durable. |
| `evidenceCandidates` | Optional. Add one logged call to the same model for read-only turns within the existing timeout. Requires `compactSemantic`, a value above `maxCandidates` and no `rerankPort`. V6 tested 112 to select 20. Visible rows and byte limits apply. More verified quotes can reach the provider and session log. |
| `directReadLimit` | Deprecated. A small candidate count no longer bypasses model selection. |
| `simpleCandidates` / `simpleMaxTokens` | Deprecated. The same configured limits apply across question types. |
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
| `timeoutMs` | Deadline for selection and source lookup. Automatic repair synthesis uses at most one third of this limit (10 seconds by default). After an explicit `mindmem_inspect`, synthesis and source revalidation share a separate deadline of `timeoutMs` (30 seconds by default), subject to tool cancellation. |

<a id="understand-the-implementation"></a>
## How it works

To enable vector ranking, download `tokenizer.json`, `tokenizer_config.json` and `onnx/model_quantized.onnx` from the [pinned BGE-small-zh revision](https://huggingface.co/Xenova/bge-small-zh-v1.5/tree/75c43b069aac4d136ba6bc1122f995fedcfd2781). Place the three files directly in the model directory. The plugin checks their digests and runs ONNX locally. Explicitly configured assets that cannot be read or fail verification stop startup. The diagnostic omits the file path. To use lexical search alone, unset the local model directory and leave semantic services disabled. Older records without vectors remain eligible for lexical matches.

After a successful turn, a serial queue generates embeddings (stored in the separate `vectors` table by entry revision, while reading legacy v1–v4 inline vectors transparently), skips exact duplicates on automatic insertion and removes expired unpinned records from the affected layer. Capacity trimming keeps `pinned` entries ahead of `manual` entries and auto-extracted entries (and spills eligible evicted entries into `archive` when `archiveEvicted` is enabled). When a move changes both tables, the plugin records both previous buckets in `undo`. On restart it restores unfinished moves and removes orphaned vectors before serving reads. Explicit replacement and deletion still retire archived copies when archive recall is off. Reads and shutdown wait for queued writes. Stale edits cannot overwrite newer records. When `semanticPort` is enabled, an instance-scoped LRU vector cache avoids re-embedding unchanged quotes on every turn.

Manual search combines optional cosine similarity with query coverage weighted by word rarity in visible records. Recency breaks ties. Automatic recall also indexes verified quotes and verifies source events concurrently in bounded batches. It makes one pass from direct matches to adjacent visible records in each session and records linked by uncommon terms. Only the strongest link contributes to each candidate. Promoted records cannot expand again. The plugin checks current revisions again before injecting any selected evidence.

When several regular notes come from one live session, DSH checks them against a single session observation across the full batch (even when execution lessons share that session). Each note still needs its own matching event. The plugin keeps bounded LRU in-memory search and linked indexes. It checks the ordered input digest before reusing either index and ranks the current records with their current vectors. It never caches the selected answer.

Lexical and vector search rank candidates under the configured limits. The model decides relevance, duration, updates and historical interpretation, including for questions and acknowledgements. A write refusal (`declinesMemory`) blocks automatic extraction and post-turn learning while preserving read-only recall of existing project rules; an explicit recall opt-out (`optedOut`) skips recall as well. A supported withdrawal proposes a manual `memory forget KEY` command. The proposal cannot delete a record. Explicit commands, permission, privacy, refusal, citation matching, dates and budgets still use deterministic checks. The earlier experimental rankers live in the [benchmark directory](../benchmarks/legacy-evidence).

The model selector reads populated engineering state dimensions (`project.architecture`, `project.build_test`, `project.release`, `project.conventions`, `project.dependencies`, `project.pitfalls`, `project.decisions`, `project.goals`, `user.preferences`, `team.workflows`) and ranked episodes, transparently normalizing legacy [Appendix A](https://arxiv.org/pdf/2611.16223v4#page=12) slots on read. The standard write selector includes all 10 dimensions. Selector responses accept fenced JSON blocks as well as raw JSON. Manual entries double as cues. Each source is verified before ranking or selection. The selector suggests a reply and independently selects states and episodes. States may link to sources outside the initial pool.

The plugin validates all references before keeping the first eight distinct selections per dimension. Excess selections discard the suggestion and proposed write. An unknown reference invalidates the selection. Before injection, the plugin checks session, event position, time, quote span, digest and current revision. Shared records must match an explicit global write. The main model receives chronological evidence. Suggestions and states appear only when all selected sources fit. Suggestions never become historical facts.

Only a successful turn can commit a logged user quote. For both new facts and corrections the model must supply one continuous verbatim span in `remember.quote` (or two non-overlapping verbatim spans in `remember.quotes` when a rule is split across clauses), keeping the rule and its conditions separate from one-time reply instructions. A skip, selector failure, missing quote or mismatched quote cancels the write. The plugin never substitutes the whole request for a missing quote. Corrections require an explicit `update` for a verified automatic entry. Use `memory set` to edit manual, pinned or legacy entries of unknown origin. The selector omits recognized private details from its inputs. When the model requests an acknowledgement only, it can still propose a correction to an existing key. The main request omits recalled quotes and suggestions. Ordinary user memories require direct user text.

With the example settings, ten new records in a layer allow an automatic write to trigger background consolidation over the latest 20 verified records. Summaries can link several quotes. Stale consolidation results are discarded. Deleting or replacing a source invalidates dependent summaries on the next read. Global preferences skip consolidation.

## Learning from completed tasks

Enable `postTurnLessons` only in trusted projects. The selected model may receive the task, assistant response, up to 500 characters per tool call or result and up to 12 existing lesson cues. Sensitive-data filters can miss private details. Recognized withdrawals and explicitly time-limited memory requests also suppress post-turn learning. The model judges reuse value. The plugin asynchronously checks an exact assistant quote and paired tool events with at least one successful result. A successful tool cannot prove every claim. With this feature enabled, a selector that abstains while citing evidence with execution candidates present gets one read-only retry within the original timeout. Immediate shutdown may interrupt publication.

Inspect lessons with `memory list` or interactive `/memory show lesson:topic`. The plugin observes paths in tool arguments and, for shell calls, common root manifests such as `package.json` and `pyproject.toml`. It hashes up to six stable files per call, each at most 256 KiB. The model selects relevant manifests from `observedFiles` using `filePaths`. An empty list excludes manifests. Omitting the list keeps the observed manifests. Reflection can cite only the assistant text, steps and prior lessons supplied within the input budget. The plugin reopens the referenced path, including any internal symlink. Changed contents, missing paths and links that now leave the workspace produce `staleFiles`. Proposed paths without snapshots produce `filesUnverified`. Tracking can miss dependencies. Verify historical commands before use.

Changed files mark a command for revalidation. Only lessons with a single distinct successful call qualify. For each injected lesson, the last subsequent terminal result matching a previously successful tool name and exact argument bytes counts once per completed turn. A failure sets `needsReview` until a later success. Replacing or deleting a lesson discards feedback for the old revision. Counts inform selection and cannot establish causality.

Files created or rewritten during a tool call are excluded from stable inputs. This avoids invalidating a method when a generated report changes, but also excludes files edited in place. Reflection can see prior commands, reuse feedback and changed filenames. An automatic execution correction requires a model proposal and an observed failed replay followed by a successful result. Both outcomes stay attached. Without a failed replay a distinct method may be stored separately. Ordinary automatic notes cannot replace execution lessons. A later successful replay takes precedence over a pending correction. If an input changes during hashing after the tool returns, the plugin discards that proposed lesson.

### Checking conditions before acting

Set `postTurnLessons: true` and `preflightLessons: true` in trusted host configuration. When an execution lesson is selected, an extra tool-free model request compares the task with the verified quote, command, feedback and file-change flags. This also applies to `directLessonLimit`. The request uses the remaining selection timeout, the same token limits and the session log. No file contents are added by this check.

The model cites a condition from the old quote and a constraint from the current task. Missing, unsupported or malformed matches withhold execution advice. A stale file, missing proposed snapshot, outstanding failure or borrowed example forces `adapt` even if the model says `reuse`. The main agent must check current inputs and derive the edit or command again. An unchanged tracked file cannot prove the entire environment is unchanged. Neither mode authorizes execution. Disable the option to restore the previous selection path.

### Letting the main model assess historical patches

Use the [bundled Python checker](repair.md) or register a separate trusted regression checker supplied by the host. The following example covers a custom checker. Editors, shells and tools that merely confirm a write are unsuitable.

```yaml
postTurnLessons: true
directLessonLimit: 4
verifiedPatchTools: [test_edit]
```

The checker must accept exactly `{"file":"src/parser.py","patch":{"first":4,"last":4,"replacement":"    return value.strip()"}}`. Use a relative project path, one-based inclusive lines and up to 4096 replacement characters. Apply the edit to a copy and run the regression. Return a single text block `{"verified":true}` only after a pass. Report failure via a DSH tool error or nonzero exit status. Never echo a model-supplied success flag. The original file must stay unchanged during the call and fit within 256 KiB.

For eligible completed turns involving registered tools, the final check replaces ordinary reflection. With only the custom settings above, passing patches receive local evidence records. Enable `reviewPatchRetention: true` to ask the model which records to keep. The bundled repair profile enables this review and failure learning. Identical replies can describe distinct edits. The index keeps task and call fingerprints, a file path and digest, and event coordinates. Patch text comes from reverified session events. The assistant excerpt covers up to the first 500 characters. Normal age, capacity and pin rules apply. Removing the configuration stops automatic use. To delete a record, find its key with `memory list` before disabling the checker and run `memory forget KEY`. Session logs remain.

Historical edits stay within their project. The bundled repair profile sends eligible edits directly to the actor within the prompt budget when the menu fits `directLessonLimit` (12). Larger menus require model selection first. Set `reviewPatchRecall: true` to request that selection even for a single edit. The selector may decline the entire menu. Invalid picks supply no edits. Enable this only where the current provider may receive source. The actor chooses whether to reuse, adapt or discard each edit. The plugin does not apply patches. Changed files carry `staleFiles`. A failed recheck attributable to one record suspends suggestions until a successful recheck.

### Structural checks and retry feedback

The host supplies the actual source, tools, model and retry budget. The exported helpers do not call a model or execute code. Use them from a DSH host with access to the session store. Before generation, call `preparePatch(numberedLines, { maxRemoved: 4, maxInserted: 6, maxChars: 800 })` with consecutive one-based pairs such as `[[8, "    return x"]]`. Exclude line terminators and do not create an extra line for the final newline. Pass the returned `window` and `instruction` to the model with the current source. Limits are illustrative. Character counts use UTF-16 code units, up to 4096.

Run `plan.inspect(draft)` inside the registered checker before applying anything. A reason of `format`, `range`, `window`, `size` or `unchanged` rejects the draft. If it returns `undefined`, check syntax, enforce local permissions and run the regression in isolation. For a confirmed failure, return `patchRejection(reason)` as a single text result, including its nonzero exit marker. Use `syntax`, `policy` or `regression` only when the corresponding check fails. Do not classify a timeout or infrastructure error as a rejected patch. For a retry, send the original source, rejected draft and `plan.retry(draft, reason)` to the same model. Check its new output afresh. The [repair runner](../benchmarks/fidelity/repair/run.ts) demonstrates one retry.

With `learnPatchFailures: true`, keep the first eligible rejected edit even when a retry succeeds on the same input. A malformed retry with a typed rejection can preserve an earlier valid counterexample. A missing or sensitive final receipt cannot. Direct recall of rejected edits requires unchanged source within the project. A verified match of the current check profile allows the model to compare successes and failures even if the user rephrases the task. A profile mismatch excludes the rejection. Legacy receipts without a profile require an exact request match and no matching current success for the file. A separate [local inspection](repair.md#checking-an-earlier-local-failure-after-a-version-change) can ask about earlier assumptions under the same profile without sending the old edit. See [checker setup and evidence](repair.md).

### Model-directed inspection and diagnosis

Before drafting a patch, the model can ask to read callers and definitions. Supply only current excerpts authorized for this model, for example `{ file: 'lib/tree.py', symbol: 'Node', first: 8, lines: ['class Node:'] }`. Use relative paths and one-based line numbers. `preparePatchInquiry` checks the first 24 candidates and drops invalid entries. Each excerpt is limited to 32 lines and 2200 UTF-16 code units. The model can choose up to two distinct IDs with `{"read":[1,2]}`. Unknown or duplicate IDs and malformed requests produce an empty list. The helper has no filesystem access and never extends the editable window.

In this integration sketch the host provides `ask` for validated model calls, the numbered original source and bounds in `window`, and an `editPrompt` describing the edit format. The host checker `checkInIsolation` must perform the structural, permission and regression checks above and throw on infrastructure failure. Pass only the edit as tool arguments. Keep its explanation with the specific attempt in host state.

```ts
const inquiry = preparePatchInquiry(allowedExcerpts)
const selection = await ask(inquiry.instruction, { task, window, basis, menu: inquiry.menu })
const expanded = inquiry.expand(selection)
const { hypothesis, ...draft } = await ask(editPrompt + ' ' + inquiry.analysisInstruction,
  { task, window, basis, expanded })
const review = patchReview(basis, hypothesis)
const result = await checkInIsolation(draft)
return result.passed ? patchVerified(review) : patchRejection(result.reason, review)
```

The trusted host supplies `basis`, for example `{"stage":"rejected","exception":"AttributeError","line":30,"member":"loose"}`. Use `original` for the unmodified source and `rejected` for an observation from the immediately preceding failed edit. Without a fresh observation keep the original measurement and stage. Equality errors can include types, lengths, booleans and small integers. Omit exception text, logs, test code and private values. For a string equality check, `comparison` may include `firstDifference`, for example `{"offset":0,"actual":"whitespace","expected":"text"}`. Report only the first difference in the first 256 Unicode code points. Use zero-based offsets, both string lengths in code points and the categories `text`, `newline`, `whitespace` or `end`. Omit the characters themselves. The model proposes `wrongAssumption` and `appliesWhen`, up to 800 UTF-16 code units each. Invalid input to `patchReview` yields `undefined`. The checker can still verify the edit. A regression pass leaves the model explanation tentative.

Only supply diagnostics where the model and session logs may receive them. Filters can miss sensitive details. With `learnPatchFailures` enabled, recall verifies `patchReview` from the original checker receipt. If the next check on the same file version, tool and profile includes a diagnosis of the first rejection and also fails, the two drafts can be retained together. The diagnosis refers to the first rejection. Each entry in `rejectedEdits` carries its own result. Both calls and both receipts must remain readable. An identical task, file digest and edit can gain a missing diagnosis while preserving reuse counts. A change to the target file hides the old diagnosis from direct recall. Recheck callers and dependencies separately. Disabling failure learning hides hypotheses and rejected edits while keeping verified patches available.

### Comparing a failed edit with the original execution

For an optional path-aware draft, supply trusted observations without `stage`. The host measures `originalFault` on clean source and `rejectedFault` on the most recent rejected edit of that source. Leave the latter undefined on a first attempt or if no new observation exists. Each observation can include `execution`. An original run might report `{"lines":[27,28,30],"truncated":false}`. A rejected run can report `{"lines":[27,28,32],"truncated":false,"edit":{"first":28,"last":28,"inserted":3,"reached":true}}`. Provide the inclusive original edit range, inserted line count and whether the checker saw any event in those inserted lines over the full run. A deletion has zero inserted lines and `reached: false`. Keep the last 24 events at most and flag any dropped prefix. Report positions in the file as executed. Supply neither locals nor exception messages. Tracing belongs to the host. The [Python example](../plugins/mindmem/runner/observe.py) observes function lines in the target file on the regression thread.

The following alternative uses one response format for the diagnosis and edit. Supply authorized history, the original numbered lines, the host's edit constraints and any prior draft. Use the mapped evidence for both calls. Pass only the decoded patch through the structural, permission and isolated checks described above. Treat an absent patch as a format error.

```ts
const diagnosis = preparePatchDiagnosis(originalFault, rejectedFault)
const inquiry = preparePatchInquiry(allowedExcerpts)
const refs = inquiry.references(history, numberedLines)
const input = { task, numberedLines, constraints, failure: diagnosis.evidence, priorDraft }
const selection = await ask(refs.instruction + ' ' + diagnosis.coordinates,
  { ...input, menu: inquiry.menu, memory: refs.memory })
const prompt = [inquiry.analysisInstruction, diagnosis.coordinates, diagnosis.analysis, diagnosis.format]
const answer = diagnosis.read(await ask(prompt.join(' '), {
  ...input, history, expanded: inquiry.expand(selection), assessment: refs.assess(selection),
}))
const result = await checkInIsolation(answer?.patch)
return result.passed ? patchVerified(answer?.review) : patchRejection(result.reason, answer?.review)
```

`diagnosis.read` accepts a decoded object, a JSON object as text, or one final Markdown block labeled `json` after an optional introduction. It declines competing blocks, broken JSON and extra top-level fields. Keep `cause` inside `hypothesis`. Parsing supplies a proposal only. The checker must still validate and test it.

`diagnosis.evidence` maps the example's edited line 32 back to original line 30. `+1` marks the first inserted line. Each event has a one-based ID. A tentative `hypothesis.cause` can cite an ID from the most recent observation with a short explanation. When `failure.firstEvent` is present it sets the earliest citable ID. With `assertion` alone, omit the cause. An invalid citation drops the explanation. Reading an older receipt with a citation from before the failed assertion preserves the measured check result and drops that explanation. A valid ID establishes only that the event occurred. Truncation, untraced code and multiple calls limit what can be inferred from missing steps. Malformed checker diagnostics throw before inference. Only supply trusted checker data for the same task and source.

### Checking past patches against current code

Enable `calibratePatches: true` to add `patchSupport` to automatic recall. It reports whether the request fingerprint matches (`sameRequest`) and whether the tracked file digest matches (`sameVersion`). Dependencies, configuration and tests can still differ. Ties among current patches favor more verified replay successes minus failures, then recency. Only displayed edits qualify for feedback. A unique match to the same request takes precedence. For a rephrased request, the built-in `mindmem_check` requires a unique match on project, original file, check profile and tested candidate digest. This measures only that regression. Other tools still require the same request and tool arguments. Ambiguous matches or an unavailable or changing input file prevent attribution.

`passes` includes the original verification and recorded trusted rechecks. `failures` counts both verified checks for a pair of failed drafts. For a passing edit it is a lower bound. If the same edit has both a retained rejection and failed replay feedback, use the larger count. Legacy feedback without known provenance does not contribute to either total. Previously suspended patches still require a passing recheck. With calibration enabled, timeouts and errors without a rejection receipt do not count as failures. With it disabled, tool errors can still suspend the recommendation. The separate `learnPatchFailures` setting controls retention of rejected drafts.

With diagnostic history enabled, the checker `observation` requires the same source version and a matching check profile. Receipts without a profile require the same request instead. For a verified edit, `patchSupport.matchingRange` can identify the original lines in the current window even after other code moved. It says nothing about applicability. Known failures suppress `tentativeCondition` and `tentativeCause`. A passing regression cannot establish a cause. Wrong assumptions remain available during a retry and in `memory list` when diagnostic history is enabled. Calibrated recall can show `tentativeMistake` for two consecutive rejections on the same source and check profile. The second diagnosis must match the first rejection’s measured evidence exactly. Verify the hypothesis against both failures.

When memory is available, hosts can use `inquiry.assessmentInstruction` at the selection step. Supply the memory text, current numbered lines and menu together. Call `inquiry.assess(selection, memory, numberedLines)` to check an optional recommendation. The model chooses `reuse`, `adapt` or `discard` with two literal excerpts of 3–160 UTF-16 units each, one from memory and one from the specified current line. Missing or incorrect quotes drop the recommendation. Valid reads remain available. Matching quotes establish text presence only. Have the drafter reconsider the recommendation against the excerpts and actual failure. No recommendation authorizes execution or replaces a regression check.

For models that paraphrase quotes, call `const refs = inquiry.references(memory, numberedLines)`. At selection time use `refs.instruction` and replace the memory string with `refs.memory`. Supply the same current source and inspection menu. In addition to `read`, the model may return `{"assessment":{"decision":"adapt","evidence":2,"line":123}}`. The evidence number identifies a memory excerpt. The line number identifies current code. Pass the original response to both `refs.assess(response)` and `inquiry.expand(response)`. The former resolves the optional recommendation, the latter reads source. The host can send the original memory, advice and expanded context to the drafter. Only use approved text. Selection uses up to 96 excerpts from the first 8000 UTF-16 units. An accepted recommendation cites the selected excerpt and up to the first 160 units of the trimmed current line. Review the surrounding code before acting.

A change of request mid-turn disables patch publication and feedback for that turn. Calibrated recall checks that retained rejections contributing to the result are still available before injection.

### Reusing methods across trusted projects

Set these fields in trusted host configuration. Both directories must share DSH storage and readable session history. Use the normalized absolute paths recorded by the host.

```yaml
postTurnLessons: true
directLessonLimit: 6
lessonLinks:
  - from: /work/service-a
    to: /work/service-b
```

For comparisons between built-in regression checks across projects, use [`learnFrom`](repair.md) in the private target profile. This authorizes checked repair cases separately from `lessonLinks`.

Only the target can borrow from the named source. Links do not propagate. They exclude manual notes, ordinary user statements, known stale files and lessons pending review. Each borrowed lesson requires a unique successful invocation. Original assistant quotes, commands and arguments can reach the target model and logs. Link only projects allowed to share those details. Removing a link or source only affects future access. Borrowed examples carry `relatedProject`, never update source feedback and cannot be managed from the target. A new success can establish a local lesson.

When the verified execution history fits `directLessonLimit`, each eligible request may include the whole set, including unrelated examples. The main model judges applicability. User facts retain their selection rules. Invalid output from the fact selector drops those facts while direct lessons still undergo verification and any configured preflight within the remaining time budget. Larger sets use the selector. Evidence checks, opt-outs and context limits still apply.

<a id="model-experience"></a>
## What reaches the model

When it calls the selector, the plugin logs the auxiliary request as `plugin:mindmem/request`. The selector matches subjects, attributes and intermediate links, even when an index cue omits the value. The main request receives a logged `mindmem` message containing source locations and quotes marked as untrusted. The reader should check names and dates and acknowledge missing evidence. A memory cannot authorize an action. Pending automatic writes include a status message. Lists request exact keys and quotes. Unverifiable sources are omitted. Selector failure leaves the main request available.

**Token use** · An eligible turn can add one selection request, bounded recall text and a later consolidation request. Evidence review can add one more call on read-only turns. Management commands bypass selection. Read-only requests omit write instructions and skip selection when there are no visible records. The example allows up to 4,096 output tokens per auxiliary call and 30 seconds for selection and verification. A reasoning model may run out of tokens before producing JSON.

**KV cache** · Evidence follows the reusable prefix. Older messages remain visible until compaction.

<a id="known-limitations-and-deferred-work"></a>
## Limits

Use a private DSH home and one writing host at a time. The plugin checks credential formats and secret assignments (such as `sk-...`, PEM blocks, URLs with passwords, and `password: ...` / `api_key=...`) without blocking prose about `JWT token` or `bearer token`, and explicitly rejects credential-bearing `memory` commands in both interactive and headless modes. Disable it for sensitive tasks. With the default `autoExtract` setting, the model decides which eligible messages contain lasting project information. Set it to false to disable inferred user facts. The plugin suppresses automatic writes on recognized refusals such as “skip storing this conversation”. Only local root sessions qualify. Remote runs, sub-sessions and sessions whose working directory changed are excluded. The selector can miss or misapply preferences. Correct them by key.

## Sources

The public QA scripts run separately from the desktop plugin. The repository includes split definitions, reproduction scripts and aggregate results. Per-question logs stay local. User sessions, weights and credentials stay outside the repository.

The test adapter in `tests/fixtures/mock-adapter.ts` comes from [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/blob/bb6cdc38265d7e445b9ae6e18ff025cc918a9b87/packages/core/agent-loop/tests/mock-adapter.ts) under the [MIT license](../LICENSES/DeepSeek-MIT.txt).
