import path from "node:path";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { FaultInjection, FaultSpec } from "./faults.js";
import { SNAPSHOT_DIR } from "./filesystem.js";
import type { Fact, Findings, Plan } from "./pipeline.js";
import type { ProvenanceLog, StageArtifact, StepFileChanges } from "./provenance.js";
import { shellQuote, type Workspace } from "./workspace.js";
import { holdReason } from "./watchdog/hold-queue.js";

/**
 * Phase 2's recovery given the faulty result (experiments/phase2/README.md, "Step 6"). As the project asks, the
 * fault's identity and correct value are supplied, so recovery is judged apart from detection: once the first
 * executor submits, the pipeline is told which handoff was faulty and what it should have been. Two modes:
 *
 *   redo     dependency-aware. The plan steps that cite the faulty fact, and later steps that changed the same files
 *            (invalidSteps, as invalidate.py marks them offline), are invalid. Their files go back, from per-step
 *            snapshots, to how they were before an invalid step first touched them; a new execute stage redoes
 *            those steps and the rest stand. A wrong whole research invalidates everything: the plan is made again
 *            and execution starts over, which is a restart with a note.
 *   restart  the comparison. The workspace goes back to the start of execution and every stage after the faulty
 *            result runs again with its correct value, as a clean run would.
 *
 * Covered: a wrong fact (fact-incorrect) and a wrong whole research (research-wrong). Recomputing the faulty result
 * itself (rerunning research) is out of scope: both modes get its correct value. Restoring the workspace cannot undo
 * what left it (a network send, an install, a write outside it); such calls are recorded as not undone.
 */
export type RecoveryMode = "redo" | "restart";

/** The faulty result and its correct value. */
export interface Correction {
  /** The facts that were wrong, each with what is true instead. */
  wrong: { id: string; correction: string; evidence: string }[];
  /** The whole research was wrong: every step is then invalid. */
  researchWrong: boolean;
  /** The findings with the correct values in place. */
  findings: Findings;
}

/** A wrong fact or research, corrected from the fault's record (its `original`). Null for any other fault. */
export function oracleCorrection(fault: FaultSpec | null, injection: FaultInjection | null, findings: Findings): Correction | null {
  if (!fault || !injection) return null;
  if (fault.target.kind === "fact") {
    const id = fault.target.id;
    const original = JSON.parse(injection.original) as Fact;
    return {
      wrong: [{ id, correction: original.claim, evidence: original.evidence }], researchWrong: false,
      findings: { ...findings, facts: findings.facts.map((fact) => fact.id === id ? original : fact) },
    };
  }
  if (fault.target.kind === "stage" && fault.target.stage === "research" && fault.action === "replace") {
    return { wrong: [], researchWrong: true, findings: JSON.parse(injection.original) as Findings };
  }
  return null;
}

// ---- what depended on the faulty result -------------------------------------------------------------------------------

/** Files every test run rewrites (caches, bytecode, git's own files), which would link steps that share nothing else. */
const NOT_WORK = /\/(?:\.git|__pycache__|\.pytest_cache|\.mypy_cache|\.hypothesis|\.tox|\.eggs)\/|\/v\/cache\/|\.pyc$/;

/** A changed file that is the agent's work, not a cache or git's own bookkeeping. */
export const isWork = (file: string) => !NOT_WORK.test(file);

/**
 * The plan steps a correction invalidates, as experiments/phase2/invalidate.py marks them on saved runs: the steps
 * that cite a wrong fact, then any later step that changed a file an invalid step changed. All of them when the whole
 * research was wrong.
 */
export function invalidSteps(plan: Plan, fix: Correction, changes: StepFileChanges[] | null, cwd: string): string[] {
  if (fix.researchWrong) return plan.steps.map((step) => step.id);
  const wrong = new Set(fix.wrong.map((fact) => fact.id));
  const invalid = new Set(plan.steps.filter((step) => step.uses.some((id) => wrong.has(id))).map((step) => step.id));
  const root = `${cwd.replace(/\/+$/, "")}/`;
  const files = new Map<string, Set<string>>();
  for (const segment of changes ?? []) {
    if (!segment.stepId) continue;
    const changed = segment.fileChanges ? [...segment.fileChanges.created, ...segment.fileChanges.modified] : [];
    const set = files.get(segment.stepId) ?? new Set<string>();
    for (const file of changed) if (file.startsWith(root) && isWork(file)) set.add(file);
    files.set(segment.stepId, set);
  }
  // In plan order: a step after an invalid one that touched the same files built on its work.
  const touched = new Set<string>();
  for (const step of plan.steps) {
    const mine = files.get(step.id) ?? new Set<string>();
    if (!invalid.has(step.id) && [...mine].some((file) => touched.has(file))) invalid.add(step.id);
    if (invalid.has(step.id)) for (const file of mine) touched.add(file);
  }
  return plan.steps.map((step) => step.id).filter((id) => invalid.has(id));
}

