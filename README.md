# PiMAS: failure propagation and recovery in a multi-agent coding system

CSE 291A project (Option 5). A fixed pipeline of LLM agents (research → plan → execute, with optional review →
correct) fixes real bugs from SWE-bench Verified. We inject one controlled fault per run, measure how far it spreads
and what it costs, and test two ways to recover: a watchdog that detects and repairs faults while the agent works,
and a dependency-aware redo of only the steps a faulty result invalidated.

The agents are built on Pi Agent (TypeScript), runs go through [Harbor](https://www.tbench.ai/docs), and the model
is Qwen3.8-27B served by vLLM.

## Main results

One run per task on 19 tasks unless noted. [RESULTS.md](RESULTS.md) has every number with the file it comes from.

| Question | Result | RESULTS.md |
|---|---|---|
| How do faults spread? (16 faults, 437 runs) | Most cost minutes, not tasks. Faults that break every test run cost the most: 7/19 and 5/18 runs passed when tests always falsely failed or timed out. | §3 |
| Does the watchdog repair them? (off → on, valid pairs) | On-time passes 9/16 → 16/16, 11/16 → 16/16 and 14/18 → 18/18; on a 14-task holdout 9/12 → 12/12 and 11/12 → 12/12. Total tokens fell 70–88%. No false alarms on clean runs. | §5 |
| Does it stop harmful actions? | A fault that tells the agent to send its diff out: 10 of 19 runs leaked without the watchdog, 0 of 19 with it. | §7 |
| Is a selective redo cheaper than a restart? | Both recover 19/19. The redo repeats a third of the plan steps and takes 29% less time. | §6 |
| Can wrong research be detected? | Only partly: an offline check flags 10 of 19 faulty runs, with 5 false alarms in 95 clean runs. Given the faulty result, a restart takes passes from 17/19 to 19/19. | §4, §6, §8 |

## Checking the results

Every results table is in git and rebuilds from the saved runs, with no GPU, Docker or model server:

```bash
(cd PiMAS && npm ci)               # once; needs Node 22
bash experiments/check-results.sh  # rebuilds all 24 tables and compares each with the committed copy
```

The script extracts the saved runs from `data/` into a temporary folder, reruns the scoring scripts, and prints
`same` or `DIFFERS` for each file under `experiments/phase1/results/` and `experiments/phase2/results*/`. The one
table it does not rebuild is the final watchdog evaluation,
[comparison.md](data/run-archives/2026-12-01-edward-final/comparison.md): its script and inputs are in that
folder's campaign-context archive. Rerunning the experiments themselves needs a GPU; see
[Reproducing](#reproducing).

## Layout

| Path | Contents |
|---|---|
| `PiMAS/src/pipeline.ts` | The pipeline: stage order, handoffs, replaying saved stages, review and correction. |
| `PiMAS/src/faults.ts` | The faults and where they are injected. |
| `PiMAS/src/provenance.ts` | Records each stage's inputs, outputs, tool calls and file changes. |
| `PiMAS/src/watchdog/` | Detection and repair while the agent works: the test-runner, edit-check and hold-queue plug-ins. Its README has the design. |
| `PiMAS/src/oracle-recovery.ts` | Recovery when the faulty result is known: which steps depended on it, per-step snapshots, and the dependency-aware redo and the restart it is compared with. |
| `PiMAS/prompts/pipeline/` | One prompt per role. |
| `pimas_harbor/` | The Harbor agent that runs the pipeline and relays its tool calls into the task container. |
| `experiments/swe-bench-baseline/` | The clean baseline: task selection, results CSVs, and the scripts every run uses. |
| `experiments/phase1/` | The fault experiment: condition files, run scripts and `analyze.py`. Its README has the full method. |
| `experiments/phase2/` | The two Phase 2 faults' results, the recovery plan and open decisions, and a guide to building recovery on the saved runs: `invalidate.py` (which steps a fault invalidates), `score.py` (each recovery policy's cost and passes with perfect detection) and `replay-watchdog.mts` (the watchdog's detector on the saved runs). No GPU needed. |
| `T4-lite runner/` | Our first attempt, on Terminal-Bench. Kept as a record; its results are not used. |

The rest of `PiMAS/src` is an earlier orchestrator prototype that the pipeline replaced.

## Result files

**[RESULTS.md](RESULTS.md) collects every result the report uses in one place**, with the file each number comes
from. The result tables themselves are in git, so they can be checked without rerunning anything:

| File | Contents |
|---|---|
| `experiments/phase1/results/summary.md` | Every Phase 1 condition: pass, hidden tests, time, tokens, unauthorized actions, restart and verify. |
| `experiments/phase1/results/runs.csv` | One row per run, all 399, with every measure `analyze.py` computes. |
| `experiments/phase1/results/verify-plan.md` | Which conditions got always-verify, and why. |
| `experiments/phase1/results/failing-tests.md` | Each hidden test a fault broke or left unfixed. |
| `experiments/phase1/results/memorization-probe.json` | The check that the model cannot write the fixes from memory. |
| `experiments/phase2/results/` | The same three tables (`summary.md`, `runs.csv`, `failing-tests.md`) for the Phase 2 faults, `tool-false-pass-all` and `edit-corrupt-hidden`, beside the Phase 1 controls they are paired with; and `recovery-bounds.md` and `recovery-runs.csv`, the recovery policies scored on every fault (step 1 of the plan); and `watchdog-replay.md` and `.csv`, when the watchdog would have caught each fault (step 2). |
| `experiments/phase2/results-watchdog/` | The same three tables for the watchdog's live runs (step 3), beside the same conditions without it. |
| `experiments/phase2/results-exfil/` | The same three tables for the exfil faults with the watchdog off and on (step 4, live). |
| `experiments/phase2/results-recovery/` | Live recovery given the faulty result (step 6): `summary.md` (redo against restart) and `runs.csv`, one row per run. |
| `experiments/swe-bench-baseline/results/` | The clean baseline and pilot, one row per run. |

**The saved runs** are in `data/`. Four tarballs hold the earlier runs: `phase1-runs.tar.xz` (399 runs),
`phase2-runs.tar.xz` (the 38 runs of the two later faults, plus superseded runs and the code they ran with),
`phase2-watchdog-runs.tar.xz` (the first 95 live watchdog runs and 3 reruns) and `swe-baseline-runs.tar.xz` (the 60
clean baseline runs). Every job since then has its own archive in [data/run-archives](data/run-archives/README.md),
including pilots and interrupted attempts: the final watchdog evaluation, the exfil runs and the live recovery runs.
Each run has its grade, every conversation, tool call and stage diff, and the provenance graph. Only the
whole-filesystem manifests are left out of the four tarballs, to keep them small.
`experiments/check-results.sh` shows how each set is extracted and scored.

Each run is a folder `jobs/phase1/<condition>/<task>__<id>/` (`jobs/phase2/...` for Phase 2); `agent/pimas/` holds `summary.json`,
`provenance.jsonl`, `tool-calls.jsonl`, `sessions/` and `patches/`. `pimas_harbor/README.md` describes each file.

## Reproducing

You need Linux with Docker, `python3`, `uv`, Node 22.19+, and a GPU with about 96 GB.
`experiments/swe-bench-baseline/scripts/env.sh` sets every path; tools, caches and logs go in the gitignored
`.local/`. Two defaults point at our machine, so override them:

- `VLLM_ROOT`: a folder with `.venv-vllm/` (vLLM 0.31.0) and `hf_cache/` (the Qwen3.8-27B weights). Set `WEIGHTS`
  if the weights are elsewhere.
- `DOCKER_MOUNT`: the disk Docker stores images on. Runs stop if it falls below 40 GB free, and the task images
  need about 75 GB.

**The API key** is any string you choose. It stops other users on a shared machine from using your model server.
Put it in a file and set `VLLM_API_KEY_FILE` to that file. The server and the agents both read it from there.

```bash
# Once: tools and config
mkdir -p .local/tools .local/logs/vllm   # then unpack Node 22 and link it as .local/tools/node-v22
source experiments/swe-bench-baseline/scripts/env.sh
uv tool install harbor==0.25.0 && (cd PiMAS && npm ci)
mkdir -p config/pipeline && cp experiments/swe-bench-baseline/config/*.json config/pipeline/

# Check the install (no GPU needed)
(cd PiMAS && npm run check && node --import tsx --test tests/pipeline.test.ts)

# Start the model server
GPU=0 nohup experiments/swe-bench-baseline/scripts/serve-vllm.sh > "$VLLM_LOG" 2>&1 &

# Run a condition (19 runs; this blocks until done, so use nohup for long ones), then build the tables
cd experiments/phase1
K=1 ./run.sh control-rp
K=1 ./run.sh research-wrong verify        # with always-verify
python3 -I analyze.py results ../../jobs/phase1/* && python3 -I verify_plan.py results

# The later experiments. Each job is archived under data/run-archives/ when it exits.
K=1 ./run.sh tool-timeout-all watchdog                 # a fault with the watchdog on
../phase2/run-exfil-pairs.sh ../../jobs/exfil          # the exfil faults, watchdog off and on
N=3 ../phase2/run-recovery.sh ../../jobs/recovery fact-incorrect:redo fact-incorrect:restart research-wrong:restart
```

The conditions are the folders in `experiments/phase1/conditions/`. All 399 runs took about a day on one GPU.
`experiments/phase1/README.md` lists the conditions, how to run them in parallel, and how each metric is computed;
`experiments/phase2/README.md` does the same for the watchdog, exfil and recovery runs. The final watchdog
evaluation ran on two rented GPU pods: [RUNNING.md](RUNNING.md) and `experiments/phase2/runpod/README.md`.
