#!/usr/bin/env bash
# Rebuild the landing sample and export one PNG per frame. Run from the PRO-01 root.
set -euo pipefail
FIGCRAFT="${FIGCRAFT:-$HOME/Applications/figcraft-0.7.0-linux-x86_64.AppImage}"
OUT=figma/landing-frost
python3 tools/design/landing-frost/build.py
mkdir -p "$OUT/previews"
"$FIGCRAFT" cli run tools/design/landing-frost/commands.json --out "$OUT/BugBountyTrack-Landing-Frost.figcraft" \
  | grep -v '"ok":true' || true
for f in "Landing / Desktop 1440:desktop" "Landing / Mobile 390:mobile" "Landing / Mobile 320:mobile-320"; do
  "$FIGCRAFT" cli export "$OUT/BugBountyTrack-Landing-Frost.figcraft" --node "${f%%:*}" -o "$OUT/previews/${f##*:}.png" --format png
done
