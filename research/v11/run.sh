#!/usr/bin/env bash
# Use the same local model, SDK, private run directory and scoring checks as the prior studies.
set -euo pipefail
exec bash research/v9/run.sh v11
