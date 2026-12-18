#!/usr/bin/env bash
set -eu
: "${MINDMEM_TRANSFER_INPUTS:?Use the private, verified prior path-study directory}"
test -d "$MINDMEM_TRANSFER_INPUTS"
export MINDMEM_REPAIR_COHORT=path MINDMEM_CALL_STUDY=yes
bash benchmarks/fidelity/repair/run.sh
