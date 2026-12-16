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
export RUN
node --input-type=module -e '
  import { arms, projects } from "./research/fidelity/repair/jobs.ts"
  for (let trial = 0; trial < 3; trial++) {
    for (const [i, project] of projects.entries()) {
      for (let k = 0; k < arms.length; k++) console.log(arms[(k+i+trial)%arms.length], project, trial)
    }
  }
' | xargs -n 3 -P 6 bash -c '
  node --experimental-transform-types research/fidelity/repair/run.ts "$1" "$2" "$3" "$RUN" > "$RUN/$1-$2-$3.log" 2>&1
' _
