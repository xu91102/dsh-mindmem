#!/usr/bin/env bash
set -euo pipefail
umask 077
test "${MINDMEM_REPAIR_LIVE:-}" = yes
: "${MAGPIE_GATEWAY_KEY:?Configure gateway}" "${RUN:?Use a new external directory inside the prepared folder}"
export MINDMEM_SYNTHETIC_LIVE=yes
parent=$(cd "$(dirname "$RUN")" && pwd -P)
RUN="$parent/$(basename "$RUN")"
case "$RUN/" in "$(pwd -P)"/*) exit 1;; esac
test -x "$parent/py/bin/python" && test -d "$parent/upstream" || exit 1
mkdir -m 700 "$RUN"
shasum -a 256 src/*.ts plugins/mindmem/*.ts research/fidelity/repair/{jobs.ts,run.ts,cases.json,worker.py,protocol.md,requirements.txt,prepare.py} tests/fixtures/mock-adapter.ts research/fidelity/compare.ts research/v38/mem0/*.ts research/v38/live-gateway.ts >"$RUN/versions"
test "$MINDMEM_REPAIR_COHORT" = trust
shasum -a 256 research/fidelity/oss/stats.ts research/fidelity/repair/{run.sh,score.ts,stats.ts,trust/{cases.json,protocol.md,requirements.txt,correction.md,paired.sh}} plugins/mindmem/runner/{observe,isolate,context}.py >>"$RUN/versions"
: "${ORIGINAL:?Use the trusted original study directory}"
cp "$ORIGINAL"/cold-* "$RUN/"
export RUN
node --input-type=module -e '
  import { arms, projects } from "./research/fidelity/repair/jobs.ts"
  import { readdirSync } from "node:fs"
  import assert from "node:assert/strict"
  const files = readdirSync(process.env.RUN)
  const jobs = []
  for (let trial = 0; trial < 3; trial++) {
    for (const [i, project] of projects.entries()) {
      assert([2, 4].includes(files.filter(f => f.startsWith("cold-" + project + "-" + trial + "-")).length))
      const order = arms.map((_, k) => arms[(k+i+trial)%arms.length])
      jobs.push([project, trial, ...order.filter(a => a === "mindmem" || a === "previous")])
    }
  }
  for (const job of jobs) console.log(...job)
' | xargs -n 4 -P 4 bash -ec '
  project=$1 trial=$2
  shift 2
  for arm in "$@"; do
    node --experimental-transform-types research/fidelity/repair/run.ts "$arm" "$project" "$trial" "$RUN" > "$RUN/$arm-$project-$trial.log" 2>&1
  done
' _
