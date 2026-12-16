# Upstream JUnit study

Freeze the source hashes, pair ordering, tasks and actor before the first scored call. Run all 12 pairs with all five arms. Each pair has a fresh store. Three demonstrations in the next project in the manifest precede 18 scored sessions in the target. Keep the original pytest tests unchanged. Team publishing rules and two config migrations are controlled additions.

Primary endpoint is verified publication within two attempts. Secondary endpoints are first-attempt success, transfer (round 1), migration (3 and 5), unchanged repeats (2, 4 and 6), observed invalid choices, request count, cached input, and total tokens. Compare identical tasks, with the pair as the cluster. Call the lead stable only if the full system wins total completions against both Mem0 arms, has more pair wins than losses with a two-sided exact sign test p below 0.025 per comparison and is no worse in each phase. Report ties. Use the two ablations for attribution, not as Mem0 substitutes.

Use the same actor, prompts, current file mapping, practice histories, result messages, action space (4 files × 4 prefixes), 8000 character recall ceiling and per-request output limit. Mem0 gets a shared team identity across the pair and the full practice and action transcript. MindMem gets a one-way link from source to target except in the noLinks arm. Post-practice action histories can diverge. Each process has a 300-call cap. Malformed actor responses consume an attempt. A process without a complete request ledger or a working pytest environment is an infrastructure failure. Preserve interrupted records separately and restart only incomplete arms on the same pair from scratch. No resampling completed trajectories.

## Validation cohort

The development cohort used the next source in manifest order. A diagnostic run showed that updates could displace other workflows and that the selector could reject useful foreign examples. Keep that entire cohort. After the fix, use one validation cohort with the source five positions ahead and a separate deterministic mapping seeded with the word validation. Use directLessonLimit 12 for all three MindMem variants. Keep all tasks, arms, model settings, endpoint definitions, sample sizes, and the stability criterion above. The same repositories and task templates recur. Report each cohort separately. No further sweeps or selecting the better of the two.

## Post-validation regression audit

After validation was launched, a reproduction traced loss of transferable evidence to treating a generated JUnit XML report as an input dependency. Recheck the single file-tracking fix once on all existing validation cases, including both ablations. Reuse the unchanged Mem0 trajectories. This is a paired regression measurement on known cases, never a new holdout. Publish the original validation and regression results side by side regardless of outcome. No selection of alternative settings or exclusions.
