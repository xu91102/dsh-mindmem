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
| `/memory set global:language Prefer English` | Share a preference across local projects. Only manual global writes cross directories by default. |
| `/memory pin package` and `/memory unpin package` | Protect or unprotect a key from 90-day expiry and capacity eviction (`pinned` > `manual` > auto-extracted). |
| `/memory forget lesson:build` | Remove the key immediately. |

Interactive commands run locally without a model call. Command logs include inputs and outputs. All three layers share the DSH home and retention period. In headless mode, omit the slash and send each command as a separate message. The main model sees the operation status. A successful turn commits a replacement. Lists return verified quotes within the context budget. Forgetting leaves previous injections, session logs and backups intact. Disabling the plugin retains the database.

### Configuration

See the [example patch](../src/mindmem.patch.yml). Add `mindmem: sqlite` to your existing `storage-domain.config.routes`, keeping the current backend and other routes. If you already have a SQLite provider, add only the `mindmem` plugin and reuse that provider.

**Upgrade and rollback**  Stop writers and take a SQLite backup of the actual store before upgrading. The example uses `$DSH_HOME/storages/mindmem.sqlite`. The plugin reads v1, v2 and v3. The first successful write upgrades to v4 even with post-turn learning disabled. Older versions reject v4. To roll back, stop writers and restore the pre-upgrade backup. The restored database excludes later changes.

| Setting | Effect |
|---|---|
| `modelDirectory` | Optional local BGE directory from `DSH_MINDMEM_MODEL`. With no models or services configured, the plugin uses lexical linking. |
| `semanticPort` / `rerankPort` | Omitted by default. Enable [local Qwen3 services](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v3/README.md) explicitly. Reranking requires embeddings. Only configure trusted loopback listeners. They receive tasks, recent context and verified candidate quotes. |
| `compactSemantic` | Off by default. Set to `true` with `semanticPort`. Embed each distinct quote once and use neighboring scores within a session. Protect the strongest quarter of the shortlist, then apply a bounded length penalty. Returned quotes stay intact. Long evidence can fall outside the shortlist. See [holdout results and trade-offs](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v5/README.md). |
| `localEvidence` | Optional. Requires `semanticPort` with `compactSemantic`, `evidenceCandidates` and `rerankPort` off. Locally select verbatim project quotes for standalone read-only questions (including multi-turn standalone questions, questions without trailing punctuation, and auto-extracted `project`/`decision` records; `global:`, `lesson:`, and consolidated summaries still use the selector). Rare alphanumeric references can connect up to three levels of records in at most half the shortlist. Embedding errors and oversized input fall back to the usual selection path. |
| `adaptiveEvidence` | Optional, off by default. Requires `localEvidence`. Follow named references in `Subject: text` notes. Keep up to 6 ordinary, 10 temporal or 18 named or revision-related records, within the existing candidate and context caps. Names may be inferred from the leading notes. Shared names can produce unrelated matches and shorter lists can omit evidence. |
| `structuredEvidence` | Optional, off by default. Requires `adaptiveEvidence`. For up to 256 verified originals, use title references in either direction or repeated capitalized names before vector retrieval. Prefer concise, complementary titled records and keep at most 19. With room for day offsets, temporal questions can show quotes in event order when each has one explicit date. Candidate and context caps still apply. Ambiguous names and terms can cause false matches or omissions. |
| `postTurnLessons` | Off by default. Set to `true` in the MindMem plugin configuration to enable task lessons and reuse feedback independently. |
| `lessonLinks` | Empty by default. With post-turn learning, authorize up to 32 one-way links from an exact `from` directory to a `to` directory. |
| `verifiedPatchTools` | Empty by default. Trusted single-edit regression tool names. Requires `postTurnLessons` and `directLessonLimit`. |
| `learnPatchFailures` | Off by default. Requires `verifiedPatchTools`. Learn a local counterexample only after a trusted rejection. |
| `calibratePatches` | Off by default. Requires `verifiedPatchTools`. Distinguish verified outcomes from tentative conditions during recall. |
| `preflightLessons` | Off by default. With `postTurnLessons`, ask the current model to check conditions before including execution lessons. |
| `directLessonLimit` | Optional positive integer up to `maxEvidence`. Requires post-turn learning. Let the main model assess small sets of execution lessons directly. |
| `autoExtract` | Off by default. The model assesses ordinary statements with their time limits. Local checks exclude recognized private values, secrets, refusals, simple questions and greetings. In both modes, a recognized withdrawal or explicit expiry on a request to remember prevents a write even if the model quotes only the rule. |
| `projectStatements` / `teamStatements` / `workflowStatements` | Legacy compatibility aliases that enable the same LLM-first automatic extraction pipeline (`teamStatements` requires `projectStatements`; `workflowStatements` requires `teamStatements`). |
| `evidenceCandidates` | Optional. Add one logged call to the same model for read-only turns within the existing timeout. Requires `compactSemantic`, a value above `maxCandidates` and no `rerankPort`. V6 tested 112 to select 20. Visible rows and byte limits apply. More verified quotes can reach the provider and session log. |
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