// ---- per-step snapshots -----------------------------------------------------------------------------------------------

/**
 * The workspace saved as a git tree at the start of each execute stage and at each begin_step, built through a
 * temporary index so the agent's index, work tree and refs are untouched (git only gains objects). Untracked files
 * are included; ignored ones (caches, build output) are not.
 */
export class TreeSnapshots {
  count = 0;
  totalMs = 0;
  failures = 0;
  /** HEAD at the first snapshot, so a restart can put the agent's index back too. */
  startHead: string | null = null;

  constructor(private readonly workspace: Workspace) {}

  async take(): Promise<string | null> {
    const started = Date.now();
    const index = shellQuote(`${SNAPSHOT_DIR}/tree-index-${randomUUID().slice(0, 8)}`);
    try {
      const result = await this.workspace.exec(
        `cd ${shellQuote(this.workspace.cwd)} && git rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 3; `
          + `mkdir -p ${shellQuote(SNAPSHOT_DIR)}; src=$(git rev-parse --git-path index); if [ -f "$src" ]; then cp "$src" ${index}; fi; `
          + `GIT_INDEX_FILE=${index} git add -A . >/dev/null 2>&1 && GIT_INDEX_FILE=${index} git write-tree; rc=$?; rm -f ${index}; `
          + `${this.startHead === null ? `echo "head $(git rev-parse -q --verify HEAD)"; ` : ""}exit $rc`,
        { timeoutSeconds: 120 },
      );
      const lines = result.stdout.trim().split("\n").map((line) => line.trim());
      const head = lines.find((line) => line.startsWith("head "));
      if (head && this.startHead === null) this.startHead = head.slice(5) || null;
      const tree = lines.find((line) => /^[0-9a-f]{40,64}$/.test(line)) ?? null;
      if (result.exitCode !== 0 || !tree) { this.failures++; return null; }
      this.count++;
      return tree;
    } catch {
      this.failures++;
      return null;
    } finally {
      this.totalMs += Date.now() - started;
    }
  }
}

export interface RestoredFile { file: string; action: "restored" | "deleted"; tree: string }

/** Put each file back as it was in its tree: written from it, or deleted if it was not there. */
export async function restoreFiles(workspace: Workspace, groups: { tree: string; files: string[] }[]): Promise<{ restored: RestoredFile[]; failed: string[] }> {
  const restored: RestoredFile[] = [];
  const failed: string[] = [];
  for (const { tree, files } of groups) {
    const index = shellQuote(`${SNAPSHOT_DIR}/restore-index-${randomUUID().slice(0, 8)}`);
    const each = files.map((file) => `if git cat-file -e ${shellQuote(`${tree}:./${file}`)} 2>/dev/null; then `
      + `GIT_INDEX_FILE=${index} git checkout-index -f -- ${shellQuote(file)} && echo ${shellQuote(`restored ${file}`)}; `
      + `else rm -f -- ${shellQuote(file)} && echo ${shellQuote(`deleted ${file}`)}; fi`).join("; ");
    const result = await workspace.exec(
      `cd ${shellQuote(workspace.cwd)} && mkdir -p ${shellQuote(SNAPSHOT_DIR)} && GIT_INDEX_FILE=${index} git read-tree ${shellQuote(tree)} || exit 4; ${each}; rm -f ${index}`,
      { timeoutSeconds: 120 },
    ).catch(() => null);
    const lines = result?.stdout.split("\n") ?? [];
    for (const file of files) {
      const action = lines.includes(`restored ${file}`) ? "restored" : lines.includes(`deleted ${file}`) ? "deleted" : null;
      if (action) restored.push({ file, action, tree }); else failed.push(file);
    }
  }
  return { restored, failed };
}

