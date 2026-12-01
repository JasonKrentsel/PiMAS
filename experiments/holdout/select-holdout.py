#!/usr/bin/env python3
"""Draw the hold-out tasks: new SWE-bench Verified "<15 min fix" tasks never used in development.

Usage: python3 -I select-holdout.py <pool.json> <pilot-32.txt> <out.txt>

The pool is the 194 Verified tasks marked "<15 min fix" (instance id and repository), the same pool the pilot was
drawn from. Every pilot task is excluded, so none of the 19 development tasks, or the 13 pilot tasks dropped from
them, can be drawn. Quotas are half the pilot's, per repository; the seed is fixed so the draw can be repeated.
"""
import json
import random
import sys

SEED = 20261127
QUOTAS = {
    "django/django": 6, "sympy/sympy": 2, "sphinx-doc/sphinx": 2, "matplotlib/matplotlib": 2,
    "scikit-learn/scikit-learn": 2, "pytest-dev/pytest": 1, "astropy/astropy": 1,
}


def main() -> None:
    pool_file, pilot_file, out_file = sys.argv[1:4]
    pool = json.load(open(pool_file))
    if len(pool) != 194:
        sys.exit(f"Expected the 194-task pool, got {len(pool)}")
    used = {line.strip() for line in open(pilot_file) if line.strip()}
    rng = random.Random(SEED)
    chosen = []
    for repo, count in QUOTAS.items():
        candidates = sorted(task["id"] for task in pool if task["repo"] == repo and task["id"] not in used)
        if len(candidates) < count:
            sys.exit(f"{repo}: only {len(candidates)} unused tasks for a quota of {count}")
        chosen += sorted(rng.sample(candidates, count))
    with open(out_file, "w") as out:
        out.write("\n".join(chosen) + "\n")
    print(f"{len(chosen)} tasks, seed {SEED}, none in {pilot_file}:")
    print("\n".join(chosen))


if __name__ == "__main__":
    main()
