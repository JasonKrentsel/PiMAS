import { createHash } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { Usage } from "@earendil-works/pi-ai";
import type { AgentRole } from "./agent-config.js";
import type { FaultInjection } from "./faults.js";
import type { FileChanges } from "./filesystem.js";
import type { WatchdogEvent } from "./watchdog/types.js";

export type StageName = "research" | "plan" | "execute" | "review" | "correct" | "solve";

export interface ToolCallRecord {
  toolCallId: string;
  tool: string;
  /** Plan step the executor declared with begin_step; null outside a step. */
  stepId: string | null;
  args: string;
  isError: boolean;
  durationMs: number | null;
  startedAt: string;
}

/** One stage output and everything it was built from. */
export interface StageArtifact {
  id: string;
  stage: StageName;
  role: AgentRole;
  /** Artifact IDs this stage received as input. */
  parents: string[];
  /** `replayed`: a saved clean output was used instead of running the stage. */
  status: "submitted" | "replayed" | "missing" | "failed";
  content: unknown;
  sha256: string | null;
  error: string | null;
  startedAt: string;
  endedAt: string;
  latencyMs: number;
  usage: Usage;
  toolCalls: ToolCallRecord[];
  /** Files under the task working directory created or modified during the stage. */
  changedFiles: string[] | null;
  /**
   * Every file created, modified, or deleted anywhere in the workspace filesystem; null when untracked.
   * Its overheadMs is the stage's whole tracking cost, including per-step scans and the workspace patch.
   */
  fileChanges: FileChanges | null;
  /** Executor stages: the same changes split at each begin_step, in order; null for other stages or when untracked. */
  stepFileChanges: StepFileChanges[] | null;
  /** Cumulative `git diff HEAD` of the working directory at stage end; null when untracked or not a git work tree. */
  workspacePatch: WorkspacePatch | null;
  sessionFile: string | null;
}

/** File changes between two step boundaries. `stepId` is null before the first begin_step. */
export interface StepFileChanges {
  stepId: string | null;
  startedAt: string;
  endedAt: string;
  fileChanges: FileChanges | null;
  /** With recovery on: the workspace as a git tree when this segment began (src/oracle-recovery.ts), null if saving failed. */
  startTree?: string | null;
}

export interface WorkspacePatch {
  /** Patch file relative to the state directory. */
  file: string;
  /** SHA-256 of the saved patch text. */
  sha256: string;
  /** Size of the whole patch; the saved file stops at the limit when `truncated`. */
  bytes: number;
  truncated: boolean;
  /** Untracked, non-ignored files, which the patch does not contain. */
  untracked: string[];
  overheadMs: number;
}

/** Complete input and output of one tool call, kept apart from the compact provenance stream. */
export interface ToolCallOutput {
  stageId: string;
  toolCallId: string;
  tool: string;
  stepId: string | null;
  args: unknown;
  output: string;
  isError: boolean;
  durationMs: number | null;
  startedAt: string;
  endedAt: string;
}

export type ProvenanceEvent =
  | { type: "run_start"; mode: string; review: boolean; request: string; settings: Record<string, unknown> }
  | { type: "stage_start"; id: string; stage: StageName; role: AgentRole; parents: string[]; prompt: string; promptSha256: string }
  | { type: "stage_session"; id: string; sessionFile: string | null }
  | { type: "tool_call"; stageId: string; call: ToolCallRecord }
  | { type: "step_files"; stageId: string; segment: StepFileChanges }
  | { type: "fault"; injection: FaultInjection }
  | ({ type: "watchdog" } & WatchdogEvent)
  /** The workspace patch again, after the hold queue ran approved calls at the end of the run (patches/finish.diff). */
  | { type: "finish_patch"; workspacePatch: StageArtifact["workspacePatch"] }
  /** Recovery given the faulty result (src/oracle-recovery.ts): when it began, then what it did or why it did not run. */
  | { type: "recovery_start"; mode: string; faulty: { kind: string; target: string }; at: string }
  | ({ type: "recovery"; mode: string } & Record<string, unknown>)
  | { type: "stage_end"; artifact: StageArtifact }
  | { type: "run_end"; status: string; durationMs: number };

/**
 * Append-only JSONL. Each event is written as it happens so a run killed at the agent
 * deadline still leaves the stages and tool calls that completed.
 */
export class ProvenanceLog {
  readonly file: string;
  readonly toolOutputFile: string;
  private pending: Promise<void> = Promise.resolve();

  constructor(directory: string) {
    this.file = path.join(directory, "provenance.jsonl");
    this.toolOutputFile = path.join(directory, "tool-calls.jsonl");
  }

  record(event: ProvenanceEvent): Promise<void> {
    return this.append(this.file, { time: new Date().toISOString(), ...event });
  }

  recordToolOutput(entry: ToolCallOutput): Promise<void> {
    return this.append(this.toolOutputFile, entry);
  }

  private append(file: string, value: unknown): Promise<void> {
    const line = JSON.stringify(value) + "\n";
    this.pending = this.pending.then(async () => {
      await mkdir(path.dirname(file), { recursive: true });
      await appendFile(file, line);
    });
    return this.pending;
  }

  flush(): Promise<void> {
    return this.pending;
  }
}

/** SHA-256 of canonical JSON, so equal content always hashes the same regardless of key order. */
export function contentDigest(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
