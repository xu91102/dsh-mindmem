# Checked repair learning

[简体中文](repair.zh-CN.md)

The model evaluates durability, relevance, prerequisites, counterexamples and the cause of a failed edit. The checker verifies the file, the configured regression and its result. A passing test leaves the explanation tentative. The default DSH patch does not execute project code.

## Configure one trusted regression

Use macOS with CPython 3.12. Create a private, owner-only JSON file outside the project, for example `$HOME/.config/mindmem/clean.json`. Use canonical absolute paths without links and a trusted Python environment outside the project. Approve the source and test yourself. Keep the profile outside the agent's write permissions.

```json
{
  "root": "/absolute/project",
  "python": "/absolute/venv/bin/python",
  "file": "subject.py",
  "line": 2,
  "test": "from subject import clean\nassert clean('') == ''\nassert clean(None) is None\nassert clean(' hi ') == 'hi'"
}
```

This example targets a bug in `subject.py` that incorrectly treats an empty string as missing.

```python
def clean(x):
    if x:
        return x.strip()
    return None
```

Run `npm ci && npm run build` in the plugin repository. Keep `dist` intact. From the target project, use an already configured DSH CLI.

```sh
export MINDMEM_AGENT_PROFILE="$HOME/.config/mindmem/clean.json"
chmod 600 "$MINDMEM_AGENT_PROFILE"
dsh --profile headless --patch /absolute/dsh-mindmem/dist/mindmem.repair.patch.yml "Use mindmem_inspect to find why clean treats empty strings as missing. Check a fix with mindmem_check. Only verify, leave the workspace unchanged."
```

- `mindmem_inspect` returns up to 24 lines on each side of the chosen line, the original failure and a menu. The menu rotates among functions, classes and members, favoring distinct names within each category. The optional `owner` identifies the directly enclosing class or function. Ask for up to two definition or caller IDs with `read`. Evidence includes invocation IDs, direct same-file parents, conditional outcomes and bounded change directions. For direct local loads, `testTypes` and `noneTypes` identify built-in operand types in `tests` and `wasNone` order respectively. Complex expressions can yield missing or `unknown` types.
- Before drafting, supply `{"span":{"first":2,"last":6}}` for a `preview` of the inclusive original range and maximum legal end line. For an unambiguous top-level assertion, `moved` compares the failed assertion with the original one (`earlier`, `same` or `later`). When the assertion calls the target, `failure.firstEvent` identifies its first retained event. `reached` covers the whole regression. `reachedInAssertion` concerns only the failed assertion. Deletions and truncated traces can leave the latter unknown.
- A test may compute a value and assert on it later. In that case `assertion.moved` can still show progress. Earlier events provide context only. An inspection with no citable event preserves the chance to reassess history. A checked `priorHypothesis` can appear only after the latest edit actually ran and failed the regression in the same turn, on the same source and check profile. Its event numbers refer to the previous evidence. Check counterexamples and identify what to preserve and which assumption to revise.
- Before retrying, pass `{"draft":{"first":2,"last":2,"replacement":"    if x is not None:"}}` to `mindmem_inspect`. It checks the original again and computes the proposed file in memory. The `draftPreview` reports `executed: false`, structural errors or effective line counts. When the previous regression failed in this turn on the same source and settings, `sameAsLastRejectedFile` compares the resulting bytes. Absence indicates no comparison. An actual rejection also flags a repeated file. The preview cannot establish syntax, runtime behavior or a pass.
- A parser failure can report `candidateLine` in the rejected file without an execution trace. On a structurally valid edit, `plan.retry` can show up to 80 leading spaces or tabs per line around the splice. Draft the next edit against the original file. For comparable executions with assertion markers, `firstDifference` starts at the failed assertion in each run. A moved assertion or an uncertain alignment can leave the difference unknown. A divergence alone cannot prove a cause.
- `mindmem_check` replaces one to four lines with up to six lines and 800 characters in a disposable copy. When a proposal exceeds a size limit, the checker may omit identical whole lines at the edges. The resulting file stays the same. The receipt records the counts in `omitted`. Edits beyond the window or still over budget are rejected. Each hypothesis text field accepts up to 800 characters. The regression must fail on the original with at least one target function event. Plain and instrumented verdicts must agree. After a confirmed baseline failure, only matching CPU limit signals from both runs of an edit yield a `CpuLimitExceeded` rejection. This rejection has no trace. Instrumentation-only timeouts and host errors abort the check. Call `mindmem_inspect` again after rejection for the latest `correction` and applicable line counts. Only the latest check on the same turn, file and settings supplies evidence. An invalid draft clears any earlier execution trace. The tools leave the workspace unchanged.
- Original calls and results remain verifiable even if the explanation changes. The digest of the tested file identifies equivalent edits regardless of replacement span. A unique match to the same request takes precedence. Across changes in wording the checker requires a unique displayed match on project, original file, check profile and candidate digest. A new inspection invalidates an earlier pass if the source or profile changed. Without a matching passing receipt the host reminds the model once before stopping. The model can still ignore this warning. A changed or unverifiable profile sets `sameCheck: false`. Test other behaviors independently.
- Only the approved UTF-8, LF Python file is copied. Install required dependencies in the trusted environment. The macOS subprocess sandbox limits network and file access, CPU time and output. Use trusted projects only. A missing assertion, a passing baseline, missing observations or infrastructure errors cannot establish a verified repair.

