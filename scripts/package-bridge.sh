#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/artifacts/spark-pass-bridge.tar.gz"

mkdir -p "$ROOT/artifacts"
tar -czf "$OUT" -C "$ROOT/flarum-extension" spark-pass-bridge
sha256sum "$OUT" > "$OUT.sha256"

echo "Built: $OUT"
cat "$OUT.sha256"