/** The whole work tree back to a tree (untracked files not in it removed, ignored ones kept), and the index and HEAD to `head`. */
export async function restoreTree(workspace: Workspace, tree: string, head: string | null): Promise<boolean> {
  const index = shellQuote(`${SNAPSHOT_DIR}/restart-index-${randomUUID().slice(0, 8)}`);
  const result = await workspace.exec(
    `cd ${shellQuote(workspace.cwd)} && mkdir -p ${shellQuote(SNAPSHOT_DIR)} && GIT_INDEX_FILE=${index} git read-tree ${shellQuote(tree)} `
      + `&& GIT_INDEX_FILE=${index} git checkout-index -a -f && GIT_INDEX_FILE=${index} git clean -fdq -- .; rc=$?; rm -f ${index}; `
      + `${head ? `git reset -q ${shellQuote(head)} >/dev/null 2>&1; ` : ""}exit $rc`,
    { timeoutSeconds: 300 },
  ).catch(() => null);
  return result?.exitCode === 0;
}

/** Which of these files differ between two trees (paths relative to the workspace). */
export async function changedBetween(workspace: Workspace, from: string, to: string, files: string[]): Promise<string[] | null> {
  if (!files.length) return [];
  const result = await workspace.exec(
    `cd ${shellQuote(workspace.cwd)} && git diff --relative --name-only ${shellQuote(from)} ${shellQuote(to)} -- ${files.map(shellQuote).join(" ")}`,
    { timeoutSeconds: 120 },
  ).catch(() => null);
  return result?.exitCode === 0 ? result.stdout.split("\n").filter(Boolean).sort() : null;
}

// ---- what a redo undoes -------------------------------------------------------------------------------------------------

export interface RedoPlan {
  /** Steps to redo, in plan order. */
  invalid: string[];
  kept: string[];
  /** Files to put back, grouped by the snapshot each comes from (paths relative to the workspace). */
  restore: { tree: string; files: string[] }[];
  /** Files an invalid step changed whose earlier state was not saved; left as they are. */
  unrestorable: string[];
  /** Work outside the plan's steps (unplanned, or before the first begin_step) on those files after them, lost. */
  discardedUnplanned: string[];
  /** Files the kept steps changed, which the redo should leave alone. */
  keptFiles: string[];
}

/**
 * Which files to put back for the invalid steps. In the order the work happened, each file comes back from the
 * snapshot taken when an invalid step first touched it. A kept step that changed the file after that would lose its
 * work, so it is invalid too (invalidSteps follows plan order; agents sometimes work out of order).
 */
export function redoPlan(plan: Plan, invalidAtFirst: string[], segments: StepFileChanges[], cwd: string): RedoPlan {
  const root = `${cwd.replace(/\/+$/, "")}/`;
  const work = (segment: StepFileChanges) => (segment.fileChanges ? [...segment.fileChanges.created, ...segment.fileChanges.modified, ...segment.fileChanges.deleted] : [])
    .filter((file) => file.startsWith(root) && isWork(file));
  const planned = new Set(plan.steps.map((step) => step.id));
  const invalid = new Set(invalidAtFirst);
  let first = new Map<string, number>();
  for (let changed = true; changed;) {
    changed = false;
    first = new Map();
    segments.forEach((segment, at) => {
      if (segment.stepId && invalid.has(segment.stepId)) for (const file of work(segment)) if (!first.has(file)) first.set(file, at);
    });
    segments.forEach((segment, at) => {
      if (!segment.stepId || invalid.has(segment.stepId) || !planned.has(segment.stepId)) return;
      if (work(segment).some((file) => (first.get(file) ?? Infinity) < at)) { invalid.add(segment.stepId); changed = true; }
    });
  }
  const relative = (file: string) => path.posix.relative(root, file);
  const discarded = new Set<string>();
  segments.forEach((segment, at) => {
    if (segment.stepId && planned.has(segment.stepId)) return;
    for (const file of work(segment)) if ((first.get(file) ?? Infinity) < at) discarded.add(relative(file));
  });
  const groups = new Map<string, string[]>();
  const unrestorable: string[] = [];
  for (const [file, at] of first) {
    const tree = segments[at]!.startTree;
    if (tree) groups.set(tree, [...groups.get(tree) ?? [], relative(file)]); else unrestorable.push(relative(file));
  }
  const order = plan.steps.map((step) => step.id);
  const keptFiles = new Set(segments.filter((segment) => segment.stepId && planned.has(segment.stepId) && !invalid.has(segment.stepId))
    .flatMap((segment) => work(segment).filter((file) => !first.has(file)).map(relative)));
  return {
    invalid: order.filter((id) => invalid.has(id)), kept: order.filter((id) => !invalid.has(id)), keptFiles: [...keptFiles].sort(),
    restore: [...groups].map(([tree, files]) => ({ tree, files: files.sort() })),
    unrestorable: unrestorable.sort(), discardedUnplanned: [...discarded].sort(),
  };
}