## Finding an earlier edit after lines move

For a passing edit, the checker can keep a SHA-256 digest of the exact original lines, including indentation. DSH, Claude Code and Codex can report `matchingRange` in the current file if those lines occur exactly once in the approved window. A duplicate, an absent digest or changed text leaves the field unset. The line numbers may match even if the surrounding code, regression or requested behavior changed. The model decides whether to adapt the edit and the checker must run again. This comparison never grants access to a different project.

## Claude Code and Codex

[Install the client plugin](../plugins/mindmem/README.md). It defaults to manual writes and lexical recall. Set `model` and exactly one of `port` or `endpoint` in the private file. A local `port` uses `http://127.0.0.1:PORT/v1/chat/completions`. An OpenAI-compatible `endpoint` accepts HTTPS or loopback HTTP. Use `apiKeyEnv` to name an environment variable when authentication is required. The hook sends eligible prompts, candidate notes and repair diagnostics to this service. Launch the client with `MINDMEM_AGENT_PROFILE` set. Review both hooks after installation or updates. Codex exposes them through `/hooks`. If a hook fails after an update, check whether the changed contents require a fresh review. A successful CLI exit does not certify hook execution.

At `UserPromptSubmit` the model selects notes, proposes exact durable quotes and decides whether to check a repair. For repairs the hook checks the original file. At `Stop` it reconstructs a local edit from the actual file, checks it on a copy and can request one correction. If an edit is reconstructable inside the approved window but too large, the hook reports only the counts and skips execution and learning for that edit. This shares the same correction allowance as a failed regression. The model compares the first rejection with the corrected edit before deciding what to keep. Commits require an explicit model proposal and recheck the profile, session and relevant revisions. A user must explicitly send `mindmem forget KEY` to confirm a proposed withdrawal. Use `mindmem list` to inspect and `mindmem pause` to pause. Cursor retains manual notes and session-start context.

Selected checked edits carry the patch, outcomes, counts, interpretation and separate flags for original file equality (`sameInput`) and profile equality (`sameCheck`). Recheck the edit even when both match. After a failed edit, `Stop` sends `rejectedPatch` and the observed failure. The reviewer can suggest a `tentativeCorrection` linked to an event in the failed assertion. The checker supplies the measured line and call ID for that event. The suggestion cannot certify a result. Restoring the original file yields no passing receipt.

When the first review is unavailable the model may decide separately on each edit at the next checked attempt. An explicit skip stands. Model and regression calls share a 48-second budget per hook. Missing decisions cannot authorize new records. A new prompt in the same project and session cancels pending writes even if the profile is disabled or unreadable.

## Checking an earlier local failure after a version change

Following a failed baseline check, the model can consider retained attempts from a different revision of the same local file under the same profile. The synthesis request marks them with `differentVersion`. A single failure can support a question tied to a current event. The model can also abstain. Synthesis excludes the historical patch, its original line numbers and the test body. Ordinary local patch recall operates separately.

When the failed assertion can be located, `priorRejection` can include relative progress and up to four observed operand types and branch outcomes. Call IDs belong to the earlier execution. A null test on a Boolean cannot distinguish true from false. In limited client storage, outcomes and interpretation take priority. Advice requires the current source, profile and citations to remain valid. Other projects retain their original authorization and version requirements.

## Using experience from another project

