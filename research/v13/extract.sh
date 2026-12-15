#!/usr/bin/env bash
# Run both extraction panels outside the checkout. Each shard uses independent stores.
set -euo pipefail
umask 077
test "${MINDMEM_INTENT_LIVE:-}" = yes || { echo 'Enable live intent evaluation explicitly' >&2; exit 1; }
: "${MAGPIE_GATEWAY_KEY:?Configure your local gateway}" "${RUN:?Use a new directory outside the checkout}"
test ! -e "$RUN"
study=${1-intent}
case "$study" in intent|semantic|v14|v15|v16|v17|v18|v19|v20|v21|v22|v23|v24|v25|v26|v27|v28|v29|v30|v31|v32|v33|v34|v35|v38) ;; *) echo 'Expected intent, semantic, v14, v15, v16, v17, v18, v19, v20, v21, v22, v23, v24, v25, v26, v27, v28, v29, v30, v31, v32, v33, v34, v35 or v38' >&2; exit 1;; esac
resumes=${MINDMEM_GENERATION_RESUMES:-0}
case "$resumes" in [0-7]) ;; *) echo 'Expected 0 to 7 generation resumes' >&2; exit 1;; esac
RUN=$(cd -- "$(dirname -- "$RUN")" && pwd -P)/$(basename -- "$RUN")
case "$RUN/" in "$(pwd -P)"/*) echo "Use an external directory" >&2; exit 1;; esac
mkdir -m 700 "$RUN"
port=${PORT:-48626}
node --input-type=module -e '
  import assert from "node:assert/strict"
  import { readFileSync, mkdirSync, writeFileSync } from "node:fs"
  import { studyReport } from "./research/v13/requests.ts"
  import { join } from "node:path"
  const [run, p, study] = process.argv.slice(1)
  const port = Number(p)
  assert(Number.isSafeInteger(port) && port > 0 && port <= 65535)
  assert.equal(JSON.parse(readFileSync("research/mem0/node_modules/mem0ai/package.json")).version, "3.3.1")
  const response = await fetch("http://127.0.0.1:" + port + "/health", {redirect: "error", signal: AbortSignal.timeout(5000)})
  assert(response.ok)
  const { seeds } = JSON.parse(readFileSync(studyReport(study), "utf8"))
  assert.notEqual(seeds.ordinary, seeds.direct)
  for (const mode of ["ordinary", "direct"]) {
    const dir = join(run, mode)
    mkdirSync(dir)
    writeFileSync(join(dir, "seed-auto"), seeds[mode] + "\n", {flag: "wx"})
  }
' -- "$RUN" "$port" "$study"
export MINDMEM_AUTO_LIVE=yes MINDMEM_SYNTHETIC_LIVE=yes MINDMEM_AUTO_PANEL=v9
export MINDMEM_PROJECT_STATEMENTS=yes MINDMEM_TEAM_STATEMENTS=yes MINDMEM_WORKFLOW_STATEMENTS=yes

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
  until node research/v9/generate.ts "$dir" "$(cat "$dir/seed-auto")" "$study" "$mode"; do
    test "$remaining" -gt 0 || exit 1
    echo "Resuming $mode generation from cached batches. Missing requests may incur usage." >&2
    remaining=$((remaining - 1))
  done
done
for mode in ordinary direct; do
  dir="$RUN/$mode"
  extract node research/mem0/automatic.ts "$port"
  extract node_modules/.bin/vitest run --config research/vitest.automatic.ts --no-cache
done
unset MAGPIE_GATEWAY_KEY MINDMEM_AUTO_LIVE MINDMEM_SYNTHETIC_LIVE
node research/v13/score-intent.ts "$RUN" "$study" >"$RUN/$study-summary.json"
cat "$RUN/$study-summary.json"
