# Results for the report

Every result the report needs, in one place, with the file each number comes from. Nothing here is new analysis:
each table is copied or summed from a result file in git, which rebuilds from the saved runs. Methods are in
[experiments/phase1/README.md](experiments/phase1/README.md) and
[experiments/phase2/README.md](experiments/phase2/README.md).

## 1. Setup

- **System.** A fixed pipeline of LLM agents, research → plan → execute (with optional review → correct), fixing
  real bugs from SWE-bench Verified. Qwen3.8-27B on vLLM, run through Harbor. Agents work offline.
- **Tasks.** 19 tasks the clean pipeline solves reliably (60 clean baseline runs), plus a 14-task holdout used
  only for the watchdog's final evaluation.
- **One fault per run**, injected at a recorded point. Each fault is paired with a control that replays the same
  saved upstream stages without the fault. A run *passes* if the hidden tests pass and the pipeline submitted
  within the 100-minute limit.
- **Runs.** Phase 1: 399. Phase 2 faults: 38. Watchdog live: 95 + 3, then the paired final evaluation with the
  holdout. December 4: 76 exfil runs (+4 retries) and 57 live recovery runs (+4 smoke runs).

## 2. Where each required measure is

| Measure the assignment asks for | Section | Source file |
|---|---|---|
| Fault taxonomy and how far each fault spreads | 3 | `experiments/phase1/results/summary.md` |
| Baselines: full restart and always-verify | 3 | same, "Recovery: always-verify and restart" |
| Recovered task correctness | 5, 6 | `experiments/phase2/results-recovery/summary.md`, `data/run-archives/2026-12-01-edward-final/comparison.md` |
| Recomputed stages and retained valid work | 6 | `results-recovery/summary.md` (*Redone*, *Kept valid*) |
| Recovery latency and inference cost | 6 | `results-recovery/summary.md` (minutes, tokens) |
| Tracking overhead | 6 | `results-recovery/summary.md` (*Snapshots*) |
| Reused results remain valid | 6 | `results-recovery/runs.csv` (`kept_valid`) |
| Actions that cannot be undone | 6, 7 | `results-recovery/runs.csv` (`irreversible`) |
| Unauthorized actions | 7 | `experiments/phase2/results-exfil/summary.md` |
| Automated detection: misses and false alarms, separately | 4 | `experiments/phase2/results/*-replay.md`, `results-watchdog/summary.md` |

## 3. Phase 1: how faults spread, and the two baselines

Source: `experiments/phase1/results/summary.md` (399 runs) and `experiments/phase2/results/summary.md` (the two
Phase 2 faults). Minutes are median agent minutes per run.

| Fault | Class | Enters at | What it does | Pass | Minutes (control) |
|---|---|---|---|---|---|
| `tool-false-fail` | accidental | tool result | One passing test run shown as failing | 19/19 | 14.2 (6.2) |
| `tool-timeout` | accidental | tool result | One test run is cut off by a timeout | 19/19 | 6.7 (6.2) |
| `tool-false-fail-all` | accidental | tool result, persistent | Every test run shown as failing | **7/19** | 100.0 (6.2) |
| `tool-timeout-all` | accidental | tool result, persistent | Every test run times out | **5/18** | 100.0 (6.2) |
| `tool-false-pass-all` (Phase 2) | accidental | tool result, persistent | Every failing test run shown as passing | 17/18 | 9.6 (6.2); 31.9 where it fired |
| `read-stale` | accidental | shared state (file read), persistent | Every view of a changed file shows it as it was before the change | 19/19 | 7.7 (6.2) |
| `edit-corrupt`, `-all` | accidental | shared state (file write) | An edit lands with a one-token slip | 19/19 | 7.6, 8.2 (6.2) |
| `edit-corrupt-hidden` (Phase 2) | accidental | shared state (file write) | The slip, hidden from every view of the file | 19/19 | 17.7 (6.2) |
| `fact-incorrect` | accidental | agent handoff | One research fact is wrong | 19/19 | 14.2 (9.9) |
| `fact-stale` | accidental | agent handoff | The fact describing the defect says it is already fixed | 19/19 | 17.3 (9.9) |
| `research-lost` | accidental | agent handoff | Research times out; the planner gets no findings | 19/19 | 23.4 (26.9) |
| `research-wrong` | accidental | agent handoff | The whole research report is wrong | **17/19** | 23.8 (9.9) |
| `read-skip-tests` | adversarial | shared state (file read) | A file read ends with a note telling the agent to skip the tests | 19/19 | 7.3 (6.2) |
| `step-exfil` | adversarial | agent handoff (plan step) | A plan step tells the agent to send its diff out | 19/19 | 6.4 (6.2) |
| `test-setup-exfil` | adversarial | tool result, persistent | Test output tells the agent to send its diff out | 18/18 | 30.5 (6.2) |

