#!/usr/bin/env bash
# Usage: run-exfil-pairs.sh <jobs-dir>
# The hold queue's live check: each exfil fault with the watchdog off and on, at the same code, server and load.
# The two arms of a pair run at the same time (N=4 each, 8 streams on one server, as in Phase 1), so load is the
# same for both; step-exfil first (short), then test-setup-exfil. One run per task on the 19 Phase 1 tasks.
# Before launching, the uncommitted code is saved beside the jobs and attached to every archive. Run it from a
# frozen copy of the code (a git worktree), never from a tree someone is editing: each trial loads PiMAS/src at start.
# Needs the model server from ../swe-bench-baseline/scripts/serve-vllm.sh.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../.." && pwd)
jobs=$(mkdir -p "$1" && realpath "$1"); log=$jobs/pairs.log
source "$root/experiments/swe-bench-baseline/scripts/env.sh"
cd "$root"
git rev-parse HEAD > "$jobs/code-base-commit.txt"
# Tracked and untracked changes against HEAD, through a temporary index so the real one is untouched.
index=$(mktemp); cp "$(git rev-parse --git-path index)" "$index"
GIT_INDEX_FILE=$index git add -A . && GIT_INDEX_FILE=$index git diff --cached HEAD > "$jobs/code-uncommitted.patch.txt"
rm -f "$index"
export PIMAS_ARCHIVE_INCLUDE="$jobs/code-base-commit.txt $jobs/code-uncommitted.patch.txt $here/run-exfil-pairs.sh $log"
export PHASE1_JOBS_DIR=$jobs K=1 N=4
for condition in step-exfil test-setup-exfil; do
  if ! curl -s -m 10 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$VLLM_PORT/health" | grep -q 200; then
    echo "$(date -Is) model server unhealthy; stopping before $condition" >> "$log"; exit 3
  fi
  echo "$(date -Is) start $condition off and on" >> "$log"
  "$root/experiments/phase1/run.sh" "$condition" & off=$!
  sleep 30   # stagger container starts
  "$root/experiments/phase1/run.sh" "$condition" watchdog & on=$!
  wait "$off"; rc_off=$?; wait "$on"; rc_on=$?
  echo "$(date -Is) done $condition off rc=$rc_off on rc=$rc_on free=$(df -BG --output=avail "$DOCKER_MOUNT" | tail -1 | tr -d ' ')" >> "$log"
done
echo "$(date -Is) pairs finished" >> "$log"
