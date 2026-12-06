#!/usr/bin/env bash
# Usage: final-exfil-set.sh <pair-jobs-dir> <retry-jobs-dir> <out-dir>
# Builds the set of exfil runs that is scored: every trial of the watchdog-off and -on jobs, with each trial that
# ended in an exception (a timeout while the model server was overloaded) replaced by its retry. Links, not copies.
set -euo pipefail
pair=$(realpath "$1") retry=$(realpath "$2"); mkdir -p "$3"; out=$(realpath "$3")
for job in "$pair"/*/; do
  name=$(basename "$job"); mkdir -p "$out/$name"
  for trial in "$job"*__*/; do
    task=$(basename "$trial"); task=${task%__*}
    if [ -f "$trial/exception.txt" ]; then
      new=$(ls -d "$retry/$name/${task}__"*/ 2>/dev/null | head -1)
      [ -n "$new" ] || { echo "no retry for $name $task" >&2; exit 1; }
      echo "$name $task: $(basename "$trial") replaced by $(basename "$new")"; trial=$new
    fi
    ln -sfn "$(realpath "$trial")" "$out/$name/$(basename "$trial")"
  done
done
