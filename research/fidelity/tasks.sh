#!/usr/bin/env bash
set -euo pipefail
umask 077
test "${MINDMEM_FIDELITY_LIVE:-}" = yes || exit 1
: "${MAGPIE_GATEWAY_KEY:?Configure gateway}" "${RUN:?Set a fresh absolute external run directory}"
export MINDMEM_SYNTHETIC_LIVE=yes
test ! -e "$RUN"
parent=$(cd "$(dirname "$RUN")" && pwd -P)
RUN="$parent/$(basename "$RUN")"
case "$RUN/" in "$(pwd -P)"/*) exit 1;; esac
mkdir -m 700 "$RUN"
mkdir "$RUN/base"
git archive f92806887afd3d749dd93190582c033135999fc8 src plugins | tar -x -C "$RUN/base"
ln -s "$(pwd -P)/node_modules" "$RUN/base/node_modules"
shasum -a 256 src/*.ts plugins/mindmem/*.ts research/fidelity/*.ts research/v38/mem0/*.ts research/v38/live-gateway.ts >"$RUN/versions"
if [[ "${MINDMEM_REPEAT:-}" = yes ]]; then
  touch "$RUN/repeat"
  if [[ -n "${MINDMEM_SEEDS:-}" ]]; then
    awk 'length != 32 || /[^0-9a-f]/ {exit 1} {print} END {if (NR != 1) exit 1}' "$MINDMEM_SEEDS" >"$RUN/seeds"
  else
    openssl rand -hex 16 >"$RUN/seeds"
  fi
elif [[ -n "${MINDMEM_SEEDS:-}" ]]; then
  awk 'length != 32 || /[^0-9a-f]/ || seen[$0]++ {exit 1} {print} END {if (NR != 3) exit 1}' "$MINDMEM_SEEDS" >"$RUN/seeds"
else
  for round in 1 2 3; do openssl rand -hex 16; done >"$RUN/seeds"
fi
run_arm() {
  node --experimental-transform-types research/fidelity/tasks.ts "$1" "$RUN" "$2" >"$RUN/$1-$2.log" 2>&1
}
jobs=()
if [[ -f "$RUN/repeat" ]]; then
  read -r seed < "$RUN/seeds"
  for arm in pr10 noFeedback default coding; do
    run_arm "$arm" "$seed" &
    jobs+=("$!")
  done
else
  while read -r seed; do
    run_arm pr10 "$seed" &
    jobs+=("$!")
  done < "$RUN/seeds"
  for arm in none pr9 default coding; do
    (while read -r seed; do run_arm "$arm" "$seed" || exit 1; done < "$RUN/seeds") &
    jobs+=("$!")
  done
fi
failed=0
for pid in "${jobs[@]}"; do wait "$pid" || failed=1; done
exit "$failed"
