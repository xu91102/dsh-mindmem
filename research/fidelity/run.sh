#!/usr/bin/env bash
set -euo pipefail
test "${MINDMEM_FIDELITY_LIVE:-}" = yes || { echo 'Set MINDMEM_FIDELITY_LIVE=yes explicitly to run online fidelity evaluation' >&2; exit 1; }
: "${MAGPIE_GATEWAY_KEY:?Configure MAGPIE_GATEWAY_KEY for local gateway}"
PORT=${PORT:-48626}
node research/fidelity/live.ts "$PORT"
