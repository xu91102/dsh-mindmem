#!/usr/bin/env bash
# Run from the checkout root with the pinned embedding server already running.
set -euo pipefail
umask 077
test -f research/v9/run.sh
study=${1:-v9}
case "$study" in
  v9) active=${MINDMEM_V9_LIVE:-}; workers=5; export MINDMEM_WORKFLOW_STATEMENTS=no;;
  v10) active=${MINDMEM_V10_LIVE:-}; workers=4; export MINDMEM_WORKFLOW_STATEMENTS=yes;;
  v11) active=${MINDMEM_V11_LIVE:-}; workers=4; export MINDMEM_WORKFLOW_STATEMENTS=yes;;
  v12) active=${MINDMEM_V12_LIVE:-}; workers=3; export MINDMEM_WORKFLOW_STATEMENTS=yes;;
  v13) active=${MINDMEM_V13_LIVE:-}; workers=3; export MINDMEM_WORKFLOW_STATEMENTS=yes;;
  *) echo 'Expected v9 through v13' >&2; exit 1;;
esac
: "${RUN:?Set RUN to a new directory outside the checkout}"
: "${HOT:?Set HOT to the pinned validation parquet file}"
: "${MAGPIE_GATEWAY_KEY:?Configure your local gateway}"
test "$active" = yes || { echo "Explicitly enable live WorkBuddy calls for $study" >&2; exit 1; }
test -f "$HOT" && test ! -e "$RUN" || { echo 'Require an input file and an unused run path' >&2; exit 1; }
RUN=$(cd -- "$(dirname -- "$RUN")" && pwd -P)/$(basename -- "$RUN")
case "$RUN/" in "$(pwd -P)"/*) echo "Use an external directory" >&2; exit 1;; esac
mkdir -m 700 "$RUN"
PORT=${PORT:-48626}
node --input-type=module -e '
  import assert from "node:assert/strict"
  import { readFileSync } from "node:fs"
  assert.equal(JSON.parse(readFileSync("research/mem0/node_modules/mem0ai/package.json")).version, "3.3.1")
  const port = Number(process.argv[1])
  assert(Number.isSafeInteger(port) && port > 0 && port <= 65535)
  const reply = await fetch("http://127.0.0.1:" + port + "/health", { redirect: "error", signal: AbortSignal.timeout(5000) })
  assert(reply.ok, "Start the local Qwen3 embedding server first")
' -- "$PORT"
export MINDMEM_HOLDOUT_LIVE=yes MINDMEM_SYNTHETIC_LIVE=yes MINDMEM_AUTO_LIVE=yes
export MINDMEM_AUTO_PANEL=v9 MINDMEM_PROJECT_STATEMENTS=yes MINDMEM_TEAM_STATEMENTS=yes
node --input-type=module -e '
  import { readFileSync, writeFileSync } from "node:fs"
  import { join } from "node:path"
  const [study, dir] = process.argv.slice(1)
  const summary = JSON.parse(readFileSync(join("research", study, "summary.json"), "utf8"))
  writeFileSync(join(dir, "seed"), summary.seed + "\n")
  writeFileSync(join(dir, "seed-auto"), summary.extractionSeed + "\n")
' -- "$study" "$RUN"
python3 research/v9/prepare.py "$HOT" "$RUN/hot.jsonl"
if test "$study" = v13; then
  bash research/v13/evaluate.sh "$RUN" "$PORT" "$workers"
else
  node research/v9/rank.ts "$RUN" "$PORT" "$study"
  node research/v9/read.ts "$RUN" "$workers" "$study"
  node research/v9/generate.ts "$RUN" "$(cat "$RUN/seed-auto")" "$study"
  for part in 0 1 2 3 4; do
    export MINDMEM_RUN_DIR="$RUN/auto-$part"
    node_modules/.bin/vitest run --config research/vitest.automatic.ts --no-cache
    node research/mem0/automatic.ts "$PORT"
  done
fi
unset MAGPIE_GATEWAY_KEY MINDMEM_HOLDOUT_LIVE MINDMEM_SYNTHETIC_LIVE MINDMEM_AUTO_LIVE
if test "$study" = v9; then
  MINDMEM_RUN_DIR="$RUN" node_modules/.bin/vitest run --config research/vitest.year.ts --no-cache
  node research/mem0/year.ts "$PORT" >"$RUN/year-mem0.json"
  for n in 10000 100000 1000000; do
    node --max-old-space-size=6144 research/v9/large.ts "$n" >"$RUN/large-$n.json"
    for arm in mindmem mem0; do
      node --max-old-space-size=4096 research/v9/scale.ts "$arm" "$n" >"$RUN/scale-$n-$arm.json"
    done
  done
fi
node research/v9/score.ts "$RUN" "$RUN" "$study" >"$RUN/summary.json"
cat "$RUN/summary.json"