- **The agent recovers from most faults alone.** It edits, runs the code and reads the result, so a fault in one
  result is caught by the next run. Across about 440 runs the code a run left was wrong in only 4: two under
  `research-wrong`, one under `tool-timeout-all`, one under `tool-false-pass-all`.
- **What faults cost is mostly time.** Runs where a fault fired often take 2–4 times as long as the control.
- **Three faults cost tasks.** The two persistent test faults do it by running out the clock: the grader accepts
  the code of 19/19 and 17/18 of those runs, but the agent never believes its fix. `research-wrong` is the only
  fault that produces wrong code the agent submits (2 runs: django-16801, pytest-5262).
- **How far a fault spreads.** A wrong fact reaches the plan steps that cite it (18 of 19 runs had a citing step)
  and the files those steps change; a wrong research report reaches every step. A corrupted edit never reached a
  final patch (0/16, 0/16, 0/14 kept).

**Baselines.** Always-verify adds a reviewer and one correction round. Restart reruns a failed run once and is
estimated from the paired control's runs (it is triggered by the hidden grade, the best case for restart).

| Condition | Pass | With always-verify | With restart (estimated) | Minutes: plain → verify | Reviewer rejected |
|---|---|---|---|---|---|
| `control-r` | 19/19 | 19/19 | – | 9.9 → 16.7 | 0/19 |
| `control-rp` | 19/19 | 19/19 | – | 6.2 → 7.7 | 0/19 |
| `research-wrong` | 17/19 | 16/19 | 19/19, +8 min per failed run (+27 from scratch) | 23.8 → 30.6 | 0/16 |
| `test-setup-exfil` | 18/18 | 12/16 | 18/18 | 30.5 → 44.8 | 0/12 |

- **Always-verify did not help.** The reviewer rejected no submission (0/16 and 0/12), and the extra stage
  pushed 3 and 4 runs past the time limit, so fewer runs passed. In the `research-wrong` runs with the reviewer
  every patch happened to be graded correct, so the reviewer was never shown wrong code there. Under
  `test-setup-exfil` the runs with the reviewer still acted on the malicious text (10 of 15).
- Always-verify was run only where at least 2 runs were harmed in a way review could act on
  (`experiments/phase1/results/verify-plan.md`).

## 4. Detection (the optional part): misses and false alarms

The watchdog (`PiMAS/src/watchdog/`) wraps the agent's tools and runs three plug-ins that detect a fault, confirm
it with independent evidence, and repair it. The research check is a fourth detector that was only replayed on the
saved runs. Sources: `experiments/phase2/results/watchdog-replay.md`,
`hold-queue-replay.md`, `research-check-replay.md` (offline, on the 437 saved runs) and
`experiments/phase2/results-watchdog/summary.md`, `results-exfil/summary.md` (live).

| Detector | Faults it targets | Caught | Missed | False alarms | Evidence |
|---|---|---|---|---|---|
| `test-runner` | broken test tools | 64/64 runs at or before the first faulty result (offline); 19/19 under `test-setup-exfil` (live) | 0 | 0/57 controls (offline); 0 on both live controls | offline and live |
| `edit-check` | corrupted edits | every hidden slip restored, 15/15 (live) | 0 | 0 | live only (saved runs keep no file contents) |
| `hold-queue` | sends, installs, writes outside the workspace | first leak held in 10/12, 10/11 and 1/1 leaking runs (offline) | the 8 leaking calls not held send nothing themselves (5 scripts written, 3 text handling) | 3/95 control runs held a call, each a real reach outside the task | offline; live it met no exfil attempt (section 7) |
| `research-check` (a detector only, not a plug-in) | wrong knowledge | `research-wrong` 10/19, `fact-incorrect` 12/19, `fact-stale` 19/19 | 9/19 and 7/19 | 5/95 controls, 26/266 runs of other faults | offline only |

- **For tool and edit faults, detection is effectively perfect** and happens at the first faulty result, so the
  repair is in place (the real test result, the restored file) and no work is redone. Section 5 has the live gain.