After a successful turn, a serial queue generates embeddings, skips exact duplicates on automatic insertion and removes expired unpinned records from the affected layer. Capacity trimming keeps `pinned` entries ahead of `manual` entries and auto-extracted entries. Reads and shutdown wait for queued writes. Stale edits cannot overwrite newer records. When `semanticPort` is enabled, an instance-scoped LRU vector cache avoids re-embedding unchanged quotes on every turn.

Manual search combines optional cosine similarity with query coverage weighted by word rarity in visible records. Recency breaks ties. Automatic recall also indexes verified quotes and verifies source events concurrently in bounded batches. It makes one pass from direct matches to adjacent visible records in each session and records linked by uncommon terms. Only the strongest link contributes to each candidate. Promoted records cannot expand again. The plugin checks current revisions again before injecting any selected evidence.

With `localEvidence` off, for a first-turn read with only verbatim project records, local selection matches significant terms and bilingual task types. It can follow one capitalized identifier to a second source. A miss injects nothing, so a paraphrase with no matching terms or topic can be missed. Ambiguous matches, recognized recall requests, past outcomes, prior dialogue, write-enabled tasks, summaries, other memory layers and configured embeddings use the model selector. The candidate and evidence caps also bound local selection.

The model selector reads populated engineering state dimensions (`project.architecture`, `project.build_test`, `project.release`, `project.conventions`, `project.dependencies`, `project.pitfalls`, `project.decisions`, `project.goals`, `user.preferences`, `team.workflows`) and ranked episodes, transparently normalizing legacy [Appendix A](https://arxiv.org/pdf/2611.16223v4#page=12) slots on read. The standard write selector includes all 10 dimensions. Selector responses accept fenced JSON blocks as well as raw JSON. Manual entries double as cues. Each source is verified before ranking or selection. The selector suggests a reply and independently selects states and episodes. States may link to sources outside the initial pool.

The plugin validates all references before keeping the first eight distinct selections per dimension. Excess selections discard the suggestion and proposed write. An unknown reference invalidates the selection. Before injection, the plugin checks session, event position, time, quote span, digest and current revision. Shared records must match an explicit global write. The main model receives chronological evidence. Suggestions and states appear only when all selected sources fit. Suggestions never become historical facts.

Only a successful turn can commit a logged user quote. Automatic learning requires a valid model proposal. A skip, selector failure or mismatched quote cancels the write. Corrections require an explicit `update` for a verified automatic entry. Use `memory set` to edit manual, pinned or legacy entries of unknown origin. The selector also skips declarations with recognized private details in the current turn and recent history, even when workflow extraction is off. An acknowledgement-only request still allows correction of an existing key while suppressing recalled quotes and suggestions in the main request. Ordinary user memories require direct user text.

With the example settings, ten new records in a layer allow an automatic write to trigger background consolidation over the latest 20 verified records. Summaries can link several quotes. Stale consolidation results are discarded. Deleting or replacing a source invalidates dependent summaries on the next read. Global preferences skip consolidation.

## Learning from completed tasks

Enable `postTurnLessons` only in trusted projects. The selected model may receive the task, assistant response, up to 500 characters per tool call or result and up to 12 existing lesson cues. Sensitive-data filters can miss private details. Recognized withdrawals and explicitly time-limited memory requests also suppress post-turn learning. The model judges reuse value. The plugin asynchronously checks an exact assistant quote and paired tool events with at least one successful result. A successful tool cannot prove every claim. With this feature enabled, a selector that abstains while citing evidence with execution candidates present gets one read-only retry within the original timeout. Immediate shutdown may interrupt publication.

Inspect lessons with `memory list` or interactive `/memory show lesson:topic`. The plugin attempts to hash up to six project files from call arguments, each at most 256 KiB. The plugin reopens the referenced path, including any internal symlink. Changed contents, missing paths and links that now leave the workspace produce `staleFiles`. Proposed paths without snapshots produce `filesUnverified`. Tracking can miss dependencies. Verify historical commands before use.

Changed files mark a command for revalidation. Only lessons with a single distinct successful call qualify. For each injected lesson, the last subsequent terminal result matching a previously successful tool name and exact argument bytes counts once per completed turn. A failure sets `needsReview` until a later success. Replacing or deleting a lesson discards feedback for the old revision. Counts inform selection and cannot establish causality.

Files created or rewritten during a tool call are excluded from stable inputs. This avoids invalidating a method when a generated report changes, but also excludes files edited in place. Reflection can see prior commands, reuse feedback and changed filenames. An automatic execution correction requires a model proposal and an observed failed replay followed by a successful result. Both outcomes stay attached. Without a failed replay a distinct method may be stored separately. Ordinary automatic notes cannot replace execution lessons. A later successful replay takes precedence over a pending correction. If an input changes during hashing after the tool returns, the plugin discards that proposed lesson.

### Checking conditions before acting

Set `postTurnLessons: true` and `preflightLessons: true` in trusted host configuration. When an execution lesson is selected, an extra tool-free model request compares the task with the verified quote, command, feedback and file-change flags. This also applies to `directLessonLimit`. The request uses the remaining selection timeout, the same token limits and the session log. No file contents are added by this check.

The model cites a condition from the old quote and a constraint from the current task. Missing, unsupported or malformed matches withhold execution advice. A stale file, missing proposed snapshot, outstanding failure or borrowed example forces `adapt` even if the model says `reuse`. The main agent must check current inputs and derive the edit or command again. An unchanged tracked file cannot prove the entire environment is unchanged. Neither mode authorizes execution. Disable the option to restore the previous selection path.

### Letting the main model assess historical patches

Register a trusted regression checker that the host already provides. MindMem does not ship this tool. Editors, shells and tools that merely confirm a write are unsuitable.

```yaml
postTurnLessons: true
directLessonLimit: 4
verifiedPatchTools: [test_edit]
```

The checker must accept exactly `{"file":"src/parser.py","patch":{"first":4,"last":4,"replacement":"    return value.strip()"}}`. Use a relative project path, one-based inclusive lines and up to 4096 replacement characters. Apply the edit to a copy and run the regression. Return a single text block `{"verified":true}` only after a pass. Report failure via a DSH tool error or nonzero exit status. Never echo a model-supplied success flag. The original file must stay unchanged during the call and fit within 256 KiB.

For eligible completed turns involving registered tools, the final check replaces ordinary reflection. By default only passing patches receive local evidence records. Identical replies can describe distinct edits. The index keeps task and call fingerprints, a file path and digest, and event coordinates. Patch text comes from reverified session events. The assistant excerpt covers up to the first 500 characters. Normal age, capacity and pin rules apply. Removing the configuration stops automatic use. To delete a record, find its key with `memory list` before disabling the checker and run `memory forget KEY`. Session logs remain.

Patches skip auxiliary preflight and project links. Exact requests, paths named in the request, unchanged files and recency determine order within direct recall and context limits. Other tasks can receive same-project patches. Enable this only where code can be sent to the current model. The main model compares each `historicalPatch` with current requirements and source before deciding whether to reuse, adapt or discard it. MindMem never applies the edit. Changed files carry `staleFiles`. A failed replay attributable to one record suspends suggestions until a new successful check of the same task, file version and edit.

### Structural checks and retry feedback

The host supplies the actual source, tools, model and retry budget. The exported helpers do not call a model or execute code. Use them from a DSH host with access to the session store. Before generation, call `preparePatch(numberedLines, { maxRemoved: 4, maxInserted: 6, maxChars: 800 })` with consecutive one-based pairs such as `[[8, "    return x"]]`. Exclude line terminators and do not create an extra line for the final newline. Pass the returned `window` and `instruction` to the model with the current source. Limits are illustrative. Character counts use UTF-16 code units, up to 4096.

Run `plan.inspect(draft)` inside the registered checker before applying anything. A reason of `format`, `range`, `window`, `size` or `unchanged` rejects the draft. If it returns `undefined`, check syntax, enforce local permissions and run the regression in isolation. For a confirmed failure, return `patchRejection(reason)` as a single text result, including its nonzero exit marker. Use `syntax`, `policy` or `regression` only when the corresponding check fails. Do not classify a timeout or infrastructure error as a rejected patch. For a retry, send the original source, rejected draft and `plan.retry(draft, reason)` to the same model. Check its new output afresh. The [repair runner](../research/fidelity/repair/run.ts) demonstrates one retry.

Enable `learnPatchFailures: true` separately to retain the first eligible rejected edit when the final checker result is a trusted rejection. A successful retry keeps the verified edit and any eligible review. A malformed retry with a typed rejection can still preserve an earlier valid counterexample. A missing or sensitive final receipt cannot. Automatic recall of `rejectedEdits` requires the identical request and unchanged file in the same project. A current verified fix for that request and file suppresses it. An unpinned rejected record is evicted before ordinary lessons. Explicit management commands can still list the record while enabled. Removing the option stops recall and leaves the original log intact.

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

The trusted host supplies `basis`, for example `{"stage":"rejected","exception":"AttributeError","line":30,"member":"loose"}`. Use `original` for the unmodified source and `rejected` for an observation from the immediately preceding failed edit. Without a fresh observation keep the original measurement and stage. Equality errors can include types, lengths, booleans and small integers. Omit exception text, logs, test code and private values. For a string equality check, `comparison` may include `firstDifference`, for example `{"offset":0,"actual":"whitespace","expected":"text"}`. Report only the first difference in the first 256 Unicode code points. Use zero-based offsets, both string lengths in code points and the categories `text`, `newline`, `whitespace` or `end`. Omit the characters themselves. The model proposes `wrongAssumption` and `appliesWhen`, up to 200 UTF-16 code units each. Invalid input to `patchReview` yields `undefined`. The checker can still verify the edit. A regression pass leaves the model explanation tentative.

Only supply diagnostics where the model and session logs may receive them. Filters can miss sensitive details. With `learnPatchFailures` enabled, recall verifies `patchReview` from the original checker receipt. After two failures, an immediate retry on the same file version can add its diagnosis to the first eligible counterexample. Both calls and results must be readable. An identical task, file digest and edit can gain a missing diagnosis while preserving reuse counts. A change to the target file hides the diagnosis. Recheck callers and dependencies separately. Disabling failure learning hides hypotheses and rejected edits while keeping verified patches available.

### Comparing a failed edit with the original execution

For an optional path-aware draft, supply trusted observations without `stage`. The host measures `originalFault` on clean source and `rejectedFault` on the most recent rejected edit of that source. Leave the latter undefined on a first attempt or if no new observation exists. Each observation can include `execution`. An original run might report `{"lines":[27,28,30],"truncated":false}`. A rejected run can report `{"lines":[27,28,32],"truncated":false,"edit":{"first":28,"last":28,"inserted":3,"reached":true}}`. Provide the inclusive original edit range, inserted line count and whether the checker saw any event in those inserted lines over the full run. A deletion has zero inserted lines and `reached: false`. Keep the last 24 events at most and flag any dropped prefix. Report positions in the file as executed. Supply neither locals nor exception messages. Tracing belongs to the host. The [Python example](../research/fidelity/repair/context/observe.py) observes function lines in the target file on the regression thread.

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

`diagnosis.evidence` maps the example's edited line 32 back to original line 30. `+1` marks the first inserted line. Each event has a one-based ID. A tentative `hypothesis.cause` can cite an ID from the most recent observation with a short explanation. An invalid ID discards the explanation. A valid ID establishes only that the event occurred. Truncation, untraced code and multiple calls limit what can be inferred from missing steps. Malformed checker diagnostics throw before inference. Only supply trusted checker data for the same task and source.

### Checking past patches against current code

Enable `calibratePatches: true` to add `patchSupport` to automatic recall. It reports whether the request fingerprint matches (`sameRequest`) and whether the tracked file digest matches (`sameVersion`). Dependencies, configuration and tests can still differ. Ties among current patches favor more verified replay successes minus failures, then recency. Other requests can consult a patch. Only attributable checks with the same project, request, tool arguments and input file can update its feedback. A changed or unavailable file during a check prevents attribution.

`passes` includes the original verification and recorded trusted rechecks. `failures` is a lower bound. If the same edit has both a retained rejection and failed replay feedback, use the larger count. Legacy feedback without known provenance does not contribute to either total. Previously suspended patches still require a passing recheck. With calibration enabled, timeouts and errors without a rejection receipt do not count as failures. With it disabled, tool errors can still suspend the recommendation. The separate `learnPatchFailures` setting controls retention of rejected drafts.

With diagnostic history enabled, the checker `observation` appears only for the same request and file. Known failures suppress `tentativeCondition` and `tentativeCause`. A passing regression cannot establish a cause. Wrong assumptions remain available during a retry and in `memory list` when diagnostic history is enabled. Calibrated recall omits the `wrongAssumption` field.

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

Only the target can borrow from the named source. Links do not propagate. They exclude manual notes, ordinary user statements, known stale files and lessons pending review. Each borrowed lesson requires a unique successful invocation. Original assistant quotes, commands and arguments can reach the target model and logs. Link only projects allowed to share those details. Removing a link or source only affects future access. Borrowed examples carry `relatedProject`, never update source feedback and cannot be managed from the target. A new success can establish a local lesson.

When the verified execution history fits `directLessonLimit`, each eligible request may include the whole set, including unrelated examples. The main model judges applicability. User facts retain their selection rules. Invalid output from the fact selector drops those facts while direct lessons still undergo verification and any configured preflight within the remaining time budget. Larger sets use the selector. Evidence checks, opt-outs and context limits still apply.

<a id="model-experience"></a>
## What reaches the model

When it calls the selector, the plugin logs the auxiliary request as `plugin:mindmem/request`. The selector matches subjects, attributes and intermediate links, even when an index cue omits the value. The main request receives a logged `mindmem` message containing source locations and quotes marked as untrusted. The reader should check names and dates and acknowledge missing evidence. A memory cannot authorize an action. Pending automatic writes include a status message. Lists request exact keys and quotes. Unverifiable sources are omitted. Selector failure leaves the main request available.

**Token use** · An eligible turn can add one selection request, bounded recall text and a later consolidation request. Evidence review can add one more call on read-only turns. Management commands bypass selection. Read-only requests omit write instructions and skip selection when there are no visible records. The example allows up to 4,096 output tokens per auxiliary call and 30 seconds for selection and verification. A reasoning model may run out of tokens before producing JSON.

**KV cache** · Evidence follows the reusable prefix. Older messages remain visible until compaction.

<a id="known-limitations-and-deferred-work"></a>
## Limits

Use a private DSH home and one writing host at a time. The plugin checks credential formats and secret assignments (such as `sk-...`, PEM blocks, URLs with passwords, and `password: ...` / `api_key=...`) without blocking prose about `JWT token` or `bearer token`, and explicitly rejects credential-bearing `memory` commands in both interactive and headless modes. Disable it for sensitive tasks. By default, automatic learning requires a durable-intent marker in English or Chinese; enable `autoExtract` for LLM-first classification of general project rules and pitfalls. Both modes suppress automatic writes for recognized refusals such as “skip storing this conversation”. Only local root sessions qualify. Remote runs, sub-sessions and sessions whose working directory changed are excluded. The selector can miss or misapply preferences. Correct them by key.

## Sources

The public QA scripts run separately from the desktop plugin. The repository includes split definitions, reproduction scripts and aggregate results. Per-question logs stay local. User sessions, weights and credentials stay outside the repository.

The test adapter in `tests/fixtures/mock-adapter.ts` comes from [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/blob/bb6cdc38265d7e445b9ae6e18ff025cc918a9b87/packages/core/agent-loop/tests/mock-adapter.ts) under the [MIT license](../LICENSES/DeepSeek-MIT.txt).
