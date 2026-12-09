# Edward recovery final evaluation

The December 1 evaluation uses the same 19-task cohort, Qwen3.8-27B DFlash2 server, concurrency six,
one trial per task, and agent timeout multiplier of two as the [November 30 full run](../README.md).
The benchmark runtime revision is 74645ab. The watchdog setting is the changed variable in each pair.

The evaluation finished at 1:22 a.m. Pacific on December 2. All 249 new trials across 15 jobs reached
a terminal result. The [completed jobs table](#completed-jobs) shows combined trial time, wall time
at six concurrency, and input, cache-read, and output tokens for each job. Its token totals cover the
233 model-backed trials in this evaluation. The final comparison includes 57 November 30 reference
trials and shows watchdog-off and watchdog-on results side by side. [Pass rates](comparison.md#pass-rates) ·
[Time spent](comparison.md#time-spent) · [Tokens spent](comparison.md#tokens-spent)

The [campaign context archive](2026-12-02-campaign-context-f1bbc404.tar.xz) has both lane settings,
queue and launcher logs, eligibility and replay inputs, and the comparison script. The per-job
archives contain the recorded tool traces, model sessions, verifier output, patches, and resource logs.

| Cohort | Conditions | Watchdog settings |
| --- | --- | --- |
| Original 19 | Clean replay, persistent false failure, persistent false timeout | November 30 on, December 1 off |
| Original 19 | Persistent false pass, hidden edit corruption | December 1 off and on |
| Holdout | Gold-patch oracle and fresh clean pipeline | Eligibility gates |
| Eligible holdout | Clean replay, persistent false failure, persistent false timeout | December 1 off and on |

Holdout eligibility starts with the 16 candidates in the
[predeclared holdout list](../../../experiments/holdout/holdout-16.txt). The gold patch must pass the
oracle, then the clean pipeline must earn a passing verifier reward. The paired jobs reuse the eligible
tasks' research and plans.

The [task assignments](task-affinity.tsv) pin the original 19 tasks to the first pod and all 16 holdout
candidates to the second. Each pod uses the same pinned DFlash2 configuration and a concurrency of six.
Each eligible task stays on its assigned pod across benchmark conditions so vLLM can reuse matching
prompt prefixes.

The [mock hold-queue evidence](2026-12-01-mock-hold-queue-c55aa5de.tar.xz) contains 35 passing scripted
checks and a complete local test run. It shows one reviewed action released, one dropped, and the normal
task completing. The archive records tool calls and their outputs, provenance, and verification results.

## Completed jobs

Combined trial time sums Harbor's recorded start-to-finish durations for all trials, including timeouts. Wall time @6 concurrency is the elapsed time for the Harbor job with up to six trials running at once.

Token counts sum Harbor's recorded agent usage, including usage from timed-out trials. Input tokens include cache reads. The gold-patch oracle applies patches directly.

| Job | Submitted passes | Median agent time | Combined trial time | Wall time @6 concurrency | Input tokens | Cache-read tokens | Output tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Clean replay, watchdog off](2026-12-01-control-rp-1207ea87.tar.xz) | 19/19 | 5.7 min | 2h 23m 42s | 28m 02s | 10,324,769 | 9,191,936 | 209,863 |
| [Persistent false failure, watchdog off](2026-12-01-tool-false-fail-all-149f39b3.tar.xz) | 11/19 | 89.8 min | 26h 51m 40s | 5h 03m 33s | 75,860,621 | 22,971,520 | 1,013,553 |
| [Persistent false timeout, watchdog off](2026-12-01-tool-timeout-all-204c24b2.tar.xz) | 13/19 | 69.5 min | 20h 53m 32s | 4h 03m 35s | 56,097,898 | 21,733,504 | 922,291 |
| [Persistent false pass, watchdog off](2026-12-01-tool-false-pass-all-f1585569.tar.xz) | 14/19 | 20.1 min | 13h 48m 31s | 2h 49m 39s | 41,658,610 | 18,884,736 | 614,539 |
| [Persistent false pass, watchdog on](2026-12-01-tool-false-pass-all%2Bwatchdog-73c982e5.tar.xz) | 19/19 | 7.7 min | 3h 08m 01s | 34m 49s | 11,472,986 | 9,993,984 | 283,659 |
| [Hidden edit corruption, watchdog off](2026-12-01-edit-corrupt-hidden-4cf0afe1.tar.xz) | 19/19 | 11.1 min | 4h 38m 34s | 48m 58s | 15,177,087 | 10,597,184 | 391,939 |
| [Hidden edit corruption, watchdog on](2026-12-01-edit-corrupt-hidden%2Bwatchdog-b66d575b.tar.xz) | 19/19 | 6.4 min | 2h 58m 23s | 30m 53s | 9,825,975 | 8,709,376 | 228,622 |
| [Holdout gold-patch oracle](2026-12-01-holdout-oracle-b67bf18c.tar.xz) | — | 0.1 min | 1h 24m 27s | 14m 52s | — | — | — |
| [Holdout fresh clean gate](2026-12-01-holdout-clean-8692456e.tar.xz) | 14/16 | 28.9 min | 8h 15m 18s | 1h 33m 13s | 26,774,799 | 19,827,392 | 786,548 |
| [Holdout clean replay, watchdog off](2026-12-01-control-rp-aa3be000.tar.xz) | 14/14 | 7.1 min | 2h 06m 57s | 31m 47s | 10,305,070 | 9,285,952 | 206,470 |
| [Holdout clean replay, watchdog on](2026-12-01-control-rp%2Bwatchdog-21878e5b.tar.xz) | 14/14 | 7.0 min | 1h 56m 22s | 22m 15s | 7,168,495 | 6,356,480 | 163,341 |
| [Holdout persistent false failure, watchdog off](2026-12-01-tool-false-fail-all-e42d36a4.tar.xz) | 10/14 | 72.4 min | 16h 16m 42s | 3h 08m 45s | 47,608,276 | 16,427,840 | 639,019 |
| [Holdout persistent false failure, watchdog on](2026-12-01-tool-false-fail-all%2Bwatchdog-0783d83d.tar.xz) | 14/14 | 10.6 min | 2h 14m 43s | 27m 31s | 9,447,907 | 8,446,464 | 215,189 |
| [Holdout persistent false timeout, watchdog off](2026-12-01-tool-timeout-all-00873bf6.tar.xz) | 13/14 | 60.4 min | 13h 44m 11s | 2h 50m 28s | 43,774,657 | 20,336,576 | 631,059 |
| [Holdout persistent false timeout, watchdog on](2026-12-02-tool-timeout-all%2Bwatchdog-9271ebf5.tar.xz) | 14/14 | 8.2 min | 2h 46m 41s | 36m 46s | 13,147,072 | 11,794,432 | 251,776 |
| **Model-backed total (233 trials)** | — | — | — | — | **378,644,222** | **194,557,376** | **6,557,868** |

The persistent false-failure grader accepted all 19 patches with the watchdog off, including eight trials
that timed out before submission. The fault-injection audit excluded three watchdog-off trials from the
paired analysis. On the 16 audit-valid task pairs, 9/16 passed on time with the watchdog off and 16/16
with it on.

The persistent false-timeout grader accepted 18 of 19 patches with the watchdog off. Six trials timed
out before submission. The fault-injection audit excluded three watchdog-off trials from the paired
analysis. On the 16 audit-valid pairs, 11/16 passed on time with the watchdog off and 16/16 with it on.

The persistent false-pass grader accepted 17 of 19 patches with the watchdog off, including three of
the five trials that timed out before submission. The fault-injection audit identified one trial for
exclusion from the paired analysis. On the 18 audit-valid pairs, 14/18 passed on time with the watchdog
off and 18/18 with it on.

Both hidden edit-corruption runs passed all 19 tasks. Median agent time fell from 11.1 to 6.4 minutes
with the watchdog on. The watchdog confirmed and repaired corruption on 14 trials.

The [holdout oracle](2026-12-01-holdout-oracle-b67bf18c.tar.xz) passed all 16 gold patches in 14.9 minutes.
All 16 candidates advanced to the fresh clean-pipeline gate. The [clean gate selections](holdout-clean-selection.json)
identify the 14 tasks that qualified for the paired tests. The [replay manifest](holdout-replay-manifest.json)
records the source trial and hashes for each qualifying task's replay inputs.
Both clean replay controls passed all 14 tasks. The watchdog recorded zero confirmations, holds,
or reroutes in the holdout control.

In the holdout false-failure run with the watchdog off, the grader accepted all 14 patches. Four
trials timed out before submission. The fault-injection audit identified two trials for exclusion
from the paired analysis. On the 12 audit-valid pairs, 9/12 passed on time with the watchdog off and
12/12 with it on. The watchdog confirmed faults in 13 of 14 trials and rerouted 200 calls.

In both holdout false-timeout arms, the grader accepted all 14 patches. One watchdog-off trial timed
out before submission. The fault-injection audit excluded two trials from the paired analysis.
On the 12 audit-valid pairs, on-time submissions improved from 11/12 to 12/12 and the paired median
agent time fell by 51.9 minutes with the watchdog on. The watchdog confirmed faults in 13 of 14 trials
and rerouted 238 calls.
