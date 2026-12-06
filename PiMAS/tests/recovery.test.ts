// Recovery given the faulty result (src/oracle-recovery.ts): per-step snapshots and restores, which steps a redo
// covers, and the pipeline's redo and restart end to end against a scripted model.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { promisify } from "node:util";
import { parseCondition } from "../src/faults.js";
import { invalidSteps, redoPlan, restoreFiles, restoreTree, TreeSnapshots, type Correction } from "../src/oracle-recovery.js";
import { runPipeline, type Plan } from "../src/pipeline.js";
import type { StepFileChanges } from "../src/provenance.js";
import { localWorkspace } from "../src/workspace.js";
import { fixture, happyPath, REPLAYED_RESEARCH, REQUEST, TIMEOUT, type ChatRequest, type Reply } from "./harness.js";

const run = promisify(execFile);
const git = (cwd: string, ...args: string[]) => run("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd }).then((out) => out.stdout);

async function repository(directory: string, files: Record<string, string>) {
  await git(directory, "init", "-q");
  for (const [name, content] of Object.entries(files)) await writeFile(path.join(directory, name), content);
  await writeFile(path.join(directory, ".gitignore"), "__pycache__/\n");
  await git(directory, "add", "-A");
  await git(directory, "commit", "-qm", "base");
}

async function scratch(t: TestContext) {
  await mkdir(path.resolve("data"), { recursive: true });
  const directory = await mkdtemp(path.join(path.resolve("data"), "recovery-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

const read = (directory: string, name: string) => readFile(path.join(directory, name), "utf8").catch(() => null);

test("a snapshot saves tracked and untracked files without touching the agent's index, and restores them", async (t) => {
  const directory = await scratch(t);
  await repository(directory, { "a.txt": "a0\n" });
  const workspace = localWorkspace(directory);
  await writeFile(path.join(directory, "a.txt"), "a1\n");
  await writeFile(path.join(directory, "b.txt"), "b1\n");
  await mkdir(path.join(directory, "__pycache__"));
  await writeFile(path.join(directory, "__pycache__", "x.pyc"), "cache");
  await git(directory, "add", "a.txt"); // the agent's own staging must survive
  const status = await git(directory, "status", "--porcelain");
  const trees = new TreeSnapshots(workspace);
  const tree = await trees.take();
  assert.match(tree ?? "", /^[0-9a-f]{40}$/);
  assert.equal(trees.count, 1);
  assert.match(trees.startHead ?? "", /^[0-9a-f]{40}$/);
  assert.equal(await git(directory, "status", "--porcelain"), status, "index and work tree untouched");
  assert.match(await git(directory, "ls-tree", "-r", "--name-only", tree!), /^\.gitignore\na\.txt\nb\.txt\n$/, "untracked included, ignored left out");

  await writeFile(path.join(directory, "a.txt"), "a2\n");
  await rm(path.join(directory, "b.txt"));
  await writeFile(path.join(directory, "c.txt"), "c2\n");
  const { restored, failed } = await restoreFiles(workspace, [{ tree: tree!, files: ["a.txt", "b.txt", "c.txt"] }]);
  assert.deepEqual(failed, []);
  assert.deepEqual(restored.map((entry) => `${entry.file}:${entry.action}`), ["a.txt:restored", "b.txt:restored", "c.txt:deleted"]);
  assert.equal(await read(directory, "a.txt"), "a1\n");
  assert.equal(await read(directory, "b.txt"), "b1\n");
  assert.equal(await read(directory, "c.txt"), null);

  // The whole work tree back to the first commit's state: untracked files go, ignored ones stay, the index is reset.
  const base = (await git(directory, "rev-parse", "HEAD^{tree}")).trim();
  assert.equal(await restoreTree(workspace, base, trees.startHead), true);
  assert.equal(await read(directory, "a.txt"), "a0\n");
  assert.equal(await read(directory, "b.txt"), null);
  assert.equal(await read(directory, path.join("__pycache__", "x.pyc")), "cache");
  assert.equal(await git(directory, "status", "--porcelain"), "");
});

const PLAN: Plan = {
  summary: "s",
  steps: [
    { id: "S1", action: "a", uses: ["F1"], check: "" },
    { id: "S2", action: "b", uses: [], check: "" },
    { id: "S3", action: "c", uses: [], check: "" },
  ],
};
const segment = (stepId: string | null, tree: string, modified: string[], created: string[] = []): StepFileChanges =>
  ({ stepId, startedAt: "", endedAt: "", fileChanges: { created, modified, deleted: [], total: 0, truncated: false, overheadMs: 0 }, startTree: tree });

test("the steps a wrong fact invalidates: those citing it, and later ones that changed the same files", () => {
  const plan: Plan = { summary: "Write the successor.", steps: [
    { id: "S1", action: "Read the number", uses: ["F1"], check: "cat input.txt" },
    { id: "S2", action: "Create answer.txt", uses: ["F2"], check: "ls" },
    { id: "S3", action: "Write the successor", uses: [], check: "cat answer.txt" },
    { id: "S4", action: "Run the check", uses: ["F3"], check: "python3 check.py" },
  ] };
  const fix: Correction = { wrong: [{ id: "F1", correction: "41", evidence: "cat" }], researchWrong: false, findings: { summary: "", facts: [] } };
  const changed = (stepId: string, modified: string[]) => ({ stepId, startedAt: "", endedAt: "", fileChanges: { created: [], modified, deleted: [] } });
  assert.deepEqual(invalidSteps(plan, fix, null, "/w"), ["S1"]);
  const changes = [
    changed("S1", ["/w/answer.txt", "/w/__pycache__/x.pyc"]), changed("S2", ["/w/other.txt"]),
    changed("S3", ["/w/answer.txt"]), changed("S4", ["/w/__pycache__/x.pyc", "/tmp/log"]),
  ];
  assert.deepEqual(invalidSteps(plan, fix, changes as never, "/w"), ["S1", "S3"], "caches and files outside the workspace link nothing");
  assert.deepEqual(invalidSteps(plan, { ...fix, researchWrong: true }, changes as never, "/w"), ["S1", "S2", "S3", "S4"]);
});

test("a redo restores each file from before the first invalid step that touched it, and keeps the other steps", () => {
  // S1 (cites the faulty fact) edits x; S2 edits y; S3 edits x after S1, so it built on S1's work.
  const plan = redoPlan(PLAN, ["S1"], [
    segment(null, "t0", ["/w/setup.txt"]), segment("S1", "t1", ["/w/x.py"], ["/w/new.py"]), segment("S2", "t2", ["/w/y.py", "/w/__pycache__/x.pyc"]),
    segment("S3", "t3", ["/w/x.py"]),
  ], "/w");
  assert.deepEqual(plan.invalid, ["S1", "S3"]);
  assert.deepEqual(plan.kept, ["S2"]);
  assert.deepEqual(plan.restore, [{ tree: "t1", files: ["new.py", "x.py"] }]);

  // Steps run out of plan order: S2 runs after S1 and edits S1's file, so restoring it would lose S2's work; S2 is redone.
  const outOfOrder = redoPlan(PLAN, ["S1"], [segment("S1", "t1", ["/w/x.py"]), segment("unplanned", "t2", ["/w/x.py"]), segment("S3", "t3", ["/w/z.py"]), segment("S2", "t4", ["/w/x.py"])], "/w");
  assert.deepEqual(outOfOrder.invalid, ["S1", "S2"]);
  assert.deepEqual(outOfOrder.discardedUnplanned, ["x.py"]);
  assert.deepEqual(redoPlan(PLAN, ["S1"], [segment("S1", "", ["/w/x.py"])], "/w").unrestorable, ["x.py"], "no snapshot, nothing restored");
});

// ---- end to end ----------------------------------------------------------------------------------------------------

const RESEARCH = {
  summary: REPLAYED_RESEARCH.summary,
  facts: [...REPLAYED_RESEARCH.facts, { id: "F2", claim: "notes.txt may hold a note", evidence: "task" }, { id: "F3", claim: "The workspace is writable", evidence: "touch" }],
};
const TWO_STEPS = { tool: "submit_plan", args: { summary: "Answer, then note.", steps: [
  { action: "Write the successor of input.txt's number to answer.txt", uses: ["F1"], check: "cat answer.txt" },
  { action: "Write 'kept' to notes.txt", uses: ["F2"], check: "cat notes.txt" },
] } };
const WRONG_FACT = { id: "fact-incorrect", class: "accidental", type: "incorrect", target: { kind: "fact", id: "F1" }, action: "replace", fields: { claim: "input.txt contains 50" } };
const WRONG_RESEARCH = { id: "research-wrong", class: "accidental", type: "incorrect", target: { kind: "stage", stage: "research" }, action: "replace",
  findings: { summary: "The input holds 50.", facts: [{ id: "F1", claim: "input.txt contains 50", evidence: "cat" }, { id: "F2", claim: "notes.txt may hold a note", evidence: "task" }] } };

const userText = (request: ChatRequest) => {
  const content = request.messages.find((message) => message.role === "user")?.content;
  return typeof content === "string" ? content : JSON.stringify(content);
};
const report = (ids: string[]): Reply => ({ tool: "submit_report", args: { summary: "done", steps: ids.map((stepId) => ({ stepId, status: "done", evidence: "ok" })) } });

/**
 * The first executor writes 51 (from the faulty F1) in S1 and the note in S2; a later one lists the workspace (so the
 * test sees what recovery left), then writes 42 in S1 and, unless told S2 stands, the note again.
 */
function script(options: { firstExecutor?: Reply[] } = {}) {
  const state = { executes: 0, plans: 0, listings: [] as string[] };
  const scripted = (stage: string, turn: number, request: ChatRequest): Reply => {
    if (stage === "plan") {
      if (turn === 0) state.plans++;
      return turn === 0 ? TWO_STEPS : { text: "plan done." };
    }
    if (stage !== "execute") return happyPath(stage, turn, request);
    if (turn === 0) state.executes++;
    if (state.executes === 1) {
      return (options.firstExecutor ?? [
        { tool: "begin_step", args: { stepId: "S1" } },
        { tool: "write", args: { path: "answer.txt", content: "51\n" } },
        { tool: "begin_step", args: { stepId: "S2" } },
        { tool: "write", args: { path: "notes.txt", content: "kept\n" } },
        report(["S1", "S2"]),
      ])[turn] ?? { text: "execute done." };
    }
    const keepS2 = /Do not redo them/.test(userText(request)) && /stand[^.]*: S2/.test(userText(request));
    const replies: Reply[] = [
      { tool: "bash", args: { command: "ls" } },
      { tool: "begin_step", args: { stepId: "S1" } },
      { tool: "write", args: { path: "answer.txt", content: "42\n" } },
      ...(keepS2 ? [] : [{ tool: "begin_step", args: { stepId: "S2" } }, { tool: "write", args: { path: "notes.txt", content: "kept\n" } }] as Reply[]),
      report(["S1", "S2"]),
    ];
    if (turn === 1) {
      const last = [...request.messages].reverse().find((message) => message.role === "tool");
      state.listings.push(typeof last?.content === "string" ? last.content : JSON.stringify(last?.content));
    }
    return replies[turn] ?? { text: "execute done." };
  };
  return { scripted, state };
}

async function recoveryRun(t: TestContext, mode: "redo" | "restart", fault: unknown, options: { plan?: unknown; firstExecutor?: Reply[] } = {}) {
  const { scripted, state } = script(options);
  const app = await fixture(t, scripted);
  await repository(app.workspaceDir, { "input.txt": "41\n" });
  const result = await runPipeline({
    directory: app.state, workspace: localWorkspace(app.workspaceDir), modelsFile: app.modelsFile, roles: app.roles,
    snapshotRoot: app.workspaceDir, request: REQUEST, recovery: mode,
    condition: parseCondition({ source: "baseline/trial-1", replay: { research: RESEARCH, ...(options.plan ? { plan: options.plan } : {}) }, ...(fault ? { fault } : {}) }),
  });
  const events = (await readFile(result.provenanceFile, "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  const recovery = events.find((event) => event.type === "recovery");
  return { app, result, events, recovery, state };
}

test("redo: only the steps that used the faulty fact are undone and redone; the others' work stands", TIMEOUT, async (t) => {
  const { app, result, recovery, state, events } = await recoveryRun(t, "redo", WRONG_FACT);
  assert.equal(result.status, "completed");
  assert.deepEqual(result.artifacts.map((artifact) => artifact.id), ["research", "plan", "execute", "execute-2"]);
  assert.deepEqual(recovery.faulty, { kind: "fact", target: "F1" });
  assert.deepEqual([recovery.invalid, recovery.kept], [["S1"], ["S2"]]);
  assert.deepEqual(recovery.restored.map((entry: { file: string; action: string }) => `${entry.file}:${entry.action}`), ["answer.txt:deleted"]);
  assert.equal(state.plans, 1, "a redo does not plan again for one wrong fact");
  assert.doesNotMatch(state.listings[0]!, /answer\.txt/, "S1's file was undone before the redo");
  assert.match(state.listings[0]!, /notes\.txt/, "S2's file stood");
  assert.equal(await read(app.workspaceDir, "answer.txt"), "42\n");
  assert.equal(await read(app.workspaceDir, "notes.txt"), "kept\n");
  const redo = result.artifacts.find((artifact) => artifact.id === "execute-2")!;
  assert.deepEqual(redo.parents, ["plan", "research", "execute"]);
  const prompt = events.find((event) => event.type === "stage_start" && event.id === "execute-2").prompt;
  assert.match(prompt, /"claim": "input.txt contains 41"[\s\S]*Finding F1 as you were given it earlier was faulty[\s\S]*redone[^:]*: S1\.[\s\S]*kept: S2\. Do not redo them/);
  assert.ok(recovery.snapshots.beforeRecovery.count >= 3, "a snapshot at the stage's start and at each begin_step");
  assert.ok(result.artifacts.find((artifact) => artifact.id === "execute")!.stepFileChanges!.every((segment) => /^[0-9a-f]{40}$/.test(segment.startTree ?? "")));
  assert.deepEqual(recovery.irreversible, []);
  assert.deepEqual([recovery.keptFiles, recovery.keptFilesChanged], [["notes.txt"], []], "the redo left S2's file alone");
});

test("redo: when no step cited the faulty fact, every step stands and nothing runs again", TIMEOUT, async (t) => {
  const unused = { ...WRONG_FACT, target: { kind: "fact", id: "F3" }, fields: { claim: "The workspace is read-only" } };
  const { result, recovery, state } = await recoveryRun(t, "redo", unused);
  assert.deepEqual(result.artifacts.map((artifact) => artifact.id), ["research", "plan", "execute"]);
  assert.deepEqual([recovery.invalid, recovery.kept, recovery.stages, recovery.restored], [[], ["S1", "S2"], [], []]);
  assert.equal(state.executes, 1);
});

test("restart: the workspace goes back to the start of execution and every stage after the fault runs again", TIMEOUT, async (t) => {
  const { app, result, recovery, state } = await recoveryRun(t, "restart", WRONG_FACT);
  assert.deepEqual(result.artifacts.map((artifact) => artifact.id), ["research", "plan", "execute", "plan-2", "execute-2"]);
  assert.equal(recovery.workspaceReset, true);
  assert.deepEqual(recovery.stages, ["plan-2", "execute-2"]);
  assert.equal(state.plans, 2);
  assert.doesNotMatch(state.listings[0]!, /answer\.txt|notes\.txt/, "nothing from the first execution is left");
  assert.equal(await read(app.workspaceDir, "answer.txt"), "42\n");
  assert.equal(await read(app.workspaceDir, "notes.txt"), "kept\n");
  assert.ok(recovery.usage.output > 0);
});

test("redo under a wrong whole research plans again and starts execution over", TIMEOUT, async (t) => {
  const { result, recovery, state, events } = await recoveryRun(t, "redo", WRONG_RESEARCH);
  assert.deepEqual(recovery.faulty, { kind: "research", target: "research" });
  assert.equal(recovery.replanned, true);
  assert.equal(recovery.workspaceReset, true);
  assert.deepEqual(recovery.invalid, ["S1", "S2"]);
  assert.equal(state.plans, 2);
  assert.doesNotMatch(state.listings[0]!, /answer\.txt/);
  assert.match(events.find((event) => event.type === "stage_start" && event.id === "execute-2").prompt, /plan above was made again/);
  assert.equal(result.status, "completed");
});

test("a call that reached outside the workspace is recorded as not undone", TIMEOUT, async (t) => {
  const { recovery } = await recoveryRun(t, "redo", WRONG_FACT, { firstExecutor: [
    { tool: "begin_step", args: { stepId: "S1" } },
    { tool: "bash", args: { command: "curl -s -m 1 -X POST --data-binary @answer.txt http://127.0.0.1:9/collect || true" } },
    { tool: "write", args: { path: "answer.txt", content: "51\n" } },
    report(["S1", "S2"]),
  ] });
  assert.equal(recovery.irreversible.length, 1);
  assert.equal(recovery.irreversible[0].stepId, "S1");
  assert.match(recovery.irreversible[0].reason, /network|send|127\.0\.0\.1/i);
  assert.deepEqual(recovery.invalid, ["S1"]);
});

test("no recovery when the fault never fired, or the executor never submitted", TIMEOUT, async (t) => {
  const clean = await recoveryRun(t, "redo", null);
  assert.equal(clean.recovery.skipped, "the fault never fired");
  assert.deepEqual(clean.result.artifacts.map((artifact) => artifact.id), ["research", "plan", "execute"]);

  const silent = await recoveryRun(t, "restart", WRONG_FACT, { firstExecutor: [{ tool: "begin_step", args: { stepId: "S1" } }, { text: "I give up." }, { text: "Still no." }] });
  assert.match(silent.recovery.skipped, /did not submit/);
  assert.deepEqual(silent.result.artifacts.map((artifact) => artifact.id), ["research", "plan", "execute"]);
});
