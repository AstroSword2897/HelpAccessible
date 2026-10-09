#!/usr/bin/env bash
# Wall against the engagement mechanics AU-PLAY-05 explicitly prohibits.
#
# Thin wrapper so this sits alongside the other `bash scripts/ci-*.sh` gates; the matching lives
# in the .mjs next to it because the patterns need real word boundaries (`export` contains "xp")
# and `\b` is not portable across the greps this repo runs on.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec node "$ROOT/scripts/ci-playtime-no-reward-mechanics.mjs"
