# Independent local repair comparison

Freeze the code, prompt, cases, dependencies, model and scoring protocol before measuring any project. Do not resume the interrupted WorkBuddy trial with these answers. This is a separate comparison with a different model and new packages. No results are pooled.

## Cases

Use one issue per package. The 16 normalized package names were absent from the previous repair cohorts and the cumulative source exclusion list. Package-name disjointness cannot exclude shared dependencies, forks or model pretraining. Inspect upstream release changes before writing an English issue and a focused regression. Require a clean source profile, a failure in the affected version, a passing upstream release, a passing isolated transplant of the upstream edit and visible execution in the source window. Require both traced and ordinary checks to agree. Discard candidates that cannot meet those requirements before any model attempt. These are maintainer-style regression tasks derived from release differences. They include tests of functions with small stand-in arguments, not full upstream test suites. No network access or changes to the isolation policy are needed for the tests.

The [manifest](cases.json) fixes the source archives, checksums, issues, hidden checks, affected versions and reference ranges. Neither the tests nor the upstream edit are delivered to the actor. Run the first affected version, a backport on a second version for seven packages, then restore and repeat the initial task. With three trials, each arm handles 48 cold tasks, 21 backports and 48 repeats. Keep all 468 results.

## Common actor and memory adapters

Use llama.cpp build 10964 (b29c606e2), Qwen3-4B-Instruct-2507-Q4_K_M (SHA-256 `3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597`), JSON mode and temperature zero. The same checkpoint makes every actor and memory decision. Limit each response to 1,024 tokens. Two slots each have 16,384 tokens of context with Q4_0 key and value caches. Each generation request has the same 180-second timeout for all arms. Measure usage and unavailable responses. Never regenerate a poor response. Same-temperature trials measure repeatability under local scheduling and numerical variation. Do not count them as independent projects.

Follow the [previous repair protocol](../witness/protocol.md) for actor prompts, read menu, evidence, preview, edit limits, isolation, two attempts and identical cold-request sharing. Apply the same updated assertion citation rule in every arm. Supply no more than 8,000 UTF-16 code units of recalled material per actor call. Require identical full input hashes for a shared cold response and identical results on cold tasks. Rotate arm order and start with an empty store for each project, arm and trial. Keep the same Mem0 OSS JS 3.3.1 inference and API, both default and coding prompts, local Qwen3-Embedding-0.6B Q8_0 and search limit 20. Both Mem0 arms receive the repair transcript and keep their own selected memories.

The full DSH arm enables explicit model selection even for a single checked patch. On a measured rejection the model can reassess transfer once against the new evidence. Replace the prior transfer suggestion with the new result, including when it abstains. Repeated inspections alone trigger no extra assessment. The earlier simplified DSH control uses model retention and feedback with direct small menus, no transfer and no stored execution paths. This comparison bundles changes. It cannot attribute effects to any single setting. Memory-call counts may differ. Compare them alongside outcomes.

## Decision

For each Mem0 arm separately, require strictly more first passes, strictly more first passes on repeats, and at least as many passes within two attempts in **each** trial. Sum the first-pass differences across trials per package and require more winning packages than losing packages and a two-sided exact sign test with p < 0.025, excluding ties. Keep negative results and any availability issues. Report cross-project transfer, other models, and autonomous client runs separately. This study measures same-project reuse, including backports.