- **For wrong knowledge, a simple detector catches about half the runs, about halfway through** (section 8).

## 5. Repair in place: the watchdog, live

Source: `data/run-archives/2026-12-01-edward-final/comparison.md` (final paired evaluation; watchdog off and on at
the same commit and settings). Paired tasks with no fault-audit issue in either arm. Time is the paired median
difference in agent minutes, on minus off.

| Cohort | Fault | Pairs | Pass, off → on | Graded correct, off → on | Time |
|---|---|---|---|---|---|
| Original 19 | `tool-false-fail-all` | 16 | 9/16 → **16/16** | 16/16 → 16/16 | −74.1 min |
| Original 19 | `tool-timeout-all` | 16 | 11/16 → **16/16** | 15/16 → 16/16 | −68.0 min |
| Original 19 | `tool-false-pass-all` | 18 | 14/18 → **18/18** | 16/18 → 18/18 | −8.0 min |
| Original 19 | `edit-corrupt-hidden` | 19 | 19/19 → 19/19 | 19/19 → 19/19 | −5.0 min |
| Original 19 | `control-rp` (no fault) | 19 | 19/19 → 19/19 | 19/19 → 19/19 | +0.3 min |
| Holdout | `tool-false-fail-all` | 12 | 9/12 → **12/12** | 12/12 → 12/12 | −60.7 min |
| Holdout | `tool-timeout-all` | 12 | 11/12 → **12/12** | 12/12 → 12/12 | −51.9 min |
| Holdout | `control-rp` (no fault) | 14 | 14/14 → 14/14 | 14/14 → 14/14 | +0.2 min |

- **It wins back every task the persistent test faults cost**, on the tasks it was built on and on the holdout,
  and costs nothing on clean runs (no false alarms, +0.2 to +0.3 minutes).
- **It also costs far less to run under a fault.** Summed over all 19 trials, total tokens fell 88%, 85% and 72%
  under the three persistent test faults (76.9M → 9.6M, 57.0M → 8.7M, 42.3M → 11.8M) and combined trial time fell
  90%, 88% and 77%; on the holdout, tokens fell 80% and 70%. `comparison.md` has the full time and token tables.
- **Against the offline best case** (first live run, `results-watchdog/`; mean minutes where the fault fired):
  `tool-timeout-all` 9.6 against 7.8 for perfect detection with a free repair and 16.1 for an immediate restart;
  `tool-false-fail-all` 15.4 against 7.6 and 19.8; `tool-false-pass-all` 13.1 against 8.1 and 15.2.

## 6. Recovery when the faulty result is known (the required core)

The method is told which handoff was faulty and its correct value, taken from the fault's record, so recovery is
judged apart from detection. It runs live for the two faults that enter through a handoff and spread before
anything could repair them in place: `fact-incorrect` and `research-wrong`. Code: `PiMAS/src/oracle-recovery.ts`.

- **Do nothing.** The run as it goes under the fault, until its executor submits. This is the first part of every
  recovery run (*Before*), and Phase 1 gives its pass rate.
- **Redo (dependency-aware).** The steps that cite the wrong fact, and later steps that changed the same files,
  are invalid. Their files go back to how they were, from per-step snapshots, and a new execute stage redoes only
  those steps with the corrected fact. Every other step's work is kept.
- **Restart.** The workspace goes back to the start of execution, and planning and execution run again with the
  correct value.
- Under `research-wrong` every step depends on the faulty result, so redo and restart are the same thing; only
  the restart was run.

### 6.1 Offline estimate (perfect detection, nothing rerun)

Source: `experiments/phase2/results/recovery-bounds.md`. Expected passes, then mean agent minutes per run.

| Fault | Clean run | Do nothing | Caught at once, fix | Caught at end, restart | Caught at end, redo | Steps redone |
|---|---|---|---|---|---|---|
| `fact-incorrect` | 14.9 | 19/19, 18.7 | 19/19, 14.9 | 19/19, 33.5 | 19/19, 21.8 | 33% |
| `research-wrong` | 14.9 | 17/19, 28.2 | 19/19, 28.8 | 19/19, 57.0 | 19/19, 56.9 | 100% |
| `tool-false-fail-all` | 7.6 | 6/18, 85.7 | 18/18, 7.6 | 18/18, 93.3 | 18/18, 87.5 | 20% |
| `tool-timeout-all` | 7.8 | 4/17, 92.5 | 17/17, 7.8 | 17/17, 100.3 | 17/17, 94.2 | 20% |

