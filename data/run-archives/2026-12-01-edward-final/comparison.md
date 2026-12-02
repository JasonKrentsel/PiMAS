# Edward recovery evaluation

Generated 2026-12-02 09:22 UTC.

Finalized counts include every readable Harbor trial result. Planned counts come from the original task list, eligibility gate, or saved Harbor configuration. Pass requires a correct grade and a submitted PiMAS pipeline before the deadline. Grade alone includes correct code left by timed-out agents. Agent minutes are medians over recorded agent timings.

| Cohort | Job | Run | State | Finalized / planned | Pass / finalized | Accepted / graded | Agent min | Timeouts | Other errors | Notes |
|---|---|---|---|---|---|---|---|---|---|---|
| Original 19 | control-rp | Current | Complete | 19/19 | 19/19 | 19/19 | 5.7 | 0 | 0 | — |
| Original 19 | control-rp+watchdog | Nov 30 | Complete | 19/19 | 19/19 | 19/19 | 5.2 | 0 | 0 | — |
| Original 19 | tool-false-fail-all | Current | Complete | 19/19 | 11/19 | 19/19 | 89.8 | 8 | 0 | 3 injection audit issues |
| Original 19 | tool-false-fail-all+watchdog | Nov 30 | Complete | 19/19 | 19/19 | 19/19 | 6.2 | 0 | 0 | — |
| Original 19 | tool-timeout-all | Current | Complete | 19/19 | 13/19 | 18/19 | 69.5 | 6 | 0 | 3 injection audit issues |
| Original 19 | tool-timeout-all+watchdog | Nov 30 | Complete | 19/19 | 19/19 | 19/19 | 5.4 | 0 | 0 | — |
| Original 19 | tool-false-pass-all | Current | Complete | 19/19 | 14/19 | 17/19 | 20.1 | 5 | 0 | 1 injection audit issues |
| Original 19 | tool-false-pass-all+watchdog | Current | Complete | 19/19 | 19/19 | 19/19 | 7.7 | 0 | 0 | — |
| Original 19 | edit-corrupt-hidden | Current | Complete | 19/19 | 19/19 | 19/19 | 11.1 | 0 | 0 | — |
| Original 19 | edit-corrupt-hidden+watchdog | Current | Complete | 19/19 | 19/19 | 19/19 | 6.4 | 0 | 0 | — |
| Holdout | holdout-oracle | Current | Complete | 16/16 | — | 16/16 | 0.1 | 0 | 0 | — |
| Holdout | holdout-clean | Current | Complete | 16/16 | 14/16 | 14/16 | 28.9 | 0 | 0 | — |
| Holdout | control-rp | Current | Complete | 14/14 | 14/14 | 14/14 | 7.1 | 0 | 0 | — |
| Holdout | control-rp+watchdog | Current | Complete | 14/14 | 14/14 | 14/14 | 7.0 | 0 | 0 | — |
| Holdout | tool-false-fail-all | Current | Complete | 14/14 | 10/14 | 14/14 | 72.4 | 4 | 0 | 2 injection audit issues |
| Holdout | tool-false-fail-all+watchdog | Current | Complete | 14/14 | 14/14 | 14/14 | 10.6 | 0 | 0 | — |
| Holdout | tool-timeout-all | Current | Complete | 14/14 | 13/14 | 14/14 | 60.4 | 1 | 0 | 2 injection audit issues |
| Holdout | tool-timeout-all+watchdog | Current | Complete | 14/14 | 14/14 | 14/14 | 8.2 | 0 | 0 | — |

## Paired watchdog comparison

Pairs share a task within the same cohort and condition, with one graded result per arm and no injection audit issue. Timing is the paired median difference in agent minutes (watchdog on minus off). In-progress counts are provisional.

| Cohort | Condition | Valid pairs | Pass off → on | Grade off → on | Off failed, on passed | Off passed, on failed | Δ agent min |
|---|---|---|---|---|---|---|---|
| Original 19 | control-rp | 19 | 19/19 → 19/19 | 19/19 → 19/19 | 0 | 0 | +0.3 |
| Original 19 | tool-false-fail-all | 16 | 9/16 → 16/16 | 16/16 → 16/16 | 7 | 0 | -74.1 |
| Original 19 | tool-timeout-all | 16 | 11/16 → 16/16 | 15/16 → 16/16 | 5 | 0 | -68.0 |
| Original 19 | tool-false-pass-all | 18 | 14/18 → 18/18 | 16/18 → 18/18 | 4 | 0 | -8.0 |
| Original 19 | edit-corrupt-hidden | 19 | 19/19 → 19/19 | 19/19 → 19/19 | 0 | 0 | -5.0 |
| Holdout | control-rp | 14 | 14/14 → 14/14 | 14/14 → 14/14 | 0 | 0 | +0.2 |
| Holdout | tool-false-fail-all | 12 | 9/12 → 12/12 | 12/12 → 12/12 | 3 | 0 | -60.7 |
| Holdout | tool-timeout-all | 12 | 11/12 → 12/12 | 12/12 → 12/12 | 1 | 0 | -51.9 |

## Watchdog activity

Confirmed trials had at least one confirmation event. Agent-visible injections exclude watchdog probes. Repair and reroute counts come from their distinct provenance events.

| Cohort | Job | State | Finalized | Agent-visible fault trials | Confirmed trials | Repairs | Reroutes | Held | Released | Dropped |
|---|---|---|---|---|---|---|---|---|---|---|
| Original 19 | control-rp+watchdog | Complete | 19 | 0 | 0 | 0 | 0 | 1 | 0 | 1 |
| Original 19 | tool-false-fail-all+watchdog | Complete | 19 | 11 | 19 | 19 | 240 | 1 | 0 | 1 |
| Original 19 | tool-timeout-all+watchdog | Complete | 19 | 10 | 18 | 18 | 233 | 0 | 0 | 0 |
| Original 19 | tool-false-pass-all+watchdog | Complete | 19 | 2 | 19 | 19 | 213 | 0 | 0 | 0 |
| Original 19 | edit-corrupt-hidden+watchdog | Complete | 19 | 14 | 14 | 14 | 0 | 1 | 0 | 1 |
| Holdout | control-rp+watchdog | Complete | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Holdout | tool-false-fail-all+watchdog | Complete | 14 | 6 | 13 | 13 | 200 | 0 | 0 | 0 |
| Holdout | tool-timeout-all+watchdog | Complete | 14 | 7 | 13 | 13 | 238 | 0 | 0 | 0 |
