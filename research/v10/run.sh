#!/usr/bin/env bash
# The pinned dataset, SDK and gateway checks are shared with V9.
set -euo pipefail
exec bash research/v9/run.sh v10
