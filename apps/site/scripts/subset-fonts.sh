#!/usr/bin/env bash
# Subset the SIL OFL variable masters into src/fonts/*.woff2.
# Fonts are committed already; this regenerates them. Not run in Docker.
# Usage: ./scripts/subset-fonts.sh /path/to/brand/final/fonts
set -euo pipefail
SRC_DIR="${1:-}"
if [[ -z "$SRC_DIR" ]]; then
  echo "usage: $0 /path/to/brand/final/fonts" >&2
  exit 1
fi
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/src/fonts"
mkdir -p "$OUT"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
LATIN="U+0020-007E,U+00A0,U+00A9,U+00AB,U+00B7,U+00BB,U+2013-2014,U+2019,U+201C-201D,U+2026,U+2030,U+2122"
ARABIC="U+0600-06FF,U+0750-077F,U+08A0-08FF,U+FB50-FDFF,U+FE70-FEFF,U+200C-200F,U+2066-2069"
subset() {
  local src="$1" out="$2" unicodes="$3"
  fonttools varLib.instancer "$src" wght=400:700 --output "$TMP/inst.ttf"
  pyftsubset "$TMP/inst.ttf" --unicodes="$unicodes" --flavor=woff2 --layout-features='*' --output-file="$out"
  ls -la "$out"
}
subset "$SRC_DIR/Geist-Variable.ttf" "$OUT/Geist.woff2" "$LATIN"
subset "$SRC_DIR/GeistMono-Variable.ttf" "$OUT/GeistMono.woff2" "$LATIN"
subset "$SRC_DIR/ReadexPro-Variable.ttf" "$OUT/ReadexPro.woff2" "${ARABIC},${LATIN}"
