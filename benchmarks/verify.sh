#!/usr/bin/env bash
set -euo pipefail

D=benchmarks/fidelity/repair
python=${MINDMEM_TEST_PYTHON:-python3.12}
"$python" -c 'import sys; assert sys.version_info[:2] == (3, 12)'
if [[ $(uname -s) == Darwin ]]; then
  for suite in context path reconsider recovery; do
    "$python" -B -m unittest discover -s "$D/$suite" -p 'test_*.py'
  done
fi

R="$D/reconsider"
export MINDMEM_REPAIR_COHORT=path MINDMEM_CALL_STUDY=yes MINDMEM_CONTRAST_STUDY=yes
export MINDMEM_CONDITION_STUDY=yes MINDMEM_OBSERVED_STUDY=yes MINDMEM_WITNESS_STUDY=yes
export MINDMEM_REVISION_STUDY=yes MINDMEM_RECONSIDER_STUDY=yes
unset MINDMEM_LOCAL_REPAIR_STUDY MINDMEM_TRANSFER_INPUTS MINDMEM_REPAIR_LIVE MINDMEM_SYNTHETIC_LIVE
shasum -a 256 -c "$R/verification.sha256"
node "$D/score.ts" --verify "$R/results.json"
"$python" -IB "$D/observed/paired.py" "$R/results.json"
"$python" -IB "$R/audit.py"
"$python" -IB "$R/probe-audit.py"
