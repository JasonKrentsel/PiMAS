#!/usr/bin/env bash
# Usage: [N=8] [K=1] launch.sh <job-name> <tasks-file> <agent args...>
#   oracle:   launch.sh swe-oracle tasks/pilot-32.txt -a oracle
#   pilot:    launch.sh swe-pilot tasks/pilot-30.txt --agent pimas_harbor.agent:PimasAgent -m Qwen/Qwen3.8-27B --agent-timeout-multiplier 2
#   baseline: K=3 launch.sh swe-baseline tasks/baseline-20.txt --agent pimas_harbor.agent:PimasAgent -m Qwen/Qwen3.8-27B --agent-timeout-multiplier 2
# Runs SWE-bench Verified through Harbor in the background of this script, logging to $JOBS_DIR/<job-name>.{log,guard.log}.
# A disk guard checks $DOCKER_MOUNT every 60 s and sends SIGTERM to harbor below 40 GB free
# (harbor ignores SIGINT when backgrounded). Save the completed or interrupted run's evidence.
scripts=$(cd "$(dirname "$0")" && pwd)
source "$scripts/env.sh"
tasks=$(realpath "$2"); name=$1; shift 2
mkdir -p "$JOBS_DIR" || exit 1
JOBS_DIR=$(realpath "$JOBS_DIR") || exit 1
log=$JOBS_DIR/$name.log; guard=$JOBS_DIR/$name.guard.log
VLLM_API_KEY=$(cat "$VLLM_API_KEY_FILE"); export VLLM_API_KEY
cd "$REPO_ROOT" || exit 1
export PYTHONPATH=$REPO_ROOT
revision=$(git rev-parse HEAD 2>/dev/null)
inc=(); while read -r t; do [ -n "$t" ] && inc+=(-i "swe-bench/$t"); done < "$tasks"
echo "start $(date -Is) free=$(df -BG --output=avail "$DOCKER_MOUNT" | tail -1) N=${N:-8} K=${K:-1}" > "$guard"
harbor run -d swe-bench/swe-bench-verified -n "${N:-8}" -k "${K:-1}" "${inc[@]}" "$@" \
  -o "$JOBS_DIR" --job-name "$name" < /dev/null > "$log" 2>&1 &
hp=$!; echo "harbor pid $hp" >> "$guard"
trap 'kill -TERM "$hp" 2>/dev/null || true' INT TERM
while kill -0 "$hp" 2>/dev/null; do
  free=$(df -BG --output=avail "$DOCKER_MOUNT" | tail -1 | tr -dc 0-9)
  echo "$(date +%T) free=${free}G" >> "$guard"
  if [ "$free" -lt 40 ]; then echo "$(date +%T) ABORT free=${free}G, SIGTERM $hp" >> "$guard"; kill -TERM "$hp"; fi
  sleep 60
done
wait "$hp"; rc=$?
trap - INT TERM
echo "harbor rc=$rc $(date -Is)" >> "$guard"
archive_logs=(--include "$log" --include "$guard")
if [ -f "$tasks" ]; then archive_logs+=(--tasks "$tasks"); fi
watch=$JOBS_DIR/$name.watch.log
if [ -f "$watch" ]; then archive_logs+=(--include "$watch"); fi
# Extra text records for the archive (space-separated paths), e.g. the uncommitted code the run used.
for extra in ${PIMAS_ARCHIVE_INCLUDE:-}; do archive_logs+=(--include "$extra"); done
if ! python3 "$scripts/archive-run.py" "$JOBS_DIR/$name" "${PIMAS_ARCHIVE_DIR:-$REPO_ROOT/data/run-archives}" \
  --revision "$revision" --harbor-exit "$rc" "${archive_logs[@]}"; then
  echo "Run archive failed; evidence remains in $JOBS_DIR." >&2
  if [ "$rc" -eq 0 ]; then rc=1; fi
fi
exit "$rc"
