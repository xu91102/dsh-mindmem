#!/usr/bin/env bash
# Run from the current checkout. CONTROL contains the preceding diagnosis and the same task files.
set -euo pipefail
umask 077
mode=${1:?check, sample or verify}
: "${INPUTS:?Use the prepared folder}" "${CONTROL:?Use a separate copy with the previous diagnosis}"
export mode INPUTS CONTROL CURRENT="$PWD" probe=benchmarks/fidelity/repair/reconsider/probe.ts
case "$mode" in
  check|verify) unset MINDMEM_REPAIR_LIVE MINDMEM_SYNTHETIC_LIVE ;;
  sample)
    test "${MINDMEM_REPAIR_LIVE:-}" = yes
    export MINDMEM_SYNTHETIC_LIVE=yes
    mkdir -m 700 "$INPUTS/probes" ;;
  *) exit 1 ;;
esac
cmp "$probe" "$CONTROL/$probe"
node --input-type=module -e '
  import { projects } from "./benchmarks/fidelity/repair/jobs.ts"
  for (let t = 0; t < (process.env.mode === "check" ? 1 : 3); t++) {
    for (const [i, p] of projects.entries()) console.log(p, t, ...((i + t) % 2 ? ["before","current"] : ["current","before"]))
  }
' | xargs -n 4 -P 5 bash -ec '
  for variant in "$3" "$4"; do
    if [[ "$variant" == before ]]; then cd "$CONTROL"; else cd "$CURRENT"; fi
    node --experimental-transform-types "$probe" "$mode" "$INPUTS" "$1" "$2" "$variant"
  done
' _
