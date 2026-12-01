#!/usr/bin/env bash
# The hold-out evaluation: the watchdog on tasks never used in development. Run from the repository root's copy
# under WSL with the model endpoint available through the SSH tunnel. Rules, fixed before any hold-out result was seen:
#   1. Oracle: drop a task whose gold patch fails (as the pilot did).
#   2. Clean run: one offline control-full run per remaining task (no replay, no fault, no watchdog);
#      keep the tasks it passes. Those runs are also the saved research and plan that the conditions replay.
#   3. Conditions from make_conditions.py on those runs; then control-rp, tool-timeout-all and
#      tool-false-fail-all with the watchdog, one run per kept task, 2 at a time, offline.
# Writes jobs/holdout/<job>; progress in jobs/holdout/holdout.log.
# WAIT_FOR=<log file>: start only once that log says "queue done" (the watchdog repeat queue).
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../.." && pwd)
export PATH=$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin
export VLLM_API_KEY_FILE=${VLLM_API_KEY_FILE:-$HOME/.config/pimas/runpod_vllm_api_key}
export DOCKER_MOUNT=${DOCKER_MOUNT:-/mnt/c}
export JOBS_DIR=${JOBS_DIR:-$root/jobs/holdout} N=${N:-2} K=1
source "$root/experiments/swe-bench-baseline/scripts/env.sh"
mkdir -p "$JOBS_DIR"; log=$JOBS_DIR/holdout.log
say() { echo "$(date -Is) $*" | tee -a "$log"; }
launch=$root/experiments/swe-bench-baseline/scripts/launch.sh
models=${PIMAS_MODELS:-$root/experiments/swe-bench-baseline/config/models.json}
agent=(--agent pimas_harbor.agent:PimasAgent -m Qwen/Qwen3.8-27B --agent-timeout-multiplier 2 --ae PIMAS_REVIEW=0 --ae PIMAS_OFFLINE=1 --ae "PIMAS_MODELS=$models")
passed() {  # tasks whose trial in job $1 got reward 1, in the order of task file $2
  python3 -I - "$JOBS_DIR/$1" "$2" <<'PY'
import json, pathlib, sys
job, tasks = pathlib.Path(sys.argv[1]), [t.strip() for t in open(sys.argv[2]) if t.strip()]
for task in tasks:
    for trial in sorted(job.glob(f"{task}__*")):
        try:
            reward = json.loads((trial / "result.json").read_text())["verifier_result"]["rewards"]["reward"]
        except Exception:
            continue
        if reward == 1:
            print(task); break
PY
}

if [ -n "${WAIT_FOR:-}" ]; then
  say "waiting for $WAIT_FOR to say queue done"
  until grep -q "queue done" "$WAIT_FOR" 2>/dev/null; do sleep 300; done
fi
say "hold-out start, code $(git -C "$root" rev-parse --short HEAD), tasks $here/holdout-16.txt"

[ -f "$JOBS_DIR/holdout-oracle/result.json" ] || { say "oracle"; "$launch" holdout-oracle "$here/holdout-16.txt" -a oracle >> "$log" 2>&1; }
passed holdout-oracle "$here/holdout-16.txt" > "$here/holdout-oracle-pass.txt"
say "oracle passes: $(wc -l < "$here/holdout-oracle-pass.txt")/16"

[ -f "$JOBS_DIR/holdout-clean/result.json" ] || { say "clean control-full"; "$launch" holdout-clean "$here/holdout-oracle-pass.txt" "${agent[@]}" --ae PIMAS_WATCHDOG=0 >> "$log" 2>&1; }
passed holdout-clean "$here/holdout-oracle-pass.txt" > "$here/holdout-tasks.txt"
say "clean passes, kept for the hold-out: $(wc -l < "$here/holdout-tasks.txt") ($(tr '\n' ' ' < "$here/holdout-tasks.txt"))"
[ -s "$here/holdout-tasks.txt" ] || { say "no task passed clean; stopping"; exit 1; }

python3 -I "$root/experiments/phase1/make_conditions.py" "$JOBS_DIR/holdout-clean" "$here/holdout-tasks.txt" "$here/conditions" >> "$log" 2>&1 \
  || { say "make_conditions failed"; exit 1; }
for c in control-rp tool-timeout-all tool-false-fail-all; do
  [ -d "$here/conditions/$c" ] || { say "no condition $c"; continue; }
  [ -f "$JOBS_DIR/$c+watchdog/result.json" ] && { say "skip $c+watchdog (done)"; continue; }
  say "start $c+watchdog"
  "$launch" "$c+watchdog" "$here/holdout-tasks.txt" "${agent[@]}" --ae "PIMAS_CONDITIONS=$here/conditions/$c" --ae PIMAS_WATCHDOG=1 >> "$log" 2>&1
  say "end $c+watchdog exit=$?"
done
say "hold-out done"
