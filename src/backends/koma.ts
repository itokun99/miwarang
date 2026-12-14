import { spawn as spawnProcess, type ChildProcess } from "node:child_process";
import { RunStore } from "../runs/store.ts";
import { redactSecrets } from "../redact.ts";

// koma's headless one-shot (`koma run --prompt …`) prints only session
// metadata; the assistant reply never reaches its stdout, so koma cannot back a
// command backend. The reply is served by koma's public SDK stdio adapter
// (`koma sdk serve`) under the JSON Lines protocol documented in the koma
// repository at src-core-sdk/protocol/CONTRACT.md, which this adapter speaks.
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const HANDSHAKE_TIMEOUT_MS = 30 * 1000;
const DEFAULT_ARGS = ["sdk", "serve"];
const DEFAULT_POLICY = { plan: "forbid", approval: "reject" };
const PROTOCOL_VERSION = 1;
const REQUIRED_CAPABILITIES = ["create", "submit", "detach"];
const TERMINAL_TURN_STATES = new Set(["finished", "interrupted", "failed"]);
const MAX_STDERR_BYTES = 64 * 1024;

export interface KomaConfig {
  command?: string;
  args?: string[];
  timeoutMs?: number;
  policy?: { plan: string; approval: string };
  id?: string;
  [key: string]: unknown;
}

interface KomaRequest {
  cwd?: string;
  prompt: string;
}

export interface KomaDependencies {
  spawn?: typeof spawnProcess;
  runStore?: RunStore;
}

interface Session {
  child: ChildProcess;
  connection: Connection;
  workdir: string;
  daemonSessionId: string;
  turnId: string;
  closed: boolean;
  cancelled: boolean;
  completion?: Promise<{ state: string; text: string; error?: string; exitCode: number; signal?: string | null }>;
}

interface Connection {
  hello(): Promise<any>;
  request(method: string, params: unknown): Promise<any>;
  waitForTurn(): Promise<any>;
  write(payload: unknown): boolean;
  detach(): void;
  dispose(): void;
}

