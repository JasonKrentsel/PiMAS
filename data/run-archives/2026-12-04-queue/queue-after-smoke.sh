#!/usr/bin/env bash
# Usage: queue-after-smoke.sh <smoke-jobs-dir> <frozen-worktree> <jobs-dir> <condition:mode>...
# Waits for the recovery smoke test, and starts the full recovery jobs from the same frozen code only if every smoke
# trial finished without an exception, was graded, and recorded a recovery event that did not fail. Logs to
# <jobs-dir>.queue.log either way.
set -uo pipefail
smoke=$1 tree=$2 jobs=$3; shift 3
log=$jobs.queue.log
until grep -q "recovery jobs finished\|unhealthy" "$smoke/recovery.log" 2>/dev/null; do sleep 30; done
problems=$(python3 -I - "$smoke" <<'PY'
import json, sys
from pathlib import Path
bad = []
trials = [t for job in Path(sys.argv[1]).iterdir() if job.is_dir() for t in job.iterdir() if (t / "agent/pimas/provenance.jsonl").is_file()]
if len(trials) < 4: bad.append(f"only {len(trials)} smoke trials")
for t in trials:
    r = json.loads((t / "result.json").read_text()) if (t / "result.json").is_file() else {}
    if r.get("exception_info"): bad.append(f"{t.name}: {r['exception_info'].get('exception_type')}")
    if ((r.get("verifier_result") or {}).get("rewards") or {}).get("reward") is None: bad.append(f"{t.name}: not graded")
    events = [json.loads(l) for l in (t / "agent/pimas/provenance.jsonl").read_text().splitlines() if l.strip()]
    rec = [e for e in events if e.get("type") == "recovery"]
    if not rec: bad.append(f"{t.name}: no recovery event")
    elif rec[0].get("restoreFailed") or rec[0].get("workspaceReset") is False: bad.append(f"{t.name}: restore failed")
print("; ".join(bad))
PY
)
if [ -n "$problems" ]; then echo "$(date -Is) smoke check failed, nothing queued: $problems" >> "$log"; exit 1; fi
echo "$(date -Is) smoke check passed; starting $*" >> "$log"
cd "$tree" && LOCAL_ROOT=/mnt/bravo/c2kong/PiMAS/.local PIMAS_ARCHIVE_DIR=/mnt/bravo/c2kong/PiMAS/data/run-archives \
  experiments/phase2/run-recovery.sh "$jobs" "$@"
echo "$(date -Is) recovery jobs exited rc=$?" >> "$log"
