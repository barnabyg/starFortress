#!/usr/bin/env bash
# Render mock-up HTML files to PNG at 1920x1080 using headless Edge (or Chrome).
# Usage: ./render.sh [name ...]   (default: every *.html in this folder)
set -euo pipefail
cd "$(dirname "$0")"
browser="${BROWSER_BIN:-/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe}"
dir="$(pwd -W 2>/dev/null || pwd)"
names=("$@"); [ ${#names[@]} -eq 0 ] && names=($(ls *.html | sed 's/\.html$//'))
for n in "${names[@]}"; do
  "$browser" --headless=new --disable-gpu --hide-scrollbars --window-size=1920,1080 \
    --virtual-time-budget=3000 --screenshot="$dir/$n.png" "file:///$dir/$n.html" >/dev/null 2>&1
  echo "rendered $n.png"
done
