#!/bin/bash
# Zip the extension folder for the Chrome Web Store or a GitHub release.
#   tools/package-extension.sh        writes reader-buddy-<version>.zip in the repository root
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$ROOT/extension/manifest.json" | head -1)"
OUT="$ROOT/reader-buddy-$VERSION.zip"
rm -f "$OUT"
cd "$ROOT/extension"
zip -q -r -X "$OUT" . -x '*.DS_Store' -x '*/.DS_Store'
echo "$(basename "$OUT"): $(du -h "$OUT" | cut -f1), $(unzip -l "$OUT" | tail -1 | awk '{print $2}') files"