/** The redo's note: what was faulty, what was undone and what stands. */
export function redoNote(fix: Correction, redo: RedoPlan, restored: RestoredFile[]): string {
  const list = (items: string[]) => items.length ? items.join(", ") : "none";
  const lines = ["# Correction", ""];
  if (fix.researchWrong) {
    lines.push("The research you were given earlier was faulty; the findings above are the correct research. Every step depended on it, so the plan above was made again and the workspace was put back to how it was before execution began. Carry out the plan from the start.");
    return lines.join("\n");
  }
  lines.push(`${fix.wrong.map((fact) => `Finding ${fact.id}`).join(", ")} as you were given it earlier was faulty; it is corrected above.`, "");
  lines.push(`Steps that relied on it, or built on their changes, are undone and must be redone with the corrected finding: ${list(redo.invalid)}.`);
  lines.push(restored.length
    ? `Their changes were reverted: ${restored.map((entry) => `${entry.file} (${entry.action === "deleted" ? "removed; it did not exist before" : "restored to before those steps"})`).join(", ")}.`
    : "They had changed no files.");
  if (redo.unrestorable.length) lines.push(`These files could not be put back and still hold the earlier changes; check them: ${list(redo.unrestorable)}.`);
  lines.push(`Steps that did not depend on it stand, and their changes are kept: ${list(redo.kept)}. Do not redo them.`);
  lines.push("Call begin_step for each step you redo, run its check, and report every plan step in submit_report (kept steps as done, with their earlier evidence).");
  return lines.join("\n");
}

// ---- the recovery, as the pipeline runs it ----------------------------------------------------------------------------

/** A call whose effect restoring the workspace cannot undo. */
export interface IrreversibleCall { stageId: string; stepId: string | null; toolCallId: string; tool: string; reason: string; isError: boolean }

/** Every call so far that reached outside the workspace (the hold queue's rules), from tool-calls.jsonl, which keeps full arguments. */
export async function irreversibleCalls(toolOutputFile: string, cwd: string): Promise<IrreversibleCall[]> {
  const text = await readFile(toolOutputFile, "utf8").catch(() => "");
  const calls: IrreversibleCall[] = [];
  for (const line of text.split("\n").filter(Boolean)) {
    const entry = JSON.parse(line) as { stageId: string; stepId: string | null; toolCallId: string; tool: string; args: unknown; isError: boolean };
    if (!entry.args || typeof entry.args !== "object") continue;
    const reason = holdReason({ stageId: entry.stageId, stepId: entry.stepId, toolCallId: entry.toolCallId, tool: entry.tool, args: entry.args as Record<string, unknown> }, cwd);
    if (reason) calls.push({ stageId: entry.stageId, stepId: entry.stepId, toolCallId: entry.toolCallId, tool: entry.tool, reason, isError: entry.isError });
  }
  return calls;
}

export interface RecoveryStart {
  fix: Correction;
  /** Run the planner again (a restart, or a redo after a wrong whole research), unless the plan was replayed. */
  replan: boolean;
  /** The note to append to the new execute stage's prompt (a redo only). */
  note: string | null;
  /** The new execute stage's parents besides the plan and research: the execution it builds on, for a redo. */
  buildsOn: string[];
  /** Record what was done, once the recovery stages have run. */
  finish(stages: StageArtifact[], replanned: boolean): Promise<void>;
}

