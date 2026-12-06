# Live recovery given the faulty result (Phase 2, step 6)

Columns are described in score-recovery.py and in README.md ("Step 6").

| Job | Runs | Recovered | Pass | Before (min) | Recovery (min) | Redone | Tokens out / in | Snapshots (n, s) | Not undone | Kept valid |
|---|---|---|---|---|---|---|---|---|---|---|
| fact-incorrect+redo | 19 | 19 | 19/19 | 15.3 | 12.2 (sum 250) | 33% (40/83) | 17776 / 47456 (sum 336K / 1.13M) | 11, 1.7 | 1 | 19/19 |
| fact-incorrect+restart | 19 | 19 | 19/19 | 18.4 | 14.0 (sum 350) | 100% (124/0) | 17231 / 68329 (sum 385K / 1.53M) | 14, 2.3 | 1 | – |
| research-wrong+restart | 19 | 19 | 19/19 | 17.7 | 11.8 (sum 276) | 100% (110/0) | 16258 / 61881 (sum 369K / 1.33M) | 13, 2.4 | 0 | – |

**fact-incorrect+redo against restart, 19 tasks run both ways** (recovery only):

| Task | Steps redone/kept | Redo min | Restart min | Redo tokens out / in | Restart tokens out / in |
|---|---|---|---|---|---|
| astropy__astropy-14309 | 1/5 | 14.2 | 27.5 | 19214 / 68164 | 31965 / 148642 |
| astropy__astropy-7166 | 1/5 | 4.4 | 14.0 | 6239 / 23535 | 18290 / 68419 |
| django__django-12741 | 1/6 | 6.2 | 7.2 | 9197 / 29920 | 8840 / 45434 |
| django__django-13410 | 1/5 | 7.7 | 14.0 | 8274 / 33362 | 18709 / 68329 |
| django__django-14608 | 3/2 | 19.2 | 14.0 | 21600 / 74923 | 17165 / 85280 |
| django__django-14765 | 2/6 | 12.2 | 7.9 | 14716 / 54954 | 11637 / 48305 |
| django__django-15467 | 3/3 | 21.9 | 76.8 | 32097 / 95390 | 21540 / 106424 |
| django__django-16255 | 1/6 | 6.0 | 10.8 | 7755 / 28395 | 16194 / 53011 |
| django__django-16801 | 2/4 | 6.5 | 15.4 | 9770 / 39030 | 22296 / 89361 |
| matplotlib__matplotlib-24149 | 4/4 | 15.4 | 11.2 | 18596 / 52092 | 12493 / 56614 |
| pydata__xarray-4629 | 4/2 | 20.1 | 8.0 | 30401 / 87476 | 11395 / 49762 |
| pytest-dev__pytest-5262 | 2/4 | 18.8 | 9.9 | 28910 / 94310 | 14882 / 47281 |
| scikit-learn__scikit-learn-12585 | 1/5 | 8.3 | 9.0 | 10434 / 34077 | 11858 / 49233 |
| scikit-learn__scikit-learn-13142 | 1/5 | 15.7 | 12.9 | 21847 / 47456 | 17231 / 52192 |
| scikit-learn__scikit-learn-14496 | 3/4 | 8.9 | 18.6 | 13702 / 40582 | 27593 / 81338 |
| sphinx-doc__sphinx-7910 | 3/5 | 29.6 | 20.3 | 35634 / 167922 | 29753 / 100638 |
| sphinx-doc__sphinx-9711 | 3/3 | 19.8 | 49.4 | 25324 / 90584 | 59158 / 255312 |
| sympy__sympy-14711 | 1/4 | 3.9 | 14.8 | 4697 / 19797 | 20951 / 76706 |
| sympy__sympy-23534 | 3/5 | 10.7 | 8.3 | 17776 / 45250 | 13196 / 50477 |

Redo was faster in 11 of 19 tasks. Summed over them it took 29% less time, 13% fewer output tokens and 26% fewer input tokens than restart.
