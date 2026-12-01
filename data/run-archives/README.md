# Benchmark run archives

Each archive contains one Harbor job with its original job and trial directory names. Within each job,
`_run/archive.json` records the Harbor ID, source revision, exit status when available, redacted files, and a
SHA-256 checksum for each evidence file. The `_run` directory also holds available launcher, disk guard, queue,
monitoring, task list, and throughput records.

## Edward recovery

The full RunPod DFlash2 evaluation passed **57 of 57 trials** across the clean control and two recovery conditions.
All three jobs used the same 19 SWE-bench Verified tasks at concurrency six. The six RunPod jobs used Qwen3.8-27B,
Edward's `74645ab` base, and local launcher and deployment changes. The older local attempts ran on `ef44be1`.
Dates use the launch host's Pacific time.

| Date | Job | Result |
| --- | --- | --- |
| 2026-11-27 | [Local clean smoke test](2026-11-27-local-control-smoke-f5d23402.tar.xz) | 2/2 passed at concurrency two |
| 2026-11-27 | [Interrupted local control](2026-11-27-local-control-interrupted-4ec11d2c.tar.xz) | 19 queued, four trial directories, two graded at reward 0 before the model server stopped. The holdout was still waiting for the queue. |
| 2026-11-30 | [RunPod MTP setup failure](2026-11-30-runpod-mtp-n2-setup-failed-b80bbb16.tar.xz) | Four setup errors before the agent started |
| 2026-11-30 | [RunPod MTP retry](2026-11-30-runpod-mtp-n2-pilot-24d12f7a.tar.xz) | 4/4 passed at concurrency two |
| 2026-11-30 | [RunPod DFlash2 pilot](2026-11-30-runpod-dflash2-n6-pilot-a26716dc.tar.xz) | 6/6 passed at concurrency six |
| 2026-11-30 | [RunPod DFlash2 clean control](2026-11-30-runpod-dflash2-n6-control-7e6c897c.tar.xz) | 19/19 passed in 32m 35s |
| 2026-11-30 | [RunPod DFlash2 persistent false failure](2026-11-30-runpod-dflash2-n6-false-failure-36631082.tar.xz) | 19/19 passed in 37m 25s |
| 2026-11-30 | [RunPod DFlash2 persistent false timeout](2026-11-30-runpod-dflash2-n6-false-timeout-79782ca7.tar.xz) | 19/19 passed in 27m 47s |

The 67 completed RunPod trials and the two local smoke trials have full tool-call logs and provenance.
The interrupted local job has provenance and session files for four trials. It stopped before the separate
tool-call logs were saved. The four RunPod setup errors have Harbor exception and trial logs.

The [December 1 final evaluation](2026-12-01-edward-final/README.md) covers matched watchdog-off runs,
persistent false passes, hidden edit corruption, the hold queue, and an eligible holdout cohort.

## Read an archive

Extract each archive into a separate directory so repeated job names stay separate.

```bash
archive=data/run-archives/2026-11-30-runpod-dflash2-n6-control-7e6c897c.tar.xz
output=$(mktemp -d)
tar -tJf "$archive"
tar -xJf "$archive" -C "$output"
```

Read `result.json` for the Harbor totals. Each trial has its own `result.json` and `verifier/` with its grade and
test output. The trial's `agent/pimas/tool-calls.jsonl` contains recorded arguments and outputs.
The trial's `agent/pimas/provenance.jsonl` contains fault events and watchdog decisions.
The `sessions/` directory contains model transcripts. Files in `filesystem/` are path and stat inventories.
The per-trial patches record edits.

## Save future runs

The [shared Harbor launcher](../../experiments/swe-bench-baseline/scripts/launch.sh) writes a new archive here
at exit, including on a reported failure. For a run launched directly through Harbor or with additional
monitoring logs, archive its evidence before the next attempt. Use the source revision recorded for that run.

```bash
python3 experiments/swe-bench-baseline/scripts/archive-run.py "$job_dir" data/run-archives \
  --revision "$run_commit" \
  --tasks "$task_list" \
  --include "$launcher_log" \
  --include "$watchdog_log" \
  --include "$resource_log"
```

Supply the context files that were recorded. Use `--secret-file` to redact a credential by value. The launcher
redacts the value of `VLLM_API_KEY` automatically. Verify the archive, review the evidence for credentials, and
commit it under the [run records policy](../../AGENTS.md). Set `PIMAS_ARCHIVE_DIR` when launching from a separate
checkout and writing archives to the main workspace.
