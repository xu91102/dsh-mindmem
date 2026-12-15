#!/usr/bin/env bash
set -euo pipefail
umask 077
test "${MINDMEM_FIDELITY_LIVE:-}" = yes || { echo 'Set MINDMEM_FIDELITY_LIVE=yes explicitly to run online fidelity evaluation' >&2; exit 1; }
: "${MAGPIE_GATEWAY_KEY:?Configure MAGPIE_GATEWAY_KEY for local gateway}"
export MINDMEM_SYNTHETIC_LIVE=yes
node --experimental-transform-types research/fidelity/live.ts
