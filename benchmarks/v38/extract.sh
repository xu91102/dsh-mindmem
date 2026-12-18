#!/usr/bin/env bash
# Run both extraction panels outside the checkout. Each shard uses independent stores.
set -euo pipefail
umask 077
test "${MINDMEM_INTENT_LIVE:-}" = yes || { echo 'Enable live intent evaluation explicitly' >&2; exit 1; }
: "${MAGPIE_GATEWAY_KEY:?Configure your local gateway}" "${RUN:?Use a new directory outside the checkout}"
test ! -e "$RUN"
test "$#" -eq 0 || { echo 'Usage: bash benchmarks/v38/extract.sh' >&2; exit 1; }
both=${MEM0_COMPARE_BOTH:-no}
case "$both" in
  yes) export MEM0_FAIR_INSTRUCTIONS=no ;;
  no) ;;
  *) echo 'Expected MEM0_COMPARE_BOTH=yes or no' >&2; exit 1 ;;
esac
resumes=${MINDMEM_GENERATION_RESUMES:-0}
case "$resumes" in [0-7]) ;; *) echo 'Expected 0 to 7 generation resumes' >&2; exit 1;; esac
parent=$(CDPATH= cd -- "$(dirname -- "$RUN")" && pwd -P)
RUN="$parent/$(basename -- "$RUN")"
case "$RUN/" in "$(pwd -P)"/*) echo "Use an external directory" >&2; exit 1;; esac
mkdir -m 700 "$RUN"
port=${PORT:-48626}
node --input-type=module -e '
  import assert from "node:assert/strict"
  import { readFileSync, mkdirSync, writeFileSync } from "node:fs"
  import { join } from "node:path"
  const [run, p] = process.argv.slice(1)
  const port = Number(p)
  assert(Number.isSafeInteger(port) && port > 0 && port <= 65535)
  assert.equal(JSON.parse(readFileSync("benchmarks/v38/mem0/node_modules/mem0ai/package.json")).version, "3.3.1")
  const response = await fetch("http://127.0.0.1:" + port + "/health", {redirect: "error", signal: AbortSignal.timeout(5000)})
  assert(response.ok)
  const { seeds } = JSON.parse(readFileSync("benchmarks/v38/summary.json", "utf8"))
  assert.notEqual(seeds.ordinary, seeds.direct)
  for (const mode of ["ordinary", "direct"]) {
    const dir = join(run, mode)
    mkdirSync(dir)
    writeFileSync(join(dir, "seed-auto"), seeds[mode] + "\n", {flag: "wx"})
  }
' -- "$RUN" "$port"
export MINDMEM_AUTO_LIVE=yes MINDMEM_SYNTHETIC_LIVE=yes

extract() {
  local part pid failed=0
  local jobs=()
  for part in 0 1 2 3 4; do
    MINDMEM_RUN_DIR="$dir/auto-$part" "$@" &
    jobs+=("$!")
  done
  for pid in "${jobs[@]}"; do
    wait "$pid" || failed=1
  done
  return "$failed"
}

for mode in ordinary direct; do
  dir="$RUN/$mode"
  remaining=$resumes
  until node benchmarks/v38/generate.ts "$dir" "$mode"; do
    test "$remaining" -gt 0 || exit 1
    echo "Resuming $mode generation from cached batches. Missing requests may incur usage." >&2
    remaining=$((remaining - 1))
  done
done
for mode in ordinary direct; do
  dir="$RUN/$mode"
  extract node benchmarks/v38/mem0/automatic.ts "$port"
  if [ "$both" = yes ]; then
    (export MEM0_FAIR_INSTRUCTIONS=yes; extract node benchmarks/v38/mem0/automatic.ts "$port")
  fi
  extract node_modules/.bin/vitest run --config benchmarks/v38/vitest.automatic.ts --no-cache
done
unset MAGPIE_GATEWAY_KEY MINDMEM_AUTO_LIVE MINDMEM_SYNTHETIC_LIVE
node benchmarks/v38/score-intent.ts "$RUN" >"$RUN/v38-summary.json"
cat "$RUN/v38-summary.json"
if [ "$both" = yes ]; then
  MEM0_FAIR_INSTRUCTIONS=yes node benchmarks/v38/score-intent.ts "$RUN" >"$RUN/v38-fair-summary.json"
  cat "$RUN/v38-fair-summary.json"
fi
