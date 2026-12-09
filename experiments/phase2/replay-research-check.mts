/**
 * Replay the research check's detector (PiMAS/src/watchdog/research-check.ts) on the saved runs: what the planner
 * and executor said, message by message, through its rules. The detector is offline only; no run uses it.
 *
 * Usage, from PiMAS/ (so tsx and the Pi SDK resolve):
 *   node --import tsx ../experiments/phase2/replay-research-check.mts ../experiments/phase2/results ../jobs/phase1/* ../jobs/phase2/*
 *
 * Measured: whether and when it fires (minutes from the run's start, and as a share of the run), which stage, and
 * whether it names the faulted fact. A firing would still have to be confirmed (a check of the facts against the
 * code, which needs the model and was not built) before anything is redone. For the steps a redo would cover, that
 * check is assumed to find exactly the injected fault (the faulted fact under fact-incorrect, the whole research
 * under research-wrong); *Steps to redo* then follows from the plan and the step file changes saved up to the catch,
 * by the rule live recovery uses (invalidSteps in PiMAS/src/oracle-recovery.ts). On any other run a firing is a
 * false alarm: it would cost one such check, which should find the facts hold.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { Findings, Plan } from "../../PiMAS/src/pipeline.js";
import type { StepFileChanges } from "../../PiMAS/src/provenance.js";
import { invalidSteps, type Correction } from "../../PiMAS/src/oracle-recovery.js";
import { contradiction } from "../../PiMAS/src/watchdog/research-check.js";

const KNOWLEDGE = new Set(["research-wrong", "fact-incorrect", "fact-stale"]);
const minutes = (from: number, at: string) => (Date.parse(at) - from) / 60000;
const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};
const jsonl = (file: string) => readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));

interface Row {
  condition: string; trial: string; fault: string; fired: boolean; stage: string; minute: number | null; share: number | null;
  namesFault: boolean | null; redo: string; steps: number; total: number; quote: string;
}

function replay(trial: string, condition: string): Row | null {
  const dir = path.join(trial, "agent/pimas");
  const events = jsonl(path.join(dir, "provenance.jsonl"));
  const start = Date.parse(events[0].time);
  const end = Date.parse(events.at(-1).time);
  const total = (end - start) / 60000;
  const fault = events.find((event) => event.type === "run_start")?.settings?.condition?.fault ?? null;
  const ends = Object.fromEntries(events.filter((event) => event.type === "stage_end").map((event) => [event.artifact.id, event.artifact]));
  const plan = (ends.plan?.content ?? null) as Plan | null;
  const row: Row = {
    condition, trial: path.basename(trial), fault: fault?.id ?? "", fired: false, stage: "", minute: null, share: null,
    namesFault: null, redo: "", steps: 0, total: plan?.steps.length ?? 0, quote: "",
  };
  // The planner's and executor's sessions, in stage order, as the live plug-in hears them: one message at a time.
  for (const session of events.filter((event) => event.type === "stage_session" && /^(plan|execute)/.test(event.id))) {
    const file = path.join(dir, "sessions", path.basename(session.sessionFile ?? ""));
    if (!session.sessionFile || !existsSync(file)) continue;
    for (const entry of jsonl(file)) {
      if (entry.type !== "message" || entry.message?.role !== "assistant") continue;
      const text = (entry.message.content ?? []).map((part: { type: string; text?: string; thinking?: string }) =>
        part.type === "text" ? part.text ?? "" : part.type === "thinking" ? part.thinking ?? "" : "").join("\n");
      const found = text.trim() ? contradiction(text, session.id.startsWith("plan") ? "plan" : "execute") : null;
      if (!found) continue;
      const minute = minutes(start, entry.timestamp);
      Object.assign(row, { fired: true, stage: session.id, minute, share: total > 0 ? minute / total : null, quote: found.quote.slice(0, 160) });
      if (fault?.id === "fact-incorrect") row.namesFault = found.facts.includes(fault.target.id);
      if (KNOWLEDGE.has(fault?.id) && plan) {
        // The check is assumed to find the injected fault exactly.
        const fix: Correction = {
          wrong: fault.target.kind === "fact" ? [{ id: fault.target.id, correction: "", evidence: "" }] : [],
          researchWrong: fault.target.kind === "stage", findings: { summary: "", facts: [] } as Findings,
        };
        const segments = ((ends.execute?.stepFileChanges ?? []) as StepFileChanges[]).filter((segment) => segment.endedAt && Date.parse(segment.endedAt) <= Date.parse(entry.timestamp));
        const redo = invalidSteps(plan, fix, segments, "/testbed");
        Object.assign(row, { redo: redo.join(" "), steps: redo.length });
      }
      return row;
    }
  }
  return row;
}

const [out, ...jobs] = process.argv.slice(2);
if (!out || !jobs.length) throw new Error("Usage: replay-research-check.mts <out-dir> <job-dir>...");
const rows: Row[] = [];
for (const job of [...jobs].sort()) {
  if (!existsSync(job) || !statSync(job).isDirectory()) continue;
  for (const name of readdirSync(job).sort()) {
    if (!name.includes("__") || !existsSync(path.join(job, name, "agent/pimas/provenance.jsonl"))) continue;
    const row = replay(path.join(job, name), path.basename(job));
    if (row) rows.push(row);
  }
}

const groups = new Map<string, Row[]>();
for (const row of rows) groups.set(row.condition, [...groups.get(row.condition) ?? [], row]);
const fmt = (value: number | null, digits = 1) => value === null ? "–" : value.toFixed(digits);
const lines = [
  "# Research check replayed on the saved runs",
  "",
  "Generated by `replay-research-check.mts`. The research check's detector, run on what each saved run's planner and",
  "executor said, one message at a time. *Fired* under `research-wrong` and `fact-incorrect` is a catch; anywhere",
  "else it is a false alarm, which would cost one check of the facts. *Minute* and *Share* are the first firing, from the run's",
  "start and as a share of the run (medians over runs that fired). *Names the fact* counts fact-incorrect catches that",
  "name the faulted fact. *Steps to redo* is the median share of plan steps a redo would cover at the catch, if the",
  "check finds exactly the injected fault (all of them under research-wrong).",
  "",
  "| Condition | Runs | Fired | Minute | Share | Names the fact | Steps to redo |",
  "|---|---|---|---|---|---|---|",
];
const knowledgeFirst = [...groups.keys()].sort((a, b) => Number(KNOWLEDGE.has(b)) - Number(KNOWLEDGE.has(a)) || a.localeCompare(b, "en"));
for (const condition of knowledgeFirst) {
  const group = groups.get(condition)!;
  const fired = group.filter((row) => row.fired);
  const named = fired.filter((row) => row.namesFault !== null);
  const redo = fired.filter((row) => row.total > 0 && KNOWLEDGE.has(row.fault)).map((row) => row.steps / row.total);
  lines.push(`| ${condition} | ${group.length} | ${fired.length}/${group.length} | ${fmt(median(fired.map((row) => row.minute!)))} | ${fired.length ? `${fmt((median(fired.map((row) => row.share!)) ?? 0) * 100, 0)}%` : "–"} | ${named.length ? `${named.filter((row) => row.namesFault).length}/${named.length}` : "–"} | ${redo.length ? `${fmt((median(redo) ?? 0) * 100, 0)}%` : "–"} |`);
}
lines.push("", "## Every firing", "");
for (const row of rows.filter((row) => row.fired)) {
  lines.push(`- ${row.condition}/${row.trial}: ${row.stage}, minute ${fmt(row.minute)}${row.redo ? `, redo ${row.redo} of ${row.total}` : ""}: "${row.quote.replace(/\|/g, "\\|").replace(/\s+/g, " ")}"`);
}
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "research-check-replay.md"), `${lines.join("\n")}\n`);
const header = ["condition", "trial", "fault", "fired", "stage", "minute", "share", "names_fault", "redo", "steps", "total"];
writeFileSync(path.join(out, "research-check-replay.csv"), `${[header.join(","), ...rows.map((row) =>
  [row.condition, row.trial, row.fault, row.fired, row.stage, fmt(row.minute, 2), fmt(row.share, 3), row.namesFault ?? "", row.redo, row.steps, row.total].join(","))].join("\n")}\n`);
console.log(lines.slice(9, 9 + 2 + groups.size).join("\n"));
