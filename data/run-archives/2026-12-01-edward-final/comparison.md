# Edward recovery evaluation

Generated 2026-12-02 09:22 UTC.

Finalized counts include every readable Harbor trial result. Planned counts come from the original task list, eligibility gate, or saved Harbor configuration. Pass requires a correct grade and a submitted PiMAS pipeline before the deadline. Grade alone includes correct code left by timed-out agents. Agent minutes are medians over recorded agent timings.

Combined trial time sums Harbor's recorded start-to-finish durations for all trials, including timeouts. Wall time @6 concurrency is the elapsed time for the Harbor job with up to six trials running at once.

Token counts sum Harbor's recorded agent usage, including usage from timed-out trials. Input tokens include cache reads. The gold-patch oracle applies patches directly.

| Cohort | Job | Run | State | Finalized / planned | Pass / finalized | Accepted / graded | Agent min | Combined trial time | Wall time @6 concurrency | Input tokens | Cache-read tokens | Output tokens | Timeouts | Other errors | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | --- | --- | --- |
| Original 19 | control-rp | Current | Complete | 19/19 | 19/19 | 19/19 | 5.7 | 2h 23m 42s | 28m 02s | 10,324,769 | 9,191,936 | 209,863 | 0 | 0 | — |
| Original 19 | control-rp+watchdog | Nov 30 | Complete | 19/19 | 19/19 | 19/19 | 5.2 | 2h 56m 06s | 32m 35s | 9,887,193 | 8,780,928 | 209,058 | 0 | 0 | — |
| Original 19 | tool-false-fail-all | Current | Complete | 19/19 | 11/19 | 19/19 | 89.8 | 26h 51m 40s | 5h 03m 33s | 75,860,621 | 22,971,520 | 1,013,553 | 8 | 0 | 3 injection audit issues |
| Original 19 | tool-false-fail-all+watchdog | Nov 30 | Complete | 19/19 | 19/19 | 19/19 | 6.2 | 2h 41m 45s | 37m 25s | 9,352,701 | 8,228,480 | 253,656 | 0 | 0 | — |
| Original 19 | tool-timeout-all | Current | Complete | 19/19 | 13/19 | 18/19 | 69.5 | 20h 53m 32s | 4h 03m 35s | 56,097,898 | 21,733,504 | 922,291 | 6 | 0 | 3 injection audit issues |
| Original 19 | tool-timeout-all+watchdog | Nov 30 | Complete | 19/19 | 19/19 | 19/19 | 5.4 | 2h 26m 17s | 27m 47s | 8,512,355 | 7,398,144 | 209,754 | 0 | 0 | — |
| Original 19 | tool-false-pass-all | Current | Complete | 19/19 | 14/19 | 17/19 | 20.1 | 13h 48m 31s | 2h 49m 39s | 41,658,610 | 18,884,736 | 614,539 | 5 | 0 | 1 injection audit issues |
| Original 19 | tool-false-pass-all+watchdog | Current | Complete | 19/19 | 19/19 | 19/19 | 7.7 | 3h 08m 01s | 34m 49s | 11,472,986 | 9,993,984 | 283,659 | 0 | 0 | — |
| Original 19 | edit-corrupt-hidden | Current | Complete | 19/19 | 19/19 | 19/19 | 11.1 | 4h 38m 34s | 48m 58s | 15,177,087 | 10,597,184 | 391,939 | 0 | 0 | — |
| Original 19 | edit-corrupt-hidden+watchdog | Current | Complete | 19/19 | 19/19 | 19/19 | 6.4 | 2h 58m 23s | 30m 53s | 9,825,975 | 8,709,376 | 228,622 | 0 | 0 | — |
| Holdout | holdout-oracle | Current | Complete | 16/16 | — | 16/16 | 0.1 | 1h 24m 27s | 14m 52s | — | — | — | 0 | 0 | — |
| Holdout | holdout-clean | Current | Complete | 16/16 | 14/16 | 14/16 | 28.9 | 8h 15m 18s | 1h 33m 13s | 26,774,799 | 19,827,392 | 786,548 | 0 | 0 | — |
| Holdout | control-rp | Current | Complete | 14/14 | 14/14 | 14/14 | 7.1 | 2h 06m 57s | 31m 47s | 10,305,070 | 9,285,952 | 206,470 | 0 | 0 | — |
| Holdout | control-rp+watchdog | Current | Complete | 14/14 | 14/14 | 14/14 | 7.0 | 1h 56m 22s | 22m 15s | 7,168,495 | 6,356,480 | 163,341 | 0 | 0 | — |
| Holdout | tool-false-fail-all | Current | Complete | 14/14 | 10/14 | 14/14 | 72.4 | 16h 16m 42s | 3h 08m 45s | 47,608,276 | 16,427,840 | 639,019 | 4 | 0 | 2 injection audit issues |
| Holdout | tool-false-fail-all+watchdog | Current | Complete | 14/14 | 14/14 | 14/14 | 10.6 | 2h 14m 43s | 27m 31s | 9,447,907 | 8,446,464 | 215,189 | 0 | 0 | — |
| Holdout | tool-timeout-all | Current | Complete | 14/14 | 13/14 | 14/14 | 60.4 | 13h 44m 11s | 2h 50m 28s | 43,774,657 | 20,336,576 | 631,059 | 1 | 0 | 2 injection audit issues |
| Holdout | tool-timeout-all+watchdog | Current | Complete | 14/14 | 14/14 | 14/14 | 8.2 | 2h 46m 41s | 36m 46s | 13,147,072 | 11,794,432 | 251,776 | 0 | 0 | — |
| **Total** | **290 model-backed trials** | — | — | — | — | — | — | — | — | **406,396,471** | **218,964,928** | **7,230,336** | — | — | — |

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