DSH, Claude Code and Codex can each borrow checked outcomes from up to four other projects in the same client. Sources default to empty. Add this field to the target project's private profile.

```json
{
  "learnFrom": [
    { "root": "/absolute/source-project", "profile": "/absolute/private/source.json" }
  ]
}
```

Use canonical, disjoint roots and keep both profiles outside both projects. DSH requires readable sessions and memory in the same `DSH_HOME`. The repair patch only accepts `mindmem_check` receipts matching the source profile. This permission excludes other tools. It requires no `port`, `model` or `lessonLinks`. For Claude Code or Codex, enable learning in the source profile with `model` and either `port` or `endpoint`. Both projects must use the same private or shared store.

The client reads the source profile, approved file and local client records. It never runs source tests or follows further links. The profile must still match and the file must match the original or a verified result for that original. The case list includes outcomes, exception types, tentative assumptions and conditions, and optional failed-check observations. Repeated observations of one original may share a request-local `sameInput` number. DSH also requires the same session turn for this grouping. The model decides which outcomes to compare. The case list omits source paths, patches and conversations, but model interpretations can still contain private information. Link only projects authorized to exchange it. The client rechecks eligibility, settings and source revisions before delivering advice. Remove `learnFrom` to stop borrowing. Already sent requests cannot be recalled.

A case can include a bounded `failedCheck` summary. A failed candidate reports its own result. A success can describe the original failure or a prior rejection that preceded the successful edit. These observations do not describe a passing run. The summary can carry up to four operand types and branch outcomes from the failing assertion, run-local call numbers, whether the check reached an edit, relative assertion progress, compared types, relative length and first differing character categories. It excludes actual values, names, offsets and exact lengths. Advice carries only cited summaries.

DSH can link two consecutive rejected drafts on the same original and check. When the second draft has measured regression evidence, `failedRetry` describes that second failure separately. Call numbers are local to each run. The attached hypothesis interprets the first rejection and cannot establish a successful correction. Advice includes the second observation only if the model cites that failed case.

In DSH, when the next check diagnoses the first rejection and also fails on the same file revision and check, the model can retain the two failed drafts together. Each draft keeps its own outcome. If a calibrated record exceeds the recall budget, MindMem can omit detailed paths and their tentative cause, retaining whole edits and bounded observations. A record that still cannot fit stays out of the prompt.

## Data handling

DSH defaults to `autoExtract: true`. Set false to disable inferred writes of user facts. Execution learning is independent. The repair patch enables both, including failure learning, reuse feedback and `reviewPatchRetention`. A later withdrawal or a temporary classification cancels the pending automatic write. A successful edit can be paired with the first usable rejection for the same checker, profile and file revision. The model selects useful verified receipts before the turn ends. Only the same final reply completing successfully can publish them. A skip, invalid selection or timeout prevents new receipts and preserves measured reuse feedback.

The bundled DSH repair profile lets the actor decide whether to reuse, adapt or discard up to 12 eligible records within the prompt budget. Larger menus or `reviewPatchRecall: true` require a separate model selection. Duplicate, unknown or excess IDs provide no patches. When all cases have already been shown for this version and check profile, inspection skips duplicate synthesis. New evidence from another version or a linked project can still prompt synthesis.

After inspection, `synthesizeRepairs` requires a citation to a visible execution event. When the checker identifies a failed assertion, new citations must be inside it. Earlier calls remain available for comparison. DSH can reassess once per turn on inspection after a measured rejection. The new citation must address the rejected file. `+N` identifies line N of the replacement. Call numbers are local to one execution. Previewing a draft again does not repeat the assessment. An unsupported explanation cannot change the test verdict. The model can compare a pass and a failure to propose a condition, counterexample and test. A single case supports a question to investigate. The model may abstain. Running a line does not establish the cause. Directional [`lessonLinks`](dsh.md) separately authorize sharing general execution lessons. Synthesis includes exception types and model interpretations. Ordinary shared lessons may include quotes and commands. Link only projects allowed to exchange this data.

Each client has separate plaintext SQLite storage scoped by directory. Pending rows can contain source windows, quoted facts and observations. Subsequent events prune pending rows over one hour old. Historical notes can include edits. Disabling learning leaves existing data, logs and backups. The model may see prompts, notes, the approved source window, patches and observations. The checker keeps the regression body out of prompts. Filters cannot detect all secrets. Keep sensitive data out of source, tests, prompts and notes.
