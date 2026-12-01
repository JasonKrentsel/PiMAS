"""Archive Harbor results and traces without copying the trial environments."""

import argparse
from datetime import datetime, timezone
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import tarfile
import tempfile
from uuid import uuid4
import zlib


EVIDENCE = (
    "config.json",
    "result.json",
    "lock.json",
    "job.log",
    "*/config.json",
    "*/result.json",
    "*/lock.json",
    "*/trial.log",
    "*/exception.txt",
    "*/artifacts/manifest.json",
    "*/agent/*.json",
    "*/agent/*.jsonl",
    "*/agent/*.log",
    "*/agent/*.txt",
    "*/agent/pimas/*.json",
    "*/agent/pimas/*.jsonl",
    "*/agent/pimas/*.log",
    "*/agent/pimas/*.txt",
    "*/agent/pimas/instruction.md",
    "*/agent/pimas/config/*.json",
    "*/agent/pimas/config/*.md",
    "*/agent/pimas/config/prompts/*.md",
    "*/agent/pimas/sessions/*.jsonl",
    "*/agent/pimas/patches/*.diff",
    "*/agent/pimas/filesystem/*.tsv",
    "*/agent/pimas/filesystem/*.tsv.gz",
    "*/verifier/*.json",
    "*/verifier/*.log",
    "*/verifier/*.txt",
)
CONTEXT_SUFFIXES = {".csv", ".json", ".jsonl", ".log", ".md", ".sh", ".tsv", ".txt"}


def collect_evidence(job, companions, tasks):
    files = {
        path.relative_to(job).as_posix(): path
        for pattern in EVIDENCE
        for path in job.glob(pattern)
        if path.is_file() and path.resolve() == path
    }
    for path in companions:
        name = f"_run/{path.name}"
        if not path.is_file() or path.is_symlink() or path.suffix not in CONTEXT_SUFFIXES:
            raise ValueError(f"Expected a regular text report or log: {path}")
        if name in files or name == "_run/archive.json":
            raise ValueError(f"Conflicting archive filename: {name}")
        files[name] = path
    if tasks:
        if "_run/tasks.txt" in files:
            raise ValueError("Conflicting archive filename: _run/tasks.txt")
        files["_run/tasks.txt"] = tasks
    return files


def add_file(archive, name, data):
    item = tarfile.TarInfo(name)
    item.size = len(data)
    archive.addfile(item, io.BytesIO(data))


def write_archive(args):
    job = args.job.resolve()
    files = collect_evidence(job, args.include, args.tasks)
    if not files:
        raise ValueError(f"No run evidence found for {job}")

    result = {}
    if "result.json" in files:
        try:
            recorded = json.loads(files["result.json"].read_bytes())
            if isinstance(recorded, dict):
                result = recorded
        except ValueError:
            pass  # Retain an interrupted job's partial result verbatim.

    secrets = [os.environ.get("VLLM_API_KEY", "").encode()]
    secrets += [path.read_bytes().strip() for path in args.secret_file]
    secrets = sorted({value for value in secrets if value}, key=len, reverse=True)

    now = datetime.now(timezone.utc)
    date = now.date().isoformat()
    started_at = result.get("started_at")
    if isinstance(started_at, str) and re.match(r"^\d{4}-\d{2}-\d{2}T", started_at, re.ASCII):
        date = started_at[:10]
    job_id = result.get("id")
    suffix = uuid4().hex[:8]
    if isinstance(job_id, str) and re.fullmatch(r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}", job_id):
        suffix = job_id[:8]
    else:
        job_id = None
    label = re.sub(r"[^a-zA-Z0-9.+_-]+", "-", args.label or job.name).strip(".-")
    stem = f"{date}-{label}-{suffix}"
    args.output.mkdir(parents=True, exist_ok=True)
    target = args.output / f"{stem}.tar.xz"
    manifest = {
        "job_id": job_id,
        "job_name": job.name,
        "archived_at": now.isoformat(),
        "code_revision": args.revision,
        "harbor_exit": args.harbor_exit,
        "redacted_files": [],
        "unreadable_gzip_files": [],
        "files_sha256": {},
    }

    with tempfile.NamedTemporaryFile(dir=args.output, suffix=".partial", delete=False) as handle:
        temp = Path(handle.name)
    try:
        with tarfile.open(temp, "w:xz", preset=3) as archive:
            for name, path in sorted(files.items()):
                data = path.read_bytes()
                compressed_inventory = name.endswith(".tsv.gz")
                plain = data
                if compressed_inventory:
                    try:
                        plain = gzip.decompress(data)
                    except (OSError, EOFError, zlib.error):
                        manifest["unreadable_gzip_files"].append(name)
                        compressed_inventory = False
                cleaned = plain
                for value in secrets:
                    cleaned = cleaned.replace(value, b"<redacted>")
                if cleaned != plain:
                    manifest["redacted_files"].append(name)
                    data = gzip.compress(cleaned, mtime=0) if compressed_inventory else cleaned
                manifest["files_sha256"][name] = hashlib.sha256(data).hexdigest()
                add_file(archive, f"{job.name}/{name}", data)
            record = json.dumps(manifest, indent=2).encode() + b"\n"
            add_file(archive, f"{job.name}/_run/archive.json", record)

        # Publish once the tar is complete, preserving earlier archives of resumed jobs.
        try:
            os.link(temp, target)
        except FileExistsError:
            target = args.output / f"{stem}-{uuid4().hex[:8]}.tar.xz"
            os.link(temp, target)
    finally:
        temp.unlink()
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path, help="Harbor job directory")
    parser.add_argument("output", type=Path, help="Directory for the run archive")
    parser.add_argument("--include", action="append", default=[], type=Path, help="Attach a text run log or report")
    parser.add_argument("--tasks", type=Path, help="Save the task list as _run/tasks.txt")
    parser.add_argument("--secret-file", action="append", default=[], type=Path, help="Redact this credential value")
    parser.add_argument("--label", help="Override the job name in the archive filename")
    parser.add_argument("--revision", help="Git revision used for the run")
    parser.add_argument("--harbor-exit", type=int, help="Exit status of the Harbor process")
    args = parser.parse_args()
    try:
        print(write_archive(args))
    except (OSError, ValueError) as exc:
        parser.exit(1, f"Could not archive run: {exc}\n")


if __name__ == "__main__":
    main()
