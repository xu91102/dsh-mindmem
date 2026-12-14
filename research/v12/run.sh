#!/usr/bin/env bash
# Run from the repository root. All records stay in the external RUN directory.
set -euo pipefail
umask 077
bash research/v9/run.sh v12
MINDMEM_SYNTHETIC_LIVE=yes node research/v12/ordering.ts "$RUN" live > "$RUN/ordering.json"
cat "$RUN/ordering.json"
