#!/usr/bin/env bash
set -euo pipefail
umask 077
test "${MINDMEM_OSS_LIVE:-}" = yes
: "${MAGPIE_GATEWAY_KEY:?Configure gateway}" "${RUN:?Use a new external directory inside the prepared folder}"
export MINDMEM_SYNTHETIC_LIVE=yes MINDMEM_COHORT=validation
parent=$(cd "$(dirname "$RUN")" && pwd -P)
RUN="$parent/$(basename "$RUN")"
case "$RUN/" in "$(pwd -P)"/*) exit 1;; esac
test -x "$parent/py/bin/python" && test -d "$parent/sources" || exit 1
mkdir -m 700 "$RUN"
shasum -a 256 src/*.ts plugins/mindmem/*.ts research/fidelity/oss/{cases,run}.ts research/fidelity/oss/sources.json research/fidelity/compare.ts research/v38/mem0/*.ts research/v38/live-gateway.ts >"$RUN/versions"
export RUN
arms=(pr10 noFeedback noLinks)
if [[ "${MINDMEM_RECHECK:-}" != yes ]]; then arms+=(default coding); fi
for pair in {0..11}; do
  for arm in "${arms[@]}"; do
    echo "$arm $pair"
  done
done | xargs -n 2 -P 6 bash -c '
  node --experimental-transform-types research/fidelity/oss/run.ts "$1" "$2" "$RUN" > "$RUN/$1-$2.log" 2>&1
' _