export function createKomaBackend(config: KomaConfig = {}, dependencies: KomaDependencies = {}) {
  const command = config.command ?? "koma";
  const args = Array.isArray(config.args) && config.args.length ? config.args : DEFAULT_ARGS;
  const timeoutMs =
    Number.isFinite(config.timeoutMs) && (config.timeoutMs as number) > 0
      ? (config.timeoutMs as number)
      : DEFAULT_TIMEOUT_MS;
  const policy = config.policy ?? DEFAULT_POLICY;
  const spawn = dependencies.spawn ?? spawnProcess;
  const runStore = dependencies.runStore ?? new RunStore();
  const sessions = new Map<string, Session>();

  async function openSession({ cwd, prompt }: KomaRequest) {
    const workdir = typeof cwd === "string" && cwd ? cwd : process.cwd();
    const child = spawn(command, args, {
      cwd: workdir,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const connection = connect(child, { timeoutMs });
    try {
      assertHello(await connection.hello());
      const created = await connection.request("create", {
        cwd: workdir,
        policy,
      });
      const submitted = await connection.request("submit", { text: prompt });
      if (submitted?.disposition !== "started") {
        throw new Error(
          `koma declined the prompt (disposition: ${submitted?.disposition ?? "none"})`,
        );
      }
      return {
        child,
        connection,
        workdir,
        daemonSessionId: created?.state?.session_id,
        turnId: submitted.turn_id,
        closed: false,
        cancelled: false,
      } as Session;
    } catch (error) {
      connection.dispose();
      throw error;
    }
  }

  // Releases the adapter: an explicit detach, then stdin EOF and SIGTERM. Never
  // throws, so teardown cannot mask the result it is cleaning up after.
  function closeSession(session: Session) {
    if (session.closed) return;
    session.closed = true;
    session.connection.detach();
    session.connection.dispose();
  }

  async function runForeground(request: KomaRequest) {
    const session = await openSession(request);
    try {
      const state = await session.connection.waitForTurn();
      return { sessionId: session.daemonSessionId, text: redactSecrets(assistantText(state, "koma run")) };
    } finally {
      await closeSession(session);
    }
  }

  async function start(request: KomaRequest) {
    const record = await runStore.create({
      backend: config.id ?? "koma",
      state: "starting",
      cwd: request.cwd,
      command,
      startedAt: new Date().toISOString(),
    });
    let session: Session;
    try {
      session = await openSession(request);
    } catch (error) {
      await runStore.update(record.id, {
        state: "failed",
        errorText: redact((error as Error).message),
        finishedAt: new Date().toISOString(),
      });
      throw error;
    }

    sessions.set(record.id, session);
    await runStore.update(record.id, {
      state: "running",
      pid: session.child.pid,
      sessionId: session.daemonSessionId,
    });

    session.completion = (async () => {
      try {
        const state = await session.connection.waitForTurn();
        const text = redactSecrets(assistantText(state, `koma run ${record.id}`));
        await runStore.update(record.id, {
          state: "completed",
          exitCode: 0,
          signal: null,
          resultText: text,
          finishedAt: new Date().toISOString(),
        });
        return { state: "completed", text, exitCode: 0, signal: null };
      } catch (error) {
        const cancelled = session.cancelled;
        const state = cancelled ? "cancelled" : "failed";
        await runStore
          .update(record.id, {
            state,
            exitCode: 1,
            signal: cancelled ? "SIGTERM" : null,
            finishedAt: new Date().toISOString(),
            ...(cancelled ? {} : { errorText: redact((error as Error).message) }),
          })
          .catch(() => {});
        return {
          state,
          text: "",
          exitCode: 1,
          signal: cancelled ? "SIGTERM" : null,
          ...(cancelled ? {} : { error: redact((error as Error).message) }),
        };
      } finally {
        sessions.delete(record.id);
        await closeSession(session);
      }
    })();

    return { runId: record.id, state: "running" };
  }

  async function wait(runId: string) {
    const session = sessions.get(runId);
    if (session) {
      const result = (await session.completion) as {
        state: string;
        text: string;
        error?: string;
        exitCode: number;
        signal?: string | null;
      };
      return { runId, ...result, signal: result.signal ?? null } as any;
    }
    const record = await runStore.get(runId);
    if (!record) throw new Error(`No koma run found for ID ${runId}`);
    return {
      runId,
      state: record.state,
      text: record.resultText ?? "",
      error: record.errorText ?? "",
      exitCode: record.exitCode,
      signal: record.signal ?? null,
    };
  }

  async function cancel(runId: string) {
    const session = sessions.get(runId);
    if (!session) {
      const record = await runStore.get(runId);
      if (!record) throw new Error(`No koma run found for ID ${runId}`);
      return { runId, state: record.state as string, cancelled: false };
    }

    session.cancelled = true;
    if (session.turnId) {
      // Best effort: a stale turn target is rejected by the adapter, which
      // must not stop the teardown that follows.
      await session.connection
        .request("interrupt", { turn_id: session.turnId })
        .catch(() => undefined);
    }
    await closeSession(session);
    // Settle the completion before returning: koma runs have no status poll, so
    // the recorded state and the session tracker must reach a terminal value here.
    await (session.completion as Promise<unknown>).catch(() => undefined);
    const record = await runStore.get(runId);
    return {
      runId,
      state: (record?.state as string) ?? "cancelled",
      exitCode: typeof record?.exitCode === "number" ? record.exitCode : undefined,
      signal: typeof record?.signal === "string" ? record.signal : "SIGTERM",
      cancelled: true,
    };
  }

  return { start, wait, cancel, runForeground };
}

function assertHello(hello: any) {
  if (hello?.protocol !== PROTOCOL_VERSION) {
    throw new Error(
      `koma sdk speaks protocol ${hello?.protocol ?? "unknown"}; this backend needs ${PROTOCOL_VERSION}`,
    );
  }
  const capabilities = Array.isArray(hello.capabilities) ? hello.capabilities : [];
  const missing = REQUIRED_CAPABILITIES.filter((name) => !capabilities.includes(name));
  if (missing.length) {
    throw new Error(`koma sdk is missing required capabilities: ${missing.join(", ")}`);
  }
}

// The reply is the newest assistant message carrying text; tool-use steps
// commit empty or absent assistant messages before the final answer.
function assistantText(state: any, label: string): string {
  const turn = state?.turn;
  if (turn?.state === "failed") {
    throw new Error(`koma turn failed${turn.error ? `: ${turn.error}` : ""}`);
  }
  if (turn?.state === "interrupted") throw new Error("koma turn was interrupted");

  const messages = Array.isArray(state?.messages) ? state.messages : [];
  const final = [...messages]
    .reverse()
    .find(
      (message: any) =>
        message?.role === "assistant" &&
        typeof message.content === "string" &&
        message.content.trim(),
    );
  const text =
    final?.content.trim() ?? (typeof state?.streaming === "string" ? state.streaming.trim() : "");
  if (!text) throw new Error(`${label} returned no assistant text`);
  return text;
}

interface Waiter {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function connect(child: ChildProcess, { timeoutMs }: { timeoutMs: number }): Connection {
  let buffer = "";
  let stderr = "";
  let closed = false;
  let latest: any;
  let sawRunningTurn = false;
  let nextId = 0;
  let helloFrame: any;
  const helloWaiters: Waiter[] = [];
  const turnWaiters: Waiter[] = [];
  const pending = new Map<string, Waiter>();

  function settle(target: "hello" | "turn", outcome: { error?: Error; value?: any }) {
    const waiters = target === "hello" ? helloWaiters.splice(0) : turnWaiters.splice(0);
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      outcome.error ? waiter.reject(outcome.error) : waiter.resolve(outcome.value);
    }
  }

  function failTransport(error: Error) {
    if (closed) return;
    for (const waiter of pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    pending.clear();
    settle("hello", { error });
    settle("turn", { error });
  }

  function dispatch(frame: any) {
    if (frame?.type === "hello") {
      helloFrame = frame;
      return settle("hello", { value: frame });
    }
    if (frame?.type === "response") {
      const waiter = pending.get(frame.id);
      if (!waiter) return;
      pending.delete(frame.id);
      clearTimeout(waiter.timer);
      if (frame.error) waiter.reject(new Error(describeProtocolError(frame.error)));
      else waiter.resolve(frame.result);
      return;
    }
    if (frame?.type === "event" && frame.event === "state") {
      latest = frame.state;
      if (frame.state?.turn?.state === "running") sawRunningTurn = true;
      if (isTerminalState(latest)) settle("turn", { value: latest });
    }
  }

  // The daemon can clear the turn once the work is done; a turn that ran and
  // then vanished with a settled session is finished, not in flight.
  function isTerminalState(state: any): boolean {
    if (!state) return false;
    if (state.turn && TERMINAL_TURN_STATES.has(state.turn.state)) return true;
    return !state.turn && sawRunningTurn && state.working === false;
  }

  child.stdout?.setEncoding("utf8");
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => {
    stderr = appendCapped(stderr, chunk, MAX_STDERR_BYTES);
  });
  child.stdout?.on("data", (chunk: string) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      let frame;
      try {
        frame = JSON.parse(line);
      } catch {
        continue;
      }
      dispatch(frame);
    }
  });
  child.once("error", (error: NodeJS.ErrnoException) =>
    failTransport(new Error(String(error.message))),
  );
  child.once("close", (code: number | null, signal: string | null) =>
    failTransport(
      new Error(
        `koma sdk exited (${code ?? signal ?? "unknown"})${stderr ? `: ${tail(stderr)}` : ""}`,
      ),
    ),
  );

  function write(payload: unknown): boolean {
    if (closed || !child.stdin?.writable) return false;
    try {
      child.stdin.write(`${JSON.stringify(payload)}\n`);
      return true;
    } catch {
      return false;
    }
  }

  return {
    hello() {
      if (helloFrame) return Promise.resolve(helloFrame);
      if (closed) return Promise.reject(new Error("koma sdk connection is closed"));
      const budget = Math.min(timeoutMs, HANDSHAKE_TIMEOUT_MS);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`koma sdk handshake timed out after ${budget} ms`)),
          budget,
        );
        timer.unref?.();
        helloWaiters.push({ resolve, reject, timer });
      });
    },

    request(method: string, params: unknown) {
      if (closed) return Promise.reject(new Error("koma sdk connection is closed"));
      const id = `m${++nextId}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (pending.delete(id)) {
            reject(new Error(`koma sdk ${method} timed out after ${timeoutMs} ms`));
          }
        }, timeoutMs);
        timer.unref?.();
        pending.set(id, { resolve, reject, timer });
        if (!write({ id, method, params })) {
          pending.delete(id);
          clearTimeout(timer);
          reject(new Error(`koma sdk ${method} could not be sent`));
        }
      });
    },

    waitForTurn() {
      if (isTerminalState(latest)) return Promise.resolve(latest);
      if (closed) return Promise.reject(new Error("koma sdk connection is closed"));
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`koma turn timed out after ${timeoutMs} ms`)),
          timeoutMs,
        );
        timer.unref?.();
        turnWaiters.push({ resolve, reject, timer });
      });
    },

    write,

    detach() {
      if (closed) return;
      write({ id: `m${++nextId}`, method: "detach", params: {} });
    },

    dispose() {
      if (closed) return;
      closed = true;
      const released = new Error("koma sdk connection is closed");
      for (const waiter of pending.values()) {
        clearTimeout(waiter.timer);
        waiter.reject(released);
      }
      pending.clear();
      settle("hello", { error: released });
      settle("turn", { error: released });
      try {
        child.stdin?.end();
        child.kill("SIGTERM");
      } catch {
        // The adapter may already have exited.
      }
    },
  };
}

function describeProtocolError(error: any) {
  const code = error?.code ? `${error.code}: ` : "";
  const delivery = error?.delivery ? ` (delivery: ${error.delivery})` : "";
  return `${code}${error?.message ?? "unknown error"}${delivery}`;
}

function appendCapped(current: string, chunk: unknown, limit: number): string {
  const remaining = limit - Buffer.byteLength(current, "utf8");
  if (remaining <= 0) return current;
  const bytes = Buffer.from(String(chunk), "utf8");
  if (bytes.length <= remaining) return current + bytes.toString("utf8");
  return `${current}${bytes.subarray(0, remaining).toString("utf8")}\n[stderr truncated]`;
}

function tail(text: string): string {
  const lines = text.trim().split("\n");
  return lines.slice(-3).join(" | ");
}

function redact(text: unknown): string {
  return redactSecrets(text);
}
