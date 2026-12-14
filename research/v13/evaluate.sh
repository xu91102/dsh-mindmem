#!/usr/bin/env bash
# Internal live phases. The shared entry point validates the run folder, model service and datasets.
set -euo pipefail
umask 077
test "$MINDMEM_V13_LIVE" = yes
run=$1 port=$2 workers=$3
test -f "$run/hot.jsonl"
test ! -e "$run/generation.sqlite"

# Per-history rankings are published atomically. Read only completed histories.
node research/v9/rank.ts "$run" "$port" v13 &
ranking=$!
trap 'kill "$ranking" 2>/dev/null || true' EXIT

node research/v13/coding/prepare.ts "$run/coding" "$port"
node research/v13/coding/run.ts "$run/coding" live >"$run/coding/summary.json"

extract() {
  local part pid failed=0
  local jobs=()
  for part in 0 1 2 3 4; do
    MINDMEM_RUN_DIR="$run/auto-$part" "$@" &
    jobs+=("$!")
  done
  for pid in "${jobs[@]}"; do
    wait "$pid" || failed=1
  done
  return "$failed"
}

# Keep answer timing separate from grading, extraction and message generation.
node research/v9/read.ts "$run" "$workers" v13
wait "$ranking"
trap - EXIT
node research/v9/generate.ts "$run" "$(cat "$run/seed-auto")" v13
extract node research/mem0/automatic.ts "$port"
extract node_modules/.bin/vitest run --config research/vitest.automatic.ts --no-cache
cat "$run/coding/summary.json"
