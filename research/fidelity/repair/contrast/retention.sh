#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${RUN:?Supply a fresh external path}" "${ORIGINAL:?Supply the complete primary directory}"
test "${MINDMEM_REPAIR_LIVE:-}" = yes
export MINDMEM_SYNTHETIC_LIVE=yes MINDMEM_REPAIR_COHORT=path MINDMEM_CALL_STUDY=yes MINDMEM_CONTRAST_STUDY=yes MINDMEM_REVIEW_RETENTION=yes
test -z "${MINDMEM_TRANSFER_INPUTS:-}"
parent=$(cd "$(dirname "$RUN")" && pwd -P)
RUN="$parent/$(basename "$RUN")"
case "$RUN/" in "$(pwd -P)"/*) exit 1;; esac
test -x "$parent/py/bin/python" && test -d "$parent/upstream" || exit 1
mkdir -m 700 "$RUN"
shasum -a 256 src/*.ts plugins/mindmem/*.ts plugins/mindmem/runner/*.py research/fidelity/repair/{jobs.ts,run.ts,worker.py,prepare.py,score.ts,replay.ts,stats.ts,contrast/{cases.json,protocol.md,requirements.txt,retention.md,retention.sh,followup.md}} tests/fixtures/mock-adapter.ts research/fidelity/{compare,oss/stats}.ts research/v38/{mem0/*.ts,live-gateway.ts} >"$RUN/versions"
cp "$ORIGINAL"/cold-* "$RUN/"
export RUN
node --input-type=module -e '
  import { projects } from "./research/fidelity/repair/jobs.ts"
  import { existsSync } from "node:fs"
  import assert from "node:assert/strict"
  const jobs = []
  for (let trial = 0; trial < 3; trial++) for (const project of projects) {
    for (const arm of ["mindmem", "previous", "default", "coding"]) {
      assert(existsSync(process.env.ORIGINAL + "/" + arm + "-" + project + "-" + trial + "/done.json"))
    }
    jobs.push([project, trial])
  }
  for (const job of jobs) console.log(...job)
' | xargs -n 2 -P "${MINDMEM_RUNNERS:-4}" bash -ec '
  node --experimental-transform-types research/fidelity/repair/run.ts mindmem "$1" "$2" "$RUN" > "$RUN/mindmem-$1-$2.log" 2>&1
' _
