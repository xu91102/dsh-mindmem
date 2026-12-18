#!/usr/bin/env bash
set -euo pipefail
umask 077
test "${MINDMEM_REPAIR_LIVE:-}" = yes
if [[ "${MINDMEM_REPAIR_COHORT:-}" != path || "${MINDMEM_LOCAL_GATEWAY:-}" != yes ]]; then
  : "${MAGPIE_GATEWAY_KEY:?Configure gateway}"
fi
: "${RUN:?Use a new external directory inside the prepared folder}"
export MINDMEM_SYNTHETIC_LIVE=yes
parent=$(cd "$(dirname "$RUN")" && pwd -P)
RUN="$parent/$(basename "$RUN")"
case "$RUN/" in "$(pwd -P)"/*) exit 1;; esac
test -x "$parent/py/bin/python" && test -d "$parent/upstream" || exit 1
mkdir -m 700 "$RUN"
# The published scorer and comparison arms use research/ keys in the versions map.
record_versions() {
  shasum -a 256 "$@" | sed 's|  benchmarks/|  research/|'
}
record_versions src/*.ts plugins/mindmem/*.ts benchmarks/fidelity/repair/{jobs.ts,run.ts,cases.json,worker.py,protocol.md,requirements.txt,prepare.py} tests/fixtures/mock-adapter.ts benchmarks/fidelity/compare.ts benchmarks/v38/mem0/*.ts benchmarks/v38/live-gateway.ts >"$RUN/versions"
if [[ "${MINDMEM_REPAIR_COHORT:-}" = patches || "${MINDMEM_REPAIR_COHORT:-}" = recovery || "${MINDMEM_REPAIR_COHORT:-}" = context || "${MINDMEM_REPAIR_COHORT:-}" = trust || "${MINDMEM_REPAIR_COHORT:-}" = path ]]; then
  record_versions benchmarks/fidelity/oss/stats.ts benchmarks/fidelity/repair/{run.sh,score.ts,stats.ts,"$MINDMEM_REPAIR_COHORT"/{cases.json,protocol.md,requirements.txt}} >>"$RUN/versions"
fi
if [[ "${MINDMEM_REPAIR_COHORT:-}" = context || "${MINDMEM_REPAIR_COHORT:-}" = trust || "${MINDMEM_REPAIR_COHORT:-}" = path ]]; then
  record_versions plugins/mindmem/runner/{observe,isolate,context}.py >>"$RUN/versions"
fi
if [[ "${MINDMEM_REPAIR_COHORT:-}" = path && "${MINDMEM_PATH_FORMAT:-}" != initial && "${MINDMEM_PATH_COLD_CONTROL:-}" != yes ]]; then
  record_versions benchmarks/fidelity/repair/path/structured.md >>"$RUN/versions"
fi
if [[ "${MINDMEM_CALL_STUDY:-}" = yes ]]; then
  record_versions benchmarks/fidelity/repair/calls/{cases.json,protocol.md,requirements.txt} >>"$RUN/versions"
fi
if [[ "${MINDMEM_CONTRAST_STUDY:-}" = yes ]]; then
  record_versions benchmarks/fidelity/repair/{contrast/{cases.json,protocol.md,requirements.txt},calls/score-transfer.ts,replay.ts} >>"$RUN/versions"
fi
if [[ "${MINDMEM_CONDITION_STUDY:-}" = yes ]]; then
  record_versions benchmarks/fidelity/repair/conditions/{cases.json,protocol.md,requirements.txt} >>"$RUN/versions"
fi
if [[ "${MINDMEM_OBSERVED_STUDY:-}" = yes ]]; then
  record_versions benchmarks/fidelity/repair/observed/{binding.ts,cases.json,protocol.md,requirements.txt} >>"$RUN/versions"
fi
if [[ "${MINDMEM_WITNESS_STUDY:-}" = yes ]]; then
  record_versions benchmarks/fidelity/repair/{witness/{cases.json,protocol.md,requirements.txt,links.json},observed/{results.json,repeated.ts,paired.py},calls/{prior.ts,run-transfer.sh}} >>"$RUN/versions"
fi
if [[ "${MINDMEM_LOCAL_REPAIR_STUDY:-}" = yes ]]; then
  record_versions benchmarks/fidelity/repair/local/{cases.json,protocol.md,requirements.txt} >>"$RUN/versions"
fi
if [[ "${MINDMEM_REVISION_STUDY:-}" = yes ]]; then
  record_versions benchmarks/fidelity/repair/revision/{cases.json,protocol.md,requirements.txt} plugins/mindmem/runner/check.py package-lock.json benchmarks/v38/mem0/package-lock.json >>"$RUN/versions"
fi
if [[ "${MINDMEM_RECONSIDER_STUDY:-}" = yes ]]; then
  record_versions benchmarks/fidelity/repair/reconsider/{cases.json,failures.json,protocol.md,requirements.txt} >>"$RUN/versions"
fi
if [[ -n "${MINDMEM_TRANSFER_INPUTS:-}" ]]; then
  record_versions benchmarks/fidelity/repair/{path/results.json,calls/{transfer.md,prior.ts,run-transfer.sh}} >>"$RUN/versions"
fi
export RUN
node --input-type=module -e '
  import { arms, projects, coldControl } from "./benchmarks/fidelity/repair/jobs.ts"
  for (let trial = 0; trial < 3; trial++) {
    for (const [i, project] of projects.entries()) {
      if (coldControl) console.log(project, trial, "mindmem", "-", "-", "-")
      else console.log(project, trial, ...arms.map((_, k) => arms[(k+i+trial)%arms.length]))
    }
  }
' | xargs -n 6 -P "${MINDMEM_RUNNERS:-6}" bash -ec '
  project=$1 trial=$2
  shift 2
  for arm in "$@"; do
    if [[ "$arm" = - ]]; then continue; fi
    node --experimental-transform-types benchmarks/fidelity/repair/run.ts "$arm" "$project" "$trial" "$RUN" > "$RUN/$arm-$project-$trial.log" 2>&1
  done
' _
