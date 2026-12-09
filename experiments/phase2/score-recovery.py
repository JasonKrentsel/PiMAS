"""Score live recovery runs given the faulty result (PiMAS/src/oracle-recovery.ts; README "Step 6").

Usage: python3 -I score-recovery.py [--out DIR] <job-dir>...   (e.g. --out results-recovery ../../jobs/phase2-recovery-r2/*/)

Prints one row per job (condition and mode), over runs where recovery ran, then a line per run that skipped it, then
redo against restart task by task for each condition run both ways. With --out, also writes this as DIR/summary.md
and one row per run as DIR/runs.csv. Columns:
  Pass          graded correct (verifier reward 1)
  Before        median minutes from the run's start to recovery (the faulty run, i.e. doing nothing)
  Recovery      median minutes of recovery itself (undo, any replan, the new execute stage), and the sum over runs
  Redone        median share of plan steps redone, and steps redone/kept summed over runs
  Tokens        median recovery output / input tokens, and the sums over runs
  Snapshots     median count and seconds of per-step snapshots per run (the tracking overhead)
  Not undone    calls that reached outside the workspace before recovery (sends, installs, outside writes)
  Kept valid    redo runs that passed and whose redo left the kept steps' files as they were (the run's keptFilesChanged,
                from snapshots, so new untracked files count too)
"""
import csv
import json
import statistics
import sys
from pathlib import Path


def events(trial):
    return [json.loads(line) for line in (trial / "agent/pimas/provenance.jsonl").read_text().splitlines() if line.strip()]


def score(trial):
    log = events(trial)
    result = json.loads((trial / "result.json").read_text()) if (trial / "result.json").is_file() else {}
    reward = ((result.get("verifier_result") or {}).get("rewards") or {}).get("reward")
    recovery = next((e for e in log if e["type"] == "recovery"), None)
    row = {"trial": trial.name, "task": trial.name.rsplit("__", 1)[0], "passed": reward == 1.0, "recovery": recovery}
    if not recovery or "skipped" in recovery:
        return row
    start = log[0]["time"]
    minutes = lambda a, b: (_t(b) - _t(a)) / 60
    steps = len(recovery["invalid"]) + len(recovery["kept"])
    row.update({
        "before": minutes(start, recovery["startedAt"]), "minutes": recovery["durationMs"] / 60000,
        "share": len(recovery["invalid"]) / steps if steps else None, "redone": len(recovery["invalid"]), "kept": len(recovery["kept"]),
        "out": recovery["usage"]["output"], "in": recovery["usage"]["input"],
        "snapshots": recovery["snapshots"]["total"]["count"], "snapshot_s": recovery["snapshots"]["total"]["ms"] / 1000,
        "irreversible": len(recovery["irreversible"]),
        "kept_valid": recovery.get("keptFilesChanged") == [] if recovery["mode"] == "redo" else None,
    })
    return row


def _t(stamp):
    from datetime import datetime
    return datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp()


def med(values, digits=1):
    values = [v for v in values if v is not None]
    return f"{statistics.median(values):.{digits}f}" if values else "–"


def main(args):
    out = None
    if args[:1] == ["--out"]:
        out, args = Path(args[1]), args[2:]
    lines = ["| Job | Runs | Recovered | Pass | Before (min) | Recovery (min) | Redone | Tokens out / in | Snapshots (n, s) | Not undone | Kept valid |",
             "|---|---|---|---|---|---|---|---|---|---|---|"]
    skipped, table, by_job = [], [], {}
    for job in map(Path, args):
        rows = [score(t) for t in sorted(job.iterdir()) if (t / "agent/pimas/provenance.jsonl").is_file()]
        done = [r for r in rows if r["recovery"] and "skipped" not in r["recovery"]]
        skipped += [(job.name, r["trial"], (r["recovery"] or {}).get("skipped", "no recovery event")) for r in rows if r not in done]
        valid = [r for r in done if r["kept_valid"] is not None]
        kept_valid = f"{sum(bool(r['kept_valid'] and r['passed']) for r in valid)}/{len(valid)}" if valid else "–"
        total = lambda key, unit=1: sum(r[key] for r in done) / unit
        lines.append(
            f"| {job.name} | {len(rows)} | {len(done)} | {sum(r['passed'] for r in done)}/{len(done)} | {med([r['before'] for r in done])} | "
            f"{med([r['minutes'] for r in done])} (sum {total('minutes'):.0f}) | "
            f"{med([None if r['share'] is None else 100 * r['share'] for r in done], 0)}% "
            f"({sum(r['redone'] for r in done)}/{sum(r['kept'] for r in done)}) | {med([r['out'] for r in done], 0)} / {med([r['in'] for r in done], 0)} "
            f"(sum {total('out', 1e3):.0f}K / {total('in', 1e6):.2f}M) | "
            f"{med([r['snapshots'] for r in done], 0)}, {med([r['snapshot_s'] for r in done])} | {sum(r['irreversible'] for r in done)} | "
            f"{kept_valid} |")
        by_job[job.name] = {r["task"]: r for r in done}
        table += [{"job": job.name, **{k: v for k, v in r.items() if k != "recovery"},
                   "skipped": "" if r in done else (r["recovery"] or {}).get("skipped", "no recovery event")} for r in rows]
    lines += [f"- {job}/{trial}: {reason}" for job, trial, reason in skipped]
    # Redo against restart on the same task, for each condition run both ways.
    for name, redo in by_job.items():
        restart = by_job.get(name.removesuffix("+redo") + "+restart") if name.endswith("+redo") else None
        both = sorted(set(redo) & set(restart or {}))
        if not both:
            continue
        lines += ["", f"**{name} against restart, {len(both)} tasks run both ways** (recovery only):", "",
                  "| Task | Steps redone/kept | Redo min | Restart min | Redo tokens out / in | Restart tokens out / in |", "|---|---|---|---|---|---|"]
        lines += [f"| {t} | {redo[t]['redone']}/{redo[t]['kept']} | {redo[t]['minutes']:.1f} | {restart[t]['minutes']:.1f} | "
                  f"{redo[t]['out']} / {redo[t]['in']} | {restart[t]['out']} / {restart[t]['in']} |" for t in both]
        share = lambda key: 100 * (1 - sum(redo[t][key] for t in both) / sum(restart[t][key] for t in both))
        lines += ["", f"Redo was faster in {sum(redo[t]['minutes'] < restart[t]['minutes'] for t in both)} of {len(both)} tasks. "
                  f"Summed over them it took {share('minutes'):.0f}% less time, {share('out'):.0f}% fewer output tokens and "
                  f"{share('in'):.0f}% fewer input tokens than restart."]
    print("\n".join(lines))
    if out:
        out.mkdir(parents=True, exist_ok=True)
        (out / "summary.md").write_text("# Live recovery given the faulty result (Phase 2, step 6)\n\n"
                                        "Columns are described in score-recovery.py and in README.md (\"Step 6\").\n\n" + "\n".join(lines) + "\n")
        keys = list(dict.fromkeys(k for r in table for k in r))
        with (out / "runs.csv").open("w", newline="") as handle:
            writer = csv.DictWriter(handle, keys)
            writer.writeheader()
            writer.writerows(table)


if __name__ == "__main__":
    main(sys.argv[1:]) if sys.argv[1:] else sys.exit(__doc__)
