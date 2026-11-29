#!/bin/bash
# Write the extension ZIP to the repository root or to an optional output directory.
# The natural voice ships inside the package (docs/agents/DECISIONS.md D-009), so
# this refuses to run unless its files are in place and match the catalog.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if ! node "$ROOT/tools/fetch-model.mjs" --verify; then
    echo "Not packaging: the voice files are missing or wrong (run: node tools/fetch-model.mjs)." >&2
    exit 1
fi
VERSION="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$ROOT/extension/manifest.json" | head -1)"
if [ -z "$VERSION" ]; then
    echo "Extension manifest has no version." >&2
    exit 1
fi

OUT_DIR="${1:-$ROOT}"
mkdir -p "$OUT_DIR"
OUT_DIR="$(cd "$OUT_DIR" && pwd)"
OUT="$OUT_DIR/reader-buddy-$VERSION.zip"
STAGING="$(mktemp -d "$OUT_DIR/.reader-buddy-package.XXXXXX")"
trap 'rm -r "$STAGING"' EXIT

cd "$ROOT/extension"
zip -q -r -X "$STAGING/extension.zip" . -x '*.DS_Store' -x '*/.DS_Store' -x '*.part'
if [ -f "$ROOT/LICENSE" ]; then
    zip -q -j -X "$STAGING/extension.zip" "$ROOT/LICENSE"
fi
unzip -tq "$STAGING/extension.zip" >/dev/null
mv "$STAGING/extension.zip" "$OUT"
echo "$(basename "$OUT"): $(du -h "$OUT" | cut -f1), $(unzip -l "$OUT" | tail -1 | awk '{print $2}') files"
