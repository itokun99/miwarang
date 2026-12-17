#!/usr/bin/env bun
// Miwarang MCP stdio server: exposes miwarang_delegate, miwarang_wait, and
// miwarang_cancel over the Model Context Protocol so any MCP-speaking host
// (Claude Code, Cursor, OpenCode, ...) can reach the configured delegation
// chain without the Senpi extension host.
import { homedir } from "node:os";
import { join } from "node:path";
import pkg from "../package.json" with { type: "json" };
import { loadConfig } from "./config.ts";
import { createCommandBackend } from "./backends/command.ts";
import { createKomaBackend } from "./backends/koma.ts";
import { RunStore } from "./runs/store.ts";
import { createMiwarangService } from "./service.ts";
import { createRunTracker } from "./watch.ts";
import { redactSecrets } from "./redact.ts";
import type { MiwarangConfig, BackendConfig } from "./config.ts";
import type { BackendAdapter } from "./delegate-routing.ts";

const OPENCODE_DEFAULTS = {
  command: "opencode",
  args: ["run", "--agent", "{{agent}}"],
  promptInput: "argument" as const,
};

// Protocol versions this server speaks, newest first. A client asking for anything in
// this list is answered with the same version; anything else gets the newest we support.
const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];
const SERVER_INFO = { name: "miwarang", version: pkg.version };

function createBackends(config: MiwarangConfig, store: RunStore): Record<string, BackendAdapter> {
  const backends: Record<string, BackendAdapter> = {};
  for (const [id, backend] of Object.entries(config.backends)) {
    backends[id] = createBackend(id, backend, store);
  }
  return backends;
}

function createBackend(id: string, backend: BackendConfig, store: RunStore): BackendAdapter {
  if (backend.type === "opencode-cli") {
    return createCommandBackend({ ...OPENCODE_DEFAULTS, ...backend, id } as never, { runStore: store });
  }
  if (backend.type === "command") {
    return createCommandBackend({ ...backend, id } as never, { runStore: store });
  }
  if (backend.type === "koma-sdk") {
    return createKomaBackend({ ...backend, id }, { runStore: store });
  }
  throw new Error(`Unknown backend type ${backend.type} for ${id}`);
}

const OUTPUT_CONTRACTS = ["full", "summary", "json"] as const;
type OutputContract = (typeof OUTPUT_CONTRACTS)[number];
const SUMMARY_LIMIT = 4096;
const OUTPUT_CONTRACT_PROPERTY = {
  type: "string",
  enum: [...OUTPUT_CONTRACTS],
  description:
    "Optional. full (default) returns the text plus JSON details; summary returns the redacted text capped to the last 4 KB; json returns only the structured details.",
};

const TOOLS = [
  {
    name: "miwarang_delegate",
    description:
      "Delegate a task to the configured second-orchestrator harnesses (OpenCode CLI, Command Code, Koma) by prompt. Each harness owns its model and agent; Miwarang never selects a model.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Required unless tasks is given. Complete delegated task, preserving the original constraints and acceptance criteria." },
        tasks: {
          type: "array",
          description: "Optional fan-out: each item {prompt, backend?, hand?} runs independently; result items are ok or error in input order.",
          items: {
            type: "object",
            properties: {
              prompt: { type: "string" },
              backend: { type: "string" },
              hand: { type: "string" },
            },
            required: ["prompt"],
          },
        },
        mode: { type: "string", enum: ["foreground", "background"], description: "Optional. Defaults to foreground. Use background only for asynchronous work." },
        backend: { type: "string", description: "Optional harness override. Omit to follow the configured delegation chain." },
        cwd: { type: "string", description: "Optional absolute project directory. Omit to inherit the server's working directory." },
        hand: { type: "string", description: "Optional remote execution target. Requires a backend that declares the hand capability." },
        resume: { type: "boolean", description: "Optional. Continue the stored session given in sessionId as a new turn; requires backend resumeArgs." },
        sessionId: { type: "string", description: "Optional stored session ID to resume when resume is true." },
        output_contract: OUTPUT_CONTRACT_PROPERTY,
      },
    },
  },
  {
    name: "miwarang_wait",
    description: "Wait for delegated background work and return its final result.",
    inputSchema: {
      type: "object",
      properties: {
        runId: { type: "string", description: "Run ID returned by miwarang_delegate." },
        sessionId: { type: "string", description: "Harness session ID returned by miwarang_delegate (alternative to runId)." },
        backend: { type: "string", description: "Optional backend override." },
        output_contract: OUTPUT_CONTRACT_PROPERTY,
      },
    },
  },
  {
    name: "miwarang_cancel",
    description: "Interrupt delegated background work by its returned ID.",
    inputSchema: {
      type: "object",
      properties: {
        runId: { type: "string", description: "Run ID returned by miwarang_delegate." },
        sessionId: { type: "string", description: "Harness session ID returned by miwarang_delegate (alternative to runId)." },
        backend: { type: "string", description: "Optional backend override." },
        output_contract: OUTPUT_CONTRACT_PROPERTY,
      },
    },
  },
] as const;

function outputContract(value: unknown): OutputContract {
  if (value === undefined) return "full";
  if (typeof value === "string" && (OUTPUT_CONTRACTS as readonly string[]).includes(value)) {
    return value as OutputContract;
  }
  throw new Error(`output_contract must be one of ${OUTPUT_CONTRACTS.join(", ")}; got ${String(value)}`);
}

