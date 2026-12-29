#!/usr/bin/env bash
# Rebuild the landing sample and export one PNG per frame. Run from the PRO-01 root.
set -euo pipefail
FIGCRAFT="${FIGCRAFT:-$HOME/Applications/figcraft-0.7.0-linux-x86_64.AppImage}"
OUT=figma/landing-custody
python3 tools/design/landing-custody/build.py
mkdir -p "$OUT/previews"
"$FIGCRAFT" cli run tools/design/landing-custody/commands.json --out "$OUT/BugBountyTrack-Landing-Custody.figcraft" \
  | grep -v '"ok":true' || true
for f in "Landing / Desktop 1440:desktop" "Landing / Mobile 390:mobile"; do
  "$FIGCRAFT" cli export "$OUT/BugBountyTrack-Landing-Custody.figcraft" --node "${f%%:*}" -o "$OUT/previews/${f##*:}.png" --format png
done