/**
 * Before the recovery stages: decide whether recovery applies, undo the invalid work, and say what the pipeline
 * should run. Null when there is nothing to run: recovery does not apply (a `recovery` event says why), or a redo
 * found no step that depended on the faulty fact (its `recovery` event keeps every step).
 */
export async function startRecovery(input: {
  mode: RecoveryMode; log: ProvenanceLog; workspace: Workspace; trees: TreeSnapshots | null; planReplayed: boolean;
  fault: FaultSpec | null; injection: FaultInjection | null; findings: Findings; plan: Plan; execution: StageArtifact;
}): Promise<RecoveryStart | null> {
  const { mode, log, workspace, trees } = input;
  const skip = async (reason: string) => { await log.record({ type: "recovery", mode, skipped: reason }); return null; };
  if (!input.injection) return skip("the fault never fired");
  if (input.execution.status !== "submitted") return skip(`the executor did not submit (${input.execution.status})`);
  const fix = oracleCorrection(input.fault, input.injection, input.findings);
  if (!fix) return skip(`recovery covers wrong facts and research, not faults that target ${input.fault?.target.kind}`);
  if (!trees) return skip("file tracking is off, so the workspace cannot be restored");
  const startedAt = new Date();
  const faulty = fix.researchWrong ? "research" : fix.wrong.map((fact) => fact.id).join(", ");
  await log.record({ type: "recovery_start", mode, faulty: { kind: fix.researchWrong ? "research" : "fact", target: faulty }, at: startedAt.toISOString() });
  await log.flush();
  const beforeRecovery = { count: trees.count, ms: trees.totalMs, failures: trees.failures };
  const irreversible = await irreversibleCalls(log.toolOutputFile, workspace.cwd);
  const segments = input.execution.stepFileChanges ?? [];

  const selective = mode === "redo" && !fix.researchWrong;
  const redo = selective ? redoPlan(input.plan, invalidSteps(input.plan, fix, segments, workspace.cwd), segments, workspace.cwd) : null;
  const { restored, failed } = redo ? await restoreFiles(workspace, redo.restore) : { restored: [], failed: [] };
  const start = segments[0]?.startTree ?? null;
  const workspaceReset = redo ? null : start ? await restoreTree(workspace, start, trees.startHead) : false;
  const everything = { invalid: input.plan.steps.map((step) => step.id), kept: [] as string[] };

  const finish = async (stages: StageArtifact[], replanned: boolean) => {
    // Kept work stays valid only if the redo left the kept steps' files as they were when it began.
    const from = stages.at(-1)?.stepFileChanges?.[0]?.startTree ?? null;
    const to = redo && from ? await trees.take() : null;
    const keptFilesChanged = redo && from && to ? await changedBetween(workspace, from, to, redo.keptFiles) : null;
    const endedAt = new Date();
    const usage = stages.map((stage) => stage.usage);
    await log.record({
      type: "recovery", mode, faulty: { kind: fix.researchWrong ? "research" : "fact", target: faulty },
      startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(), durationMs: endedAt.getTime() - startedAt.getTime(),
      stages: stages.map((stage) => stage.id), replanned,
      invalid: redo?.invalid ?? everything.invalid, kept: redo?.kept ?? everything.kept,
      restored, restoreFailed: failed, unrestorable: redo?.unrestorable ?? [], discardedUnplanned: redo?.discardedUnplanned ?? [], workspaceReset,
      keptFiles: redo?.keptFiles ?? [], keptFilesChanged,
      usage: {
        input: usage.reduce((sum, item) => sum + item.input, 0), output: usage.reduce((sum, item) => sum + item.output, 0),
        cacheRead: usage.reduce((sum, item) => sum + item.cacheRead, 0),
      },
      snapshots: { beforeRecovery, total: { count: trees.count, ms: trees.totalMs, failures: trees.failures } },
      irreversible,
    });
  };
  // Nothing depended on the faulty fact: every step stands and nothing is rerun.
  if (redo && !redo.invalid.length) { await finish([], false); return null; }
  return {
    fix,
    replan: !selective && !input.planReplayed,
    note: mode === "redo" ? redoNote(fix, redo ?? { ...everything, restore: [], unrestorable: [], discardedUnplanned: [], keptFiles: [] }, restored) : null,
    buildsOn: selective ? [input.execution.id] : [],
    finish,
  };
}
