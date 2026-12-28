// Final-state resolution shared by startup recovery and `wait`. A background
// command is supervised by a detached process that writes its exit state to
// `<runId>.result.json`; a dead owner without that file is an unattached failure.
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { RunStore, RunRecord } from "./store.ts";

const TERMINAL_STATES = new Set(["completed", "failed", "cancelled"]);
const PID_POLL_MS = 100;

export interface FinalResult {
  exitCode: number;
  signal: string | null;
  cancelled: boolean;
  resultText: string;
  errorText: string;
  spawnFailed?: boolean;
}

export function isNonTerminal(state: unknown): boolean {
  return typeof state === "string" && !TERMINAL_STATES.has(state);
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function artifactDirectory(store: RunStore): string {
  return typeof store.directory === "string" ? store.directory : join(tmpdir(), "miwarang-run-artifacts");
}

export function resultPathFor(store: RunStore, runId: string): string {
  return join(artifactDirectory(store), `${runId}.result.json`);
}

export function startedPathFor(store: RunStore, runId: string): string {
  return join(artifactDirectory(store), `${runId}.started.json`);
}

export function hasArtifactDirectory(store: RunStore): boolean {
  return typeof store.directory === "string";
}

export async function readRunResult(store: RunStore, runId: string): Promise<FinalResult | undefined> {
  try {
    const parsed = JSON.parse(await readFile(resultPathFor(store, runId), "utf8")) as FinalResult;
    if (typeof parsed?.exitCode !== "number") return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

export async function clearRunResult(store: RunStore, runId: string): Promise<void> {
  await Promise.all([
    rm(resultPathFor(store, runId), { force: true }),
    rm(startedPathFor(store, runId), { force: true }),
  ]).catch(() => {});
}

export function resultState(result: FinalResult): "completed" | "failed" | "cancelled" {
  if (result.cancelled) return "cancelled";
  return result.exitCode === 0 ? "completed" : "failed";
}

export async function applyFinalResult(store: RunStore, runId: string, result: FinalResult): Promise<RunRecord> {
  const updated = await store.update(runId, {
    state: resultState(result),
    exitCode: result.exitCode,
    signal: result.signal,
    resultText: result.resultText,
    errorText: result.errorText,
    finishedAt: new Date().toISOString(),
  });
  await clearRunResult(store, runId);
  return updated;
}

function ownerPid(record: RunRecord): number | undefined {
  if (typeof record.supervisorPid === "number") return record.supervisorPid;
  return typeof record.pid === "number" ? record.pid : undefined;
}

async function finalizeOrFail(store: RunStore, record: RunRecord): Promise<RunRecord> {
  if (!isNonTerminal(record.state)) return record;
  const result = await readRunResult(store, record.id);
  if (result) return applyFinalResult(store, record.id, result);
  return store.update(record.id, {
    state: "failed",
    lastState: record.state,
    errorText: `Process ${String(record.pid ?? "unknown")} exited while the server was not attached`,
    finishedAt: new Date().toISOString(),
  });
}

// The supervisor is the owner of the run: it stays alive until the command exits
// and the result file is on disk, so wait until the owner is gone.
async function waitForOwnerExit(owner: number | undefined): Promise<void> {
  if (owner === undefined) return;
  while (pidAlive(owner)) {
    await new Promise((resolve) => setTimeout(resolve, PID_POLL_MS));
  }
}

// Resolve a run that is not tracked in this server process. While the supervisor
// is alive it writes the result; once it exits, the result file or the
// unattached-failure fallback decides the terminal state.
export async function waitForRunResult(store: RunStore, runId: string): Promise<RunRecord> {
  let record = await store.get(runId);
  if (!record) throw new Error(`No command run found for ID ${runId}`);
  if (!isNonTerminal(record.state)) return record;
  await waitForOwnerExit(ownerPid(record));
  const deadline = Date.now() + 1500;
  while (Date.now() < deadline) {
    const result = await readRunResult(store, runId);
    if (result) return applyFinalResult(store, runId, result);
    record = (await store.get(runId)) ?? record;
    if (!isNonTerminal(record.state)) return record;
    await new Promise((resolve) => setTimeout(resolve, PID_POLL_MS));
  }
  record = (await store.get(runId)) ?? record;
  if (!isNonTerminal(record.state)) return record;
  return finalizeOrFail(store, record);
}

// Startup pass: a non-terminal record whose owner is gone is resolved from its
// result file, or marked failed keeping its last recorded state. A live owner
// is left alone: `wait` resolves it when the supervisor exits.
export async function recoverRuns(store: RunStore): Promise<void> {
  const records = await store.list();
  for (const record of records) {
    if (!isNonTerminal(record.state)) continue;
    const owner = ownerPid(record);
    if (owner !== undefined && pidAlive(owner)) continue;
    await finalizeOrFail(store, record).catch(() => {});
  }
}
