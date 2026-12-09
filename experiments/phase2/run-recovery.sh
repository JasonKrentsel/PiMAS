#!/usr/bin/env bash
# Usage: [TASKS=file] [N=4] run-recovery.sh <jobs-dir> <condition:mode>...
# Live recovery given the faulty result (Step 6): runs the given condition:mode jobs (mode redo or restart) at the
# same time, on one server, so arms compared with each other share the load. One run per task.
# Run it from a frozen copy of the code (a git worktree), never from a tree someone is editing: each trial loads
# PiMAS/src at start. The uncommitted code is saved beside the jobs and attached to every archive.
# Needs the model server from ../swe-bench-baseline/scripts/serve-vllm.sh.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../.." && pwd)
jobs=$(mkdir -p "$1" && realpath "$1"); shift; log=$jobs/recovery.log
source "$root/experiments/swe-bench-baseline/scripts/env.sh"
cd "$root"
git rev-parse HEAD > "$jobs/code-base-commit.txt"
index=$(mktemp); cp "$(git rev-parse --git-path index)" "$index"
GIT_INDEX_FILE=$index git add -A . && GIT_INDEX_FILE=$index git diff --cached HEAD > "$jobs/code-uncommitted.patch.txt"
rm -f "$index"
export PIMAS_ARCHIVE_INCLUDE="$jobs/code-base-commit.txt $jobs/code-uncommitted.patch.txt $here/run-recovery.sh $log"
export PHASE1_JOBS_DIR=$jobs K=1 N=${N:-4}
if ! curl -s -m 10 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$VLLM_PORT/health" | grep -q 200; then
  echo "$(date -Is) model server unhealthy; not starting" >> "$log"; exit 3
fi
pids=()
for item in "$@"; do
  echo "$(date -Is) start ${item%%:*} ${item#*:}" >> "$log"
  "$root/experiments/phase1/run.sh" "${item%%:*}" "${item#*:}" & pids+=($!)
  sleep 30   # stagger container starts
done
items=("$@")
for i in "${!pids[@]}"; do wait "${pids[$i]}"; rc=$?; echo "$(date -Is) done ${items[$i]} rc=$rc" >> "$log"; done
echo "$(date -Is) recovery jobs finished" >> "$log"
