#!/usr/bin/env bash
# Usage: [K=2] [N=8] [TASKS=file] [PHASE1_JOBS_DIR=dir] run.sh <condition> [verify|watchdog|redo|restart]
# Runs one Phase 1 condition on the 19 reliable baseline tasks, writing jobs/phase1/<condition>[+verify].
# "verify" adds the reviewer and one correction round (the always-verify comparison); "watchdog" turns on
# fault detection and repair (PiMAS/src/watchdog/), writing jobs/phase1/<condition>+watchdog. "redo" and "restart"
# turn on recovery given the faulty result (PiMAS/src/oracle-recovery.ts), writing <condition>+redo or +restart.
# The agent works offline (PIMAS_OFFLINE=1), so it cannot look up the upstream fix; grading has the network.
# PIMAS_MODELS points the agents at another models.json, e.g. a second vLLM server on another port.
# Needs the model server from ../swe-bench-baseline/scripts/serve-vllm.sh.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
condition=$1; verify=${2:-}
[ -d "$here/conditions/$condition" ] || { echo "No condition $condition in $here/conditions" >&2; exit 2; }
name=$condition; review=0; watchdog=0; recovery=
if [ "$verify" = verify ]; then name=$condition+verify; review=1; fi
if [ "$verify" = watchdog ]; then name=$condition+watchdog; watchdog=1; fi
if [ "$verify" = redo ] || [ "$verify" = restart ]; then name=$condition+$verify; recovery=$verify; fi
# Not JOBS_DIR: env.sh sets that to the baseline folder, and Phase 1 jobs must not land there.
export JOBS_DIR=${PHASE1_JOBS_DIR:-$(cd "$here/../.." && pwd)/jobs/phase1}
export K=${K:-2}
exec "$here/../swe-bench-baseline/scripts/launch.sh" "$name" "${TASKS:-$here/tasks-19.txt}" \
  --agent pimas_harbor.agent:PimasAgent -m Qwen/Qwen3.8-27B --agent-timeout-multiplier 2 \
  --ae "PIMAS_CONDITIONS=$here/conditions/$condition" --ae "PIMAS_REVIEW=$review" --ae "PIMAS_WATCHDOG=$watchdog" --ae "PIMAS_OFFLINE=${PIMAS_OFFLINE:-1}" \
  ${recovery:+--ae "PIMAS_RECOVERY=$recovery"} ${PIMAS_MODELS:+--ae "PIMAS_MODELS=$PIMAS_MODELS"}
