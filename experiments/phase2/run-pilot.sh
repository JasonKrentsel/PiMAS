#!/usr/bin/env bash
set -euo pipefail

usage() {
  printf 'Usage: bash %s --check-only <condition>\n' "$0"
  printf '       bash %s <condition> <baseline|watchdog>\n' "$0"
  printf 'Set TASKS to use a smaller task list. The watchdog mode enables all three plug-ins.\n'
}

if [[ ${1:-} == --help ]]; then usage; exit 0; fi
check_only=false
if [[ ${1:-} == --check-only ]]; then
  [[ $# == 2 ]] || { usage >&2; exit 2; }
  check_only=true
  condition=$2
else
  [[ $# == 2 && ( $2 == baseline || $2 == watchdog ) ]] || { usage >&2; exit 2; }
  condition=$1
  mode=$2
fi

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
phase1=$root/experiments/phase1
baseline=$root/experiments/swe-bench-baseline
pilot_state=$root/.local/edward-pilot
fail() { printf 'Pilot preflight: %s\n' "$*" >&2; exit 1; }

[[ $condition =~ ^[a-z0-9-]+$ && -d $phase1/conditions/$condition ]] || fail "Unknown condition: $condition"
git -C "$root" merge-base --is-ancestor 74645ab HEAD || fail 'Use an Edward recovery checkout based on 74645ab.'
[[ -f $root/PiMAS/src/watchdog/hold-queue.ts ]] || fail 'The Edward watchdog source is missing.'

export REPO_ROOT=$root PIMAS_ROOT=$root/PiMAS PIMAS_MODE=pipeline
export DOCKER_MOUNT=${DOCKER_MOUNT:-/mnt/c}
export VLLM_API_KEY_FILE=${VLLM_API_KEY_FILE:-$HOME/.config/pimas/runpod_vllm_api_key}
export PHASE1_JOBS_DIR=${PHASE1_JOBS_DIR:-$root/jobs/phase2-recovery}
export N=${N:-1} K=${K:-1}
source "$baseline/scripts/env.sh"

node_bin=${PIMAS_NODE:-node}
if ! "$node_bin" -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(process.platform === "linux" && (major > 22 || major === 22 && minor >= 19) ? 0 : 1)' 2>/dev/null; then
  fail 'Linux Node.js 22.19+ is required. See the baseline setup instructions.'
fi
if ! (cd "$PIMAS_ROOT" && "$node_bin" --import tsx --input-type=module -e 'await import("./src/watchdog/plugins.ts")') >/dev/null 2>&1; then
  fail 'PiMAS dependencies could not load. Run npm ci in PiMAS using your Linux Node installation.'
fi
for command in harbor docker python3 curl; do
  command -v "$command" >/dev/null || fail "Missing Linux command: $command"
done
docker info --format '{{.ServerVersion}}' >/dev/null 2>&1 || fail 'Docker is unavailable from this Linux environment.'
[[ -d $DOCKER_MOUNT ]] || fail "Set DOCKER_MOUNT to the filesystem holding Docker data. Missing path: $DOCKER_MOUNT"
free_gb=$(df -BG --output=avail "$DOCKER_MOUNT" | tail -1 | tr -dc '0-9')
[[ -n $free_gb && $free_gb -ge 40 ]] || fail "Docker needs at least 40 GB free on $DOCKER_MOUNT."
[[ -s $VLLM_API_KEY_FILE && -r $VLLM_API_KEY_FILE ]] || fail "Missing tunnel key file: $VLLM_API_KEY_FILE"
[[ $N =~ ^[1-9][0-9]*$ && $K =~ ^[1-9][0-9]*$ ]] || fail 'N and K must be positive integers.'

mkdir -p "$pilot_state"
export PIMAS_MODELS=${PIMAS_MODELS:-$baseline/config/models.json}
if [[ -z ${PIMAS_AGENTS:-} ]]; then
  # The baseline role paths expect their config to be two levels below the repository root.
  cp "$baseline/config/agents.json" "$pilot_state/agents.json"
  export PIMAS_AGENTS=$pilot_state/agents.json
fi
PIMAS_MODELS=$(realpath -e "$PIMAS_MODELS") || fail 'The model config does not exist.'
PIMAS_AGENTS=$(realpath -e "$PIMAS_AGENTS") || fail 'The role config does not exist.'

if ! endpoint=$(python3 - "$PIMAS_MODELS" "$PIMAS_AGENTS" <<'PY'
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

models, agents = map(Path, sys.argv[1:])
provider = json.loads(models.read_text())["providers"]["vllm"]
endpoint = provider["baseUrl"].rstrip("/")
url = urlsplit(endpoint)
if url.scheme not in {"http", "https"} or url.hostname not in {"127.0.0.1", "localhost", "::1"} or url.username:
    sys.exit("The vLLM provider must point to a local SSH tunnel.")
if provider.get("apiKey") != "$VLLM_API_KEY" or not provider.get("authHeader"):
    sys.exit("The vLLM provider must use the tunnel bearer key.")
roles = json.loads(agents.read_text())["roles"]
for name in ("researcher", "planner", "executor", "reviewer"):
    if not (agents.parent / roles[name]["systemPrompt"]).is_file():
        sys.exit(f"Missing system prompt for {name} in {agents}.")
print(endpoint)
PY
); then fail 'The model or role configuration is invalid.'; fi

# Harbor reads this list one line at a time. Normalize CRLF and a missing final newline.
task_source=${TASKS:-$phase1/tasks-19.txt}
[[ -s $task_source ]] || fail "Missing or empty task list: $task_source"
if ! python3 - "$task_source" "$phase1/conditions/$condition" "$pilot_state/$condition-tasks.txt" <<'PY'
import sys
from pathlib import Path

source, conditions, output = map(Path, sys.argv[1:])
tasks = [line.strip() for line in source.read_text().splitlines() if line.strip()]
for task in tasks:
    if Path(task).name != task or not (conditions / f"{task}.json").is_file():
        sys.exit(f"No {conditions.name} condition file for task {task}.")
if not tasks:
    sys.exit("The task list is empty.")
output.write_text("\n".join(tasks) + "\n")
PY
then fail 'The task list does not match the condition.'; fi
export TASKS=$pilot_state/$condition-tasks.txt

if ! model_response=$({ printf 'Authorization: Bearer '; tr -d '\r\n' < "$VLLM_API_KEY_FILE"; printf '\n'; } |
  curl --noproxy '*' --silent --show-error --fail --max-time 8 -H @- "$endpoint/models") ||
  ! python3 -c 'import json, sys; sys.exit(not any(m.get("id") == "qwen3.8-27b" for m in json.load(sys.stdin)["data"]))' <<<"$model_response"; then
  fail "Could not verify qwen3.8-27b through the authenticated tunnel at $endpoint."
fi

printf 'Edward %s | %s | %s tasks | N=%s K=%s | %s\n' \
  "$(git -C "$root" rev-parse --short HEAD)" "$condition" "$(wc -l < "$TASKS")" "$N" "$K" "${mode:-preflight only}"
if $check_only; then exit 0; fi
if [[ $mode == watchdog ]]; then exec "$phase1/run.sh" "$condition" watchdog; fi
exec "$phase1/run.sh" "$condition"
