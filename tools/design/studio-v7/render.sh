#!/usr/bin/env bash
# Rebuild the FigCraft file, check it and export every screen. EXPORT=none builds and checks only.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="$HERE/../../../figma/studio-v7"
FIGCRAFT="${FIGCRAFT:-$HOME/Applications/figcraft-0.7.0-linux-x86_64.AppImage}"
FILE="$OUT/BugBountyTracker-Studio-v7.figcraft"
mkdir -p "$OUT/screens"
python3 "$HERE/build.py"
"$FIGCRAFT" cli run "$HERE/commands.json" --out "$FILE" 2>/dev/null | { grep -v '"ok":true' || true; }
[ "${EXPORT:-all}" = none ] && { T="$(mktemp -d)"; "$FIGCRAFT" cli convert "$FILE" "$T/doc.json" >/dev/null 2>&1; python3 "$HERE/check.py" "$T/doc.json"; exit; }
# Only this script writes in screens/, so old exports are cleared before new ones land.
find "$OUT/screens" -name '*.png' -delete
CHECK="$(mktemp -d)"
{ "$FIGCRAFT" cli convert "$FILE" "$CHECK/doc.json" >/dev/null 2>&1 && python3 "$HERE/check.py" "$CHECK/doc.json" >"$CHECK/report.txt" 2>&1; } &
python3 - "$HERE/ledger.json" <<'P' | xargs -0 -P 6 -n 2 sh -c '"$0" cli export "$1" -o "$2/$4" --page "$3" --format png >/dev/null 2>&1' "$FIGCRAFT" "$FILE" "$OUT/screens"
import json, sys
from collections import Counter
pages = Counter(s['page'] for s in json.load(open(sys.argv[1]))['screens'].values())
for p, _ in pages.most_common():  # biggest first, so no long page starts last
    print(p, p.replace(' ', '-').lower(), sep='\0', end='\0')
P
wait
cat "$CHECK/report.txt"
find "$OUT/screens" -name '*.png' | wc -l