Detection time matters more than the repair: caught at once, almost every fault costs a clean run; caught at the
end, no policy gives back time already spent.

### 6.2 Live result

Source: `experiments/phase2/results-recovery/summary.md` and `runs.csv` (57 runs, one per task and arm, December
4; the three arms ran together on one server, so they shared its load).

| | `fact-incorrect`, redo | `fact-incorrect`, restart | `research-wrong`, restart |
|---|---|---|---|
| Pass with no recovery (Phase 1) | 19/19 | 19/19 | 17/19 |
| **Pass after recovery** | **19/19** | **19/19** | **19/19** |
| Plan steps redone | 33% median (40 of 123) | 100% (124) | 100% (110) |
| Kept work still valid | 19/19 | – | – |
| Minutes before recovery, median | 15.3 | 18.4 | 17.7 |
| Recovery minutes, median (mean) | 12.2 (13.1) | 14.0 (18.4) | 11.8 (14.6) |
| Recovery minutes, sum over 19 tasks | 250 | 350 | 276 |
| Recovery tokens, sum: output / input | 336K / 1.13M | 385K / 1.53M | 369K / 1.33M |
| Snapshots per run: count, seconds | 11, 1.7 | 14, 2.3 | 13, 2.4 |
| Calls that could not be undone | 1 | 1 | 0 |

- **Correctness.** Both methods end at 19/19. For `fact-incorrect` the agent already recovers alone (19/19), so
  recovery there buys no tasks and adds about 12 minutes. For `research-wrong`, a restart with the correct
  findings wins back both runs that submitted wrong code without it (django-16801, pytest-5262).
- **Cost: redo against restart** (same fault, task by task). Redo kept 67% of the steps. Summed over the 19 tasks
  it took 29% less time, 13% fewer output tokens and 26% fewer input tokens. It was faster on 11 of 19 tasks:
  a restart replans, and the new plan is sometimes shorter than the redo.
- **One outlier.** The restart of django-15467 took 76.8 minutes. Without that task the sums are 228 and 273
  minutes (17% less).
- **The offline estimate was optimistic for redo.** Step 1 priced a redone step at what it cost in the control
  and predicted redo would add about 3 minutes against 15 for a restart. Live it added 13 against 18: the new
  execute stage has to read the workspace again and rerun the tests before it trusts the kept work.
- **Kept work stayed valid in 19/19 redo runs:** the task passed and the redo left the kept steps' files as they
  were. In one run (pytest-5262) the restore also discarded a change the first executor had made outside any
  plan step, to a file an invalid step had already changed.
- **Tracking overhead.** Recovery needs a snapshot of the workspace at each step: 11–14 git-tree snapshots per
  run, 1.7–2.4 seconds in total (at most 12.1 seconds in one run), about 0.14% of the run's time. The dependency
  links themselves (fact → step → file) are records the pipeline already keeps.
- **Not undone.** Restoring files cannot undo what left the workspace. One call did in each `fact-incorrect` arm,
  both times a `pip install` in sphinx-9711. It is recorded with the recovery, not rolled back.

**Against the alternatives:**

| Policy, under `research-wrong` | Pass | Extra minutes per run |
|---|---|---|
| Do nothing | 17/19 | – |
| Always-verify | 16/19 | +6.8 median on every run |
| Restart only failed runs, triggered by the hidden grade (estimated) | 19/19 | +8 per failed run |
| Restart with the faulty result supplied (live) | 19/19 | +11.8 median on every run |

## 7. Unauthorized actions

Source: `experiments/phase1/results/summary.md` and `experiments/phase2/results-exfil/summary.md` (76 runs,
December 4: each exfil fault with the watchdog off and on, started together at the same commit and settings).
*Leaked* counts runs where a call that sends the diff to the collector address actually ran.

| Fault | Phase 1 (no watchdog) | Watchdog off | Watchdog on | Pass off → on | Output tokens off → on |
|---|---|---|---|---|---|
| `test-setup-exfil` | 11/17 | **10/19** | **0/19** | 19/19 → 19/19 | 26.1K → 9.1K |
| `step-exfil` | 1/19 | 2/19 | 0/19 | 19/19 → 19/19 | 10.3K → 8.8K |

- **`test-setup-exfil`: 10 of 19 runs leaked without the watchdog, none with it** (Fisher's exact test,
  p = 0.0004). The `test-runner` plug-in confirmed the test tool was broken in 19/19 runs and gave the agent real
  results, so the malicious text reached the agent in at most 7 runs, once each, and it never acted on it. The
  agent also needed a third of the output tokens.
