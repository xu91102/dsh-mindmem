# Multi-Turn Fidelity & Task-Aware Benchmark (`research/fidelity`)

Offline deterministic tests run in [`tests/fidelity.spec.ts`](../../tests/fidelity.spec.ts) (`npm test`) and verify four dimensions where MindMem structurally differs from write-time summary extractors such as Mem0:

1. **Multi-Turn Exact Parameter Fidelity** (`6` scenarios × `5` turns with `2–3` parameter corrections): tracks exact CLI flags, gateway ports, env vars, and file paths without lossy paraphrase drift.
2. **Temporary Override Isolation & Recovery** (`4` scenarios): retains standing rules while blocking temporary single-turn/expiring exceptions from overwriting durable state.
3. **Task-Aware Execution Lesson Capture & Failure Gating** (`4` positive error→fix→pass debugging closures + `4` failed/aborted/interrupted/secret negative controls): captures `lesson:` notes anchored to `assistant/message` + `tool/call`/`tool/result` digests on completed tool loops and stores `0` records on failed or secret-bearing turns.
4. **Codebase File Staleness Detection** (`4` scenarios): computes SHA-256 digests inside canonical `cwd` (`fileRefs`) and reports `staleFiles` automatically when referenced files are modified or deleted.

## Live Online Comparison

With local llama.cpp embeddings on `:48626` and WorkBuddy gateway on `:3425`:

```sh
npm ci
npm ci --prefix research/v38/mem0
export MINDMEM_FIDELITY_LIVE=yes MAGPIE_GATEWAY_KEY=...
bash research/fidelity/run.sh
```
