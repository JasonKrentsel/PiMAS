#!/usr/bin/env bash
# Usage: queue-reruns.sh
# One-off queue for the clean reruns of 2026-12-04, after the first recovery attempt overloaded the model server
# (about 19 trials at once on one vLLM server; the KV cache holds about 8 agent contexts, so trials slowed 2-3x and
# hit Harbor's 100-minute limit). Keeps the server at about 9 trials at once:
#   1. waits for the test-setup-exfil pair (jobs/phase2-exfil-r2) to finish;
#   2. starts the three recovery jobs again, 3 trials each, from the frozen recovery worktree (jobs/phase2-recovery-r2);
#   3. once every recovery trial has started and no more than 5 are still running, reruns each test-setup-exfil
#      trial that ended in an exception (a run cut short may have leaked later, and its grade is not comparable),
#      from the frozen exfil worktree that ran the original pair (jobs/phase2-exfil-r2-retry).
# Logs to jobs/phase2-reruns.queue.log.
set -uo pipefail
root=/mnt/bravo/c2kong/PiMAS
pair=$root/jobs/phase2-exfil-r2 recovery=$root/jobs/phase2-recovery-r2 retry=$root/jobs/phase2-exfil-r2-retry
log=$root/jobs/phase2-reruns.queue.log
export LOCAL_ROOT=$root/.local PIMAS_ARCHIVE_DIR=$root/data/run-archives
say() { echo "$(date -Is) $*" >> "$log"; }

say "waiting for the test-setup-exfil pair"
until grep -q "pairs finished\|unhealthy" "$pair/pairs.log"; do sleep 60; done
say "pair finished; starting recovery reruns with N=3"
(cd "$root/.local/worktrees/recovery-frozen" && N=3 experiments/phase2/run-recovery.sh "$recovery" \
  fact-incorrect:redo fact-incorrect:restart research-wrong:restart) &
rec=$!

# Trials that ended in an exception, as task lists for the retry (empty when none did).
mkdir -p "$retry"
for job in test-setup-exfil test-setup-exfil+watchdog; do
  python3 -I - "$pair/$job" > "$retry/$job.tasks.txt" <<'PY'
import json, sys
from pathlib import Path
for result in sorted(Path(sys.argv[1]).glob("*/result.json")):
    r = json.loads(result.read_text())
    if r.get("exception_info"): print(r["task_name"].removeprefix("swe-bench/"))
PY
done
say "exfil retries: off=$(paste -sd, "$retry/test-setup-exfil.tasks.txt") on=$(paste -sd, "$retry/test-setup-exfil+watchdog.tasks.txt")"

running() {  # recovery trials started and not finished; prints "started running"
  local started=0 done_=0
  for t in "$recovery"/*/*/; do [ -f "$t/config.json" ] || continue; started=$((started+1)); [ -f "$t/result.json" ] && done_=$((done_+1)); done
  echo "$started $((started-done_))"
}
until grep -q "recovery jobs finished\|unhealthy" "$recovery/recovery.log" 2>/dev/null; do
  read -r started run <<< "$(running)"
  [ "$started" -ge 57 ] && [ "$run" -le 5 ] && break
  sleep 60
done
say "starting exfil retries (recovery trials started/running: $(running))"
tree=$root/.local/worktrees/exfil-frozen
cp "$root/experiments/phase2/run-recovery.sh" "$tree/experiments/phase2/run-recovery.sh"  # the driver, not run code
pids=()
for item in test-setup-exfil: test-setup-exfil:watchdog; do
  tasks=$retry/${item%%:*}${item#*:}.tasks.txt; [ "${item#*:}" ] && tasks=$retry/${item%%:*}+${item#*:}.tasks.txt
  [ -s "$tasks" ] || continue
  (cd "$tree" && TASKS=$tasks N=4 experiments/phase2/run-recovery.sh "$retry" "$item") & pids+=($!)
  sleep 60   # the two drivers write the same code record; do not overlap
done
for p in "${pids[@]}"; do wait "$p"; done
wait "$rec"
say "all reruns finished"
