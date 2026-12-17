# Checked repairs across versions and projects

Freeze the manifest, prompts, code and adapters before any scored inference. Use the [earlier primary and transfer protocols](../contrast/protocol.md) with the following specific inputs. Do not rerun unsuccessful requests. Report the two experiments separately.

## Inputs

Use all 25 Python projects in [cases.json](cases.json), one release defect per project. No package name appeared in the previous repair cohorts. The selection favors localized, reproducible changes in source distributions. The task descriptions and focused regressions were written for this study. These include private helpers and a few formatting requirements. Do not extrapolate to whole repository resolution, unobserved tests, or contamination-free training.

Check all 66 PyPI archives by SHA-256. Require the fixed release to pass and the immediately selected earlier release to fail. Include one more earlier release when available with the same faulty block and reproducible regression. Transplant the recorded reference block into each of the 41 affected releases and require a pass. Check every verdict both normally and with instrumentation. Require a target event for each affected release. All 41 showed an event in the visible window before inference. Of those 36 had unambiguous events inside the failed assertion. Keep all five without this signal. No test body, reference patch, assertion number, raw locals or exception message goes to the model.

## Paired comparison

Run 25 originals, 16 backports, then 25 repeats per arm and trial. Use three trials and four arms for 792 jobs. Each project, trial and arm has a fresh store. Share only identical cold requests by digest. Evaluate every proposal on the pristine source. Each arm sees the same numbered window and observation format. Each of at most two attempts has one selection and one draft request, each capped at 1024 output tokens. The selection can ask for a span check as well as two excerpts. Retain at most 8000 UTF-16 units of memory in the actor request.

Use WorkBuddy DeepSeek V4.1 Flash with thinking disabled at temperature zero. Use Mem0 OSS JS 3.3.1 with default inference or coding instructions, local Qwen3-Embedding-0.6B Q8_0, top 20 and the complete repair transcript. Give both MindMem arms the same model retention review, feedback and calibration. The ablation omits execution paths and event-linked causes from retained reviews and omits synthesis. Cap primary memory operations at 1024 output tokens each. Track model calls and returned tokens separately. Shared requests count once. The number of memory operations may differ.

Use the same host checks in every arm. The host can remove entire unchanged outer lines of a proposal only if it would violate a size or span limit. Never extend the visible window or change the resulting source. Record both proposal and effective edit digests. Compare actual branch observations, bounded types and the position of the failing assertion relative to the pristine run when available. A model explanation remains a hypothesis. Test outcomes determine success.

For each Mem0 comparison require strictly more first passes and first passes on repeats and at least as many total passes within two attempts in **every** trial. Also require more project wins than losses with a two-sided exact sign test below 0.025, excluding ties and summing the three first-pass differences per project. The unit is a project. At least seven informative projects are needed even with no losses. This design cannot guarantee that many differences. Report rescues among first failures and distinguish repeats after an original failure from immediate rescues.

## Independent transfer procedure

Separately run the 25 originals in three trials and four arms, 300 jobs. All memory arms receive the same [prior verified source cases](../calls/transfer.md) from 15 other projects and a fresh store for each target. Group observations of the same original with an anonymous number scoped to the menu. The three trials contain 16, 14 and 18 reviewed cases respectively. The fourth arm uses no memory. Do not reuse cold answers, store target attempts for future tasks or feed results across experiments. One memory operation up to 4096 output tokens per target. Use the same actor settings and checks as the primary experiment. Report results per trial and in total including the empty control. This tests transfer with provided cases. It does not measure capture rates in a native client.

## Unavailable responses

Count length-limited or unavailable replies as spent attempts. HTTP 502, 503, 504 and request timeouts at the local model gateway yield empty replies, logged in the private request ledger with unknown token usage. The usage totals count only returned usage. Keep affected jobs in the main results, including cold replies shared by digest. Record any other infrastructure interruption and retain partial evidence. Do not regenerate an unfavorable response, tune on this cohort, combine transfer with the primary statistical test or choose a subset based on outcomes.