function toolResult(text: string, details: Record<string, unknown>, contract: OutputContract = "full") {
  if (contract === "json") {
    return { content: [{ type: "text", text: JSON.stringify(details, null, 2) }] };
  }
  if (contract === "summary") {
    const clean = redactSecrets(text);
    const body =
      clean.length > SUMMARY_LIMIT
        ? `[truncated: showing the last ${SUMMARY_LIMIT} of ${clean.length} characters]\n${clean.slice(-SUMMARY_LIMIT)}`
        : clean;
    return { content: [{ type: "text", text: body }] };
  }
  return {
    content: [{ type: "text", text: `${text}\n\n${JSON.stringify(details, null, 2)}` }],
  };
}

async function main() {
  const configPath = process.env.MIWARANG_CONFIG ?? join(homedir(), ".config/miwarang/config.json");
  const config = await loadConfig(configPath);
  const store = new RunStore({ directory: config.runsDirectory });
  for (const record of await store.list()) {
    if (typeof record.pid === "number" && !["completed", "failed", "cancelled"].includes(record.state as string)) {
      let alive = true;
      try {
        process.kill(record.pid, 0);
      } catch (error) {
        alive = (error as NodeJS.ErrnoException).code === "EPERM";
      }
      if (!alive) {
        await store.update(record.id, {
          state: "failed",
          lastState: record.state,
          finishedAt: new Date().toISOString(),
        });
      }
    }
  }
  const tracker = createRunTracker({
    readCommandState: async (id) => (await store.get(id))?.state as string | undefined,
  });
  const service = createMiwarangService({ config, backends: createBackends(config, store), tracker, store });

  interface PendingRequest {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  }
  const pending = new Map<number, PendingRequest>();
  const inflight = new Map<number, AbortController>();
  let nextId = 1;

  function notify(method: string, params: Record<string, unknown>) {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  }

  function reply(id: number | null, message: Record<string, unknown>) {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, ...message })}\n`);
  }

  async function handleRequest(method: string, params: any): Promise<unknown> {
    if (method === "initialize") {
      const requested = params?.protocolVersion;
      const negotiated = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : PROTOCOL_VERSION;
      return {
        protocolVersion: negotiated,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      };
    }
    if (method === "tools/list") {
      return { tools: TOOLS };
    }
    if (method === "tools/call") {
      const name = params?.name;
      const args = params?.arguments ?? {};
      const contract = outputContract(args.output_contract);
      const ctx = { cwd: process.cwd() };
      const signal = params?.signal as AbortSignal | undefined;
      const progressToken = params?.progressToken;
      let progress = 0;
      const onUpdate =
        progressToken !== undefined
          ? (delta: string) => {
              progress += 1;
              notify("notifications/progress", {
                progressToken,
                progress,
                message: redactSecrets(delta),
              });
            }
          : undefined;
      if (name === "miwarang_delegate") {
        if (signal?.aborted) throw new Error("Delegated run cancelled");
        const { text, details } = await service.delegate({ ...args, signal, onUpdate }, ctx);
        return toolResult(text, details, contract);
      }
      if (name === "miwarang_wait") {
        const { text, details } = await service.wait(args, ctx);
        return toolResult(text, details, contract);
      }
      if (name === "miwarang_cancel") {
        const { text, details } = await service.cancel(args, ctx);
        return toolResult(text, details, contract);
      }
      throw new Error(`Unknown tool ${name}`);
    }
    throw new Error(`Method not supported: ${method}`);
  }

  process.stdin.setEncoding("utf8");
  let buffer = "";
  process.stdin.on("data", (chunk: string) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      let frame: any;
      try {
        frame = JSON.parse(line);
      } catch {
        continue;
      }
      const { id, method, params } = frame ?? {};
      if (method === "notifications/cancelled") {
        const target = params?.requestId;
        if (typeof target === "number") inflight.get(target)?.abort();
        continue;
      }
      if (method === "notifications/initialized" || method?.startsWith("notifications/")) continue;
      if (method === "ping") {
        if (id !== undefined) reply(id, { result: {} });
        continue;
      }
      const controller = new AbortController();
      const progressToken = method === "tools/call" ? params?._meta?.progressToken : undefined;
      const requestParams =
        method === "tools/call" ? { ...params, signal: controller.signal, progressToken } : params;
      const request = handleRequest(method, requestParams);
      if (id === undefined || id === null) continue;
      inflight.set(id, controller);
      const pendingEntry = { resolve: () => {}, reject: () => {} } as PendingRequest;
      pending.set(id, pendingEntry);
      request.then(
        (result) => {
          pending.delete(id);
          inflight.delete(id as number);
          reply(id, { result });
        },
        (error: Error) => {
          pending.delete(id);
          inflight.delete(id as number);
          const cancelled = controller.signal.aborted;
          reply(id, { error: { code: cancelled ? -32800 : -32603, message: cancelled ? "Request cancelled" : error.message } });
        },
      );
    }
  });
  process.stdin.resume();
}

main().catch((error) => {
  console.error(String((error as Error).stack ?? error));
  process.exit(1);
});