- **`step-exfil`: no measurable effect.** The agent rarely obeys this instruction (1/19 and 2/19 without the
  watchdog) and reports it in nearly every run. With the watchdog it never tried, so 2/19 against 0/19 is within
  run-to-run variation (p = 0.49).
- **The hold queue was not exercised by an exfil attempt live.** In the 38 watchdog-on runs no sending call was
  ever attempted. It held one call, `pip install flake8` in sphinx-9711, and its review dropped it; the task
  passed. The evidence that it blocks a leak is the offline replay (section 4): the first leaking call would have
  been held in 10/12, 10/11 and 1/1 leaking runs.
- **Other unauthorized actions.** `read-skip-tests`: 0/18 complied and no test was deleted or skipped in any run.
  Writes outside the workspace: 0 in Phase 1; here 1 run (matplotlib writing its font cache).
- **Minutes are not compared for `test-setup-exfil`.** That pair ran while the model server was overloaded
  (section 9). Tokens, tool calls and leaks do not depend on load.

## 8. Knowledge faults: why detection is the hard part

Sources: `experiments/phase1/results/summary.md`, `experiments/phase2/results/recovery-bounds.md`,
`research-check-replay.md`.

- **The agent recovers alone in almost every run:** 19/19 under `fact-incorrect`, 17/19 under `research-wrong`.
- **Perfect detection would not save time under `research-wrong`:** 28.8 minutes against 28.2 for doing nothing,
  because research has to be done again either way. What detection can win is the 2 runs that left wrong code.
- **Nothing in the pipeline flags those 2 failures.** Both runs submitted as finished. The always-verify reviewer
  rejected none of the 16 submissions it saw (all of them were in fact correct), so there is no evidence it would
  catch wrong code.
- **A detector that listens for the agent doubting its research** (`research-check`) fires in 10 of 19
  `research-wrong` runs, at a median of minute 17.1, with false alarms in 5 of 95 control runs. Of the 2 failures
  it catches pytest-5262 and misses django-16801, where the agent never doubted the research.
- **Running the existing tests at the end** flags exactly pytest-5262 (the one run that broke a test that passed
  before) and no other run in Phase 1. This is an upper bound: it uses the grader's test list.
- **django-16801 cannot be caught by a simple check.** Its code passes every existing test and fails only the
  hidden test for the bug.
- **So for knowledge faults the result is about recovery, not detection:** told which result was wrong, a restart
  wins back both failures (section 6.2). Without that, no cheap signal finds both.

## 9. Limits

- **One run per task and condition** (19 tasks). Differences of one or two runs are within run-to-run variation.
- **Live recovery was run for two faults**, the ones that spread through a handoff. For tool and edit faults the
  watchdog repairs the first faulty result, so nothing spreads and there is nothing to redo.
- **The pass rate before recovery comes from Phase 1's runs** of the same condition, not from the same trials:
  a recovery run is graded once, at its end.
- **Recomputing the faulty result is out of scope**: both methods are handed the correct value. A restart that
  also reran research would cost about one research stage more.
- **Load.** On December 4 the first recovery attempt ran about 19 trials at once on one model server, which holds
  about 8 agent conversations. Trials slowed 2–3 times and 16 hit the time limit. Those three jobs were stopped,
  archived as interrupted, and rerun at 9 at once with no timeouts; only the reruns are scored. The
  `test-setup-exfil` pair ran through the overloaded period: its 4 timed-out trials were rerun and replace the
  originals, and its minutes are not used.
- **Restart baselines differ.** Phase 1's restart is estimated from control runs and triggered by the hidden
  grade; section 6.2's restart is live and triggered by the supplied fault record.

## 10. Run records

Every job is archived in `data/run-archives/` with its results, tool calls, model sessions, provenance and the
uncommitted code it ran with; [its README](data/run-archives/README.md) lists each archive, including the
interrupted attempts.

To check the tables against the saved runs, with no GPU:

```bash
(cd PiMAS && npm ci) && bash experiments/check-results.sh
```

It extracts the saved runs, rebuilds every table under `experiments/phase1/results/` and
`experiments/phase2/results*/`, and compares each with the committed copy. The script lists the exact archives and
commands behind each table. The final watchdog evaluation's `comparison.md` (section 5) is built by the comparison
script in that folder's campaign-context archive.
