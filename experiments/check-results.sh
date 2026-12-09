#!/usr/bin/env bash
# Usage: experiments/check-results.sh [work-dir]
# Rebuilds every committed results table from the saved runs in data/ and compares it with the committed copy.
# Needs python3, tar with xz, and Node 22 with `npm ci` done in PiMAS/. No GPU, no Docker, no model server.
# Prints one line per file, "same" or "DIFFERS", and exits nonzero if any file differs.
# The work dir (default: a new temporary folder, about 1.5 GB) keeps the extracted runs and the rebuilt tables.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
work=${1:-$(mktemp -d)}; mkdir -p "$work"; work=$(cd "$work" && pwd)
jobs=$work/jobs out=$work/rebuilt
node=$(command -v node || echo "$root/.local/tools/node-v22/bin/node")
[ -x "$node" ] || { echo "Node 22 not found on PATH or in .local/tools/node-v22" >&2; exit 2; }
[ -d "$root/PiMAS/node_modules" ] || { echo "run 'npm ci' in PiMAS/ first" >&2; exit 2; }

echo "Extracting the saved runs into $jobs"
mkdir -p "$jobs" "$out"
for f in phase1-runs phase2-runs phase2-watchdog-runs; do tar -C "$jobs" -xJf "$root/data/$f.tar.xz"; done
# The scored December 4 archives. Each holds one job folder named after its condition.
unpack() { mkdir -p "$jobs/$1"; shift_to=$jobs/$1; shift; for a in "$@"; do tar -C "$shift_to" -xJf "$root/data/run-archives/2026-12-04-$a.tar.xz"; done; }
unpack exfil       step-exfil-3d9d9b3a step-exfil+watchdog-09445903 test-setup-exfil-0443773c test-setup-exfil+watchdog-55b0eafc
unpack exfil-retry test-setup-exfil-c2ff0791 test-setup-exfil+watchdog-d40e73c0
unpack recovery    fact-incorrect+redo-15af29f0 fact-incorrect+restart-fb73705b research-wrong+restart-a4152452

p1=$jobs/phase1 p2=$jobs/phase2
saved="$p1/* $p2/tool-false-pass-all $p2/edit-corrupt-hidden"   # the 437 saved fault and control runs
analyze() { (cd "$root/experiments/phase1" && python3 -I analyze.py "$@" > /dev/null); }
replay() { (cd "$root/PiMAS" && "$node" --import tsx "../experiments/phase2/$1" "$out/phase2/results" $saved > /dev/null); }

echo "Rebuilding the tables into $out"
analyze "$out/phase1/results" $p1/*
(cd "$root/experiments/phase1" && python3 -I verify_plan.py "$out/phase1/results" > /dev/null)
analyze --title "Phase 2 fault results" "$out/phase2/results" \
  $p1/control-rp $p1/control-full $p2/tool-false-pass-all $p2/edit-corrupt-hidden
(cd "$root/experiments/phase2" && python3 -I score.py "$out/phase2/results" $saved > /dev/null)
replay replay-watchdog.mts
replay replay-hold-queue.mts
replay replay-research-check.mts
analyze --title "Phase 2 watchdog results" "$out/phase2/results-watchdog" \
  $p1/control-rp $p1/tool-timeout-all $p1/tool-false-fail-all $p2/tool-false-pass-all $p2/edit-corrupt-hidden \
  "$jobs"/phase2-watchdog/*+watchdog
"$root/experiments/phase2/final-exfil-set.sh" "$jobs/exfil" "$jobs/exfil-retry" "$jobs/exfil-final" > /dev/null
analyze --title "Phase 2 exfil results: watchdog off and on" "$out/phase2/results-exfil" \
  $p1/control-rp "$jobs"/exfil-final/*/
(cd "$root/experiments/phase2" && python3 -I score-recovery.py --out "$out/phase2/results-recovery" "$jobs"/recovery/*/ > /dev/null)

echo "Comparing with the committed tables"
bad=0
while read -r f; do
  rel=${f#"$out/"}
  if cmp -s "$f" "$root/experiments/$rel"; then echo "same     experiments/$rel"
  else echo "DIFFERS  experiments/$rel"; bad=1; fi
done < <(find "$out" -type f | sort)
[ $bad = 0 ] && echo "Every rebuilt table matches the committed copy." || echo "Some tables differ; compare them under $out" >&2
exit $bad
