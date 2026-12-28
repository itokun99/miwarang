import { describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SERVER = new URL("../src/mcp-server.ts", import.meta.url).pathname;

interface Frame {
  id?: number;
  method?: string;
  params?: any;
  result?: any;
  error?: { code: number; message: string };
}

function startServer(configPath: string) {
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, MIWARANG_CONFIG: configPath },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });
  child.on("exit", (code, signal) => {
    if (code !== 0 && code !== null) {
      process.stderr.write(`mcp server exited ${code} (${signal ?? "no signal"}): ${stderr}\n`);
    }
  });
  child.stdout.setEncoding("utf8");
  const frames: Frame[] = [];
  let buffer = "";
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line) frames.push(JSON.parse(line));
    }
  });
  const send = (frame: Record<string, unknown>) => child.stdin.write(`${JSON.stringify(frame)}\n`);
  return { child, frames, send };
}

async function until(predicate: () => boolean, timeoutMs = 8000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("timed out waiting for MCP frame");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function frame(frames: Frame[], id: number): Frame {
  const found = frames.find((f) => f.id === id);
  if (!found) throw new Error(`no MCP frame with id ${id}`);
  return found;
}

async function makeConfig(extra: Record<string, unknown> = {}) {
  const dir = await mkdtemp(join(tmpdir(), "miwarang-mcp-"));
  const configPath = join(dir, "config.json");
  const runsDirectory = extra.runsDirectory ?? join(dir, "runs");
  await writeFile(
    configPath,
    JSON.stringify({
      runsDirectory,
      backends: {
        echo: { type: "command", command: "echo", args: ["MCP_OK"], promptInput: "argument", timeoutMs: 5000 },
        noisy: {
          type: "command",
          command: process.execPath,
          args: ["-e", "process.stdout.write('A'.repeat(6000) + ' sk-abcdefgh12345678')"],
          promptInput: "argument",
          timeoutMs: 15000,
        },
        ...(extra.backends as Record<string, unknown> | undefined),
      },
      delegation: (extra.delegation as string[] | undefined) ?? ["echo"],
    }),
  );
  return configPath;
}

describe("miwarang MCP stdio server", () => {
  test("answers initialize, tools/list, and a delegate call through the configured chain", async () => {
    const configPath = await makeConfig();
    const { child, frames, send } = startServer(configPath);

    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } });
    await until(() => frames.some((f) => f.id === 1));
    expect(frames.find((f) => f.id === 1).result.serverInfo.name).toBe("miwarang");
    expect(frames.find((f) => f.id === 1)?.result.protocolVersion).toBe("2024-11-05");

    // A client asking for the newest supported revision is answered with that revision.
    send({ jsonrpc: "2.0", id: 11, method: "initialize", params: { protocolVersion: "2025-11-25" } });
    await until(() => frames.some((f) => f.id === 11));
    expect(frames.find((f) => f.id === 11)?.result.protocolVersion).toBe("2025-11-25");

    // An unknown revision gets the newest we support, not an echo of the request.
    send({ jsonrpc: "2.0", id: 12, method: "initialize", params: { protocolVersion: "1999-01-01" } });
    await until(() => frames.some((f) => f.id === 12));
    expect(frames.find((f) => f.id === 12)?.result.protocolVersion).toBe("2025-11-25");

    send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    await until(() => frames.some((f) => f.id === 2));
    const names = frames.find((f) => f.id === 2).result.tools.map((tool: any) => tool.name);
    expect(names).toEqual(["miwarang_delegate", "miwarang_wait", "miwarang_cancel"]);

    send({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "miwarang_delegate", arguments: { prompt: "Say hi", cwd: process.cwd() } },
    });
    await until(() => frames.some((f) => f.id === 3));
    const payload = frames.find((f) => f.id === 3).result;
    expect(payload.content[0].text).toContain("MCP_OK");
    expect(payload.content[0].text).toContain('"version": 1');

    child.kill("SIGTERM");
  }, 10000);

  test("reports tool errors as JSON-RPC errors", async () => {
    const configPath = await makeConfig();
    const { child, frames, send } = startServer(configPath);
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    await until(() => frames.some((f) => f.id === 1));
    send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "miwarang_wait", arguments: { runId: "" } } });
    await until(() => frames.some((f) => f.id === 2));
    expect(frames.find((f) => f.id === 2).error.message).toMatch(/sessionId or runId/);
    child.kill("SIGTERM");
  }, 10000);

  test("advertises output_contract and sessionId on the tool schemas", async () => {
    const configPath = await makeConfig();
    const { child, frames, send } = startServer(configPath);
    send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    await until(() => frames.some((f) => f.id === 1));
    const tools = frame(frames, 1).result.tools;
    const byName = Object.fromEntries(tools.map((t: any) => [t.name, t.inputSchema.properties]));
    expect(byName.miwarang_delegate.output_contract.enum).toEqual(["full", "summary", "json"]);
    expect(byName.miwarang_wait.sessionId.type).toBe("string");
    expect(byName.miwarang_cancel.sessionId.type).toBe("string");
    expect(byName.miwarang_wait.required).toBeUndefined();
    child.kill("SIGTERM");
  }, 10000);

  test("output_contract json returns only the structured details", async () => {
    const configPath = await makeConfig();
    const { child, frames, send } = startServer(configPath);
    send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "miwarang_delegate", arguments: { prompt: "hi", output_contract: "json" } } });
    await until(() => frames.some((f) => f.id === 1));
    const text = frame(frames, 1).result.content[0].text;
    const parsed = JSON.parse(text);
    expect(parsed.version).toBe(1);
    expect(parsed.backend).toBe("echo");
    expect(text).not.toContain("MCP_OK");
    child.kill("SIGTERM");
  }, 10000);

  test("output_contract summary caps long output and redacts secrets", async () => {
    const configPath = await makeConfig({ delegation: ["noisy"] });
    const { child, frames, send } = startServer(configPath);
    send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "miwarang_delegate", arguments: { prompt: "hi", output_contract: "summary" } } });
    await until(() => frames.some((f) => f.id === 1), 15000);
    const text = frame(frames, 1).result.content[0].text;
    expect(text).toContain("[truncated");
    expect(text.length).toBeLessThan(4300);
    expect(text).not.toContain("sk-abcdefgh12345678");
    expect(text).toContain("sk-[redacted]");
    child.kill("SIGTERM");
  }, 20000);

  test("rejects an unknown output_contract", async () => {
    const configPath = await makeConfig();
    const { child, frames, send } = startServer(configPath);
    send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "miwarang_delegate", arguments: { prompt: "hi", output_contract: "xml" } } });
    await until(() => frames.some((f) => f.id === 1));
    expect(frame(frames, 1).error?.message).toMatch(/output_contract must be one of/);
    child.kill("SIGTERM");
  }, 10000);

  test("wait accepts the sessionId of a background run", async () => {
    const configPath = await makeConfig();
    const { child, frames, send } = startServer(configPath);
    send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "miwarang_delegate", arguments: { prompt: "hi", mode: "background" } } });
    await until(() => frames.some((f) => f.id === 1));
    const details = frame(frames, 1).result.content[0].text;
    const runId = JSON.parse(details.slice(details.indexOf("{"))).runId;
    expect(runId).toMatch(/^run_/);
    send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "miwarang_wait", arguments: { sessionId: runId } } });
    await until(() => frames.some((f) => f.id === 2), 10000);
    expect(frame(frames, 2).error).toBeUndefined();
    expect(frame(frames, 2).result.content[0].text).toContain("MCP_OK");
    child.kill("SIGTERM");
  }, 20000);
  test("cancels an in-flight foreground call and replies with a cancelled error", async () => {
    const marker = join(await mkdtemp(join(tmpdir(), "miwarang-cancel-")), "pid");
    const configPath = await makeConfig({
      backends: {
        slow: {
          type: "command",
          command: process.execPath,
          args: [
            "-e",
            `require('fs').writeFileSync(${JSON.stringify(marker)}, String(process.pid)); setTimeout(() => {}, 60000)`,
          ],
          promptInput: "argument",
          timeoutMs: 60000,
        },
      },
      delegation: ["slow"],
    });
    const { child, frames, send } = startServer(configPath);
    send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "miwarang_delegate", arguments: { prompt: "wait" } } });
    const { existsSync, readFileSync } = await import("node:fs");
    await until(() => existsSync(marker), 5000);
    const pid = Number(readFileSync(marker, "utf8"));
    send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } });
    await until(() => frames.some((f) => f.id === 1), 5000);
    expect(frame(frames, 1).error?.message).toMatch(/cancelled/i);
    await until(() => {
      try {
        process.kill(pid, 0);
        return false;
      } catch {
        return true;
      }
    }, 5000);
    child.kill("SIGTERM");
  }, 20000);
  test("emits progress notifications carrying the client token", async () => {
    const configPath = await makeConfig();
    const { child, frames, send } = startServer(configPath);
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "miwarang_delegate", arguments: { prompt: "hi" }, _meta: { progressToken: "tok-123" } },
    });
    await until(() => frames.some((f) => f.id === 1));
    const progress = frames.filter((f) => f.method === "notifications/progress");
    expect(progress.length).toBeGreaterThan(0);
    expect(progress.every((f) => f.params.progressToken === "tok-123")).toBe(true);
    child.kill("SIGTERM");
  }, 15000);
  test("fan-out runs tasks independently and preserves input order with partial errors", async () => {
    const configPath = await makeConfig({
      backends: {
        good: { type: "command", command: "echo", args: ["OK"], promptInput: "argument" },
        bad: { type: "command", command: process.execPath, args: ["-e", "process.exit(3)"], promptInput: "argument" },
      },
      delegation: ["good"],
    });
    const { child, frames, send } = startServer(configPath);
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "miwarang_delegate",
        arguments: {
          tasks: [
            { prompt: "first" },
            { prompt: "second", backend: "bad" },
            { prompt: "third" },
          ],
          output_contract: "json",
        },
      },
    });
    await until(() => frames.some((f) => f.id === 1), 10000);
    const result = JSON.parse(frame(frames, 1).result.content[0].text);
    expect(result.tasks.map((t: any) => t.ok)).toEqual([true, false, true]);
    expect(result.tasks[1].error).toMatch(/exit code 3/);
    expect(result.succeeded).toBe(2);
    expect(result.failed).toBe(1);
    child.kill("SIGTERM");
  }, 20000);
  test("a background run survives a server restart and wait returns its real final state", async () => {
    const configPath = await makeConfig({
      backends: {
        sleeper: {
          type: "command",
          command: process.execPath,
          args: ["-e", "setTimeout(() => { console.log('SLEEPER_DONE'); }, 1500)"],
          promptInput: "argument",
          timeoutMs: 10000,
        },
      },
      delegation: ["sleeper"],
    });
    const first = startServer(configPath);
    first.send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "miwarang_delegate", arguments: { prompt: "hi", mode: "background" } } });
    await until(() => first.frames.some((f) => f.id === 1));
    const details = first.frames[0].result.content[0].text;
    const runId = JSON.parse(details.slice(details.indexOf("{"))).runId;
    const { readFileSync } = await import("node:fs");
    const { join: pathJoin } = await import("node:path");
    const dir = JSON.parse(readFileSync(configPath, "utf8")).runsDirectory;
    await until(() => {
      try {
        return typeof JSON.parse(readFileSync(pathJoin(dir, `${runId}.json`), "utf8")).pid === "number";
      } catch {
        return false;
      }
    }, 5000);
    first.child.kill("SIGKILL");
    await new Promise((resolve) => first.child.once("exit", resolve));
    const second = startServer(configPath);
    second.send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "miwarang_wait", arguments: { runId } } });
    await until(() => second.frames.some((f) => f.id === 2), 15000);
    const bodyText = frame(second.frames, 2).result.content[0].text;
    const body = JSON.parse(bodyText.slice(bodyText.indexOf("{")));
    expect(body.state).toBe("completed");
    expect(body.text).toContain("SLEEPER_DONE");
    second.child.kill("SIGTERM");
  }, 30000);

  test("a dead background run without a supervisor result is failed with its last state", async () => {
    const configPath = await makeConfig();
    const config = JSON.parse(await (await import("node:fs/promises")).readFile(configPath, "utf8"));
    const runId = "run_00000000-0000-4000-8000-000000000000";
    await (await import("node:fs/promises")).mkdir(config.runsDirectory, { recursive: true });
    await writeFile(
      join(config.runsDirectory, `${runId}.json`),
      JSON.stringify({ id: runId, backend: "echo", state: "running", pid: 999999 }),
    );
    const { child, frames, send } = startServer(configPath);
    send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "miwarang_wait", arguments: { runId } } });
    await until(() => frames.some((f) => f.id === 1), 10000);
    const text = frame(frames, 1).result.content[0].text;
    const body = JSON.parse(text.slice(text.indexOf("{")));
    expect(body.state).toBe("failed");
    expect(body.lastState).toBe("running");
    child.kill("SIGTERM");
  }, 20000);
});
