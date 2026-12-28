// Detached parent of a background command. It outlives the MCP server: it
// relays the command's stdout/stderr to the server pipes, forwards SIGTERM as
// cancellation, and writes the command's final exit state to `<runId>.result.json`
// so a restarted server can resolve the run truthfully.
export const RUN_SUPERVISOR_SCRIPT = String.raw`
const { spawn } = require("node:child_process");
const fsp = require("node:fs/promises");

const MAX_CAPTURE_BYTES = 1024 * 1024;
const CANCEL_GRACE_MS = 2000;

const appendCapped = (current, chunk) => {
  const remaining = MAX_CAPTURE_BYTES - Buffer.byteLength(current, "utf8");
  if (remaining <= 0) return current;
  const bytes = Buffer.from(chunk, "utf8");
  if (bytes.length <= remaining) return current + bytes.toString("utf8");
  return current + bytes.subarray(0, remaining).toString("utf8") + "\n[output truncated]";
};

const redact = (text, patterns) => {
  let value = String(text || "");
  for (const p of patterns) {
    value = value.replace(new RegExp(p.source, p.flags), "$1[redacted]");
  }
  return value;
};

const atomicWrite = async (path, value) => {
  const temp = path + ".tmp";
  await fsp.writeFile(temp, JSON.stringify(value), { encoding: "utf8", mode: 0o600 });
  await fsp.rename(temp, path);
};

const killGroup = (child, signal) => {
  try {
    if (process.platform !== "win32" && child.pid) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
};

const readStdin = async () => {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
};

const run = async () => {
  const [specArg, resultPath, startedPath] = process.argv.slice(1);
  let spec;
  if (specArg.trim().startsWith("{")) {
    spec = JSON.parse(specArg);
  } else {
    spec = JSON.parse(await fsp.readFile(specArg, "utf8"));
    await fsp.rm(specArg, { force: true });
  }

  const input = await readStdin();
  const child = spawn(spec.command, spec.args, {
    cwd: spec.cwd,
    detached: process.platform !== "win32",
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });

  let stdout = "";
  let stderr = "";
  let cancelled = false;
  let settled = false;

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdout = appendCapped(stdout, chunk);
    try { process.stdout.write(chunk); } catch {}
  });
  child.stderr.on("data", (chunk) => {
    stderr = appendCapped(stderr, chunk);
    try { process.stderr.write(chunk); } catch {}
  });
  process.stdout.on("error", () => {});
  process.stderr.on("error", () => {});

  const writeFinal = async (state) => {
    await atomicWrite(resultPath, state);
  };

  child.on("spawn", async () => {
    await atomicWrite(startedPath, { pid: child.pid }).catch(() => {});
  });

  child.on("error", async (error) => {
    if (settled) return;
    settled = true;
    await writeFinal({
      exitCode: 1,
      signal: null,
      cancelled,
      spawnFailed: true,
      resultText: redact(stdout.trim(), spec.patterns || []),
      errorText: redact(error.message, spec.patterns || []),
    }).catch(() => {});
    process.exit(0);
  });

  child.on("close", async (code, signal) => {
    if (settled) return;
    settled = true;
    await writeFinal({
      exitCode: Number.isInteger(code) ? code : signal ? 1 : 0,
      signal: signal || null,
      cancelled,
      resultText: redact(stdout.trim(), spec.patterns || []),
      errorText: redact(stderr.trim(), spec.patterns || []),
    }).catch(() => {});
    process.exit(0);
  });

  const onSignal = () => {
    cancelled = true;
    killGroup(child, "SIGTERM");
    const escalation = setTimeout(() => killGroup(child, "SIGKILL"), CANCEL_GRACE_MS);
    escalation.unref();
  };
  process.on("SIGTERM", onSignal);
  process.on("SIGINT", onSignal);

  if (child.stdin) child.stdin.end(input);
};

run().catch((error) => {
  process.stderr.write(String((error && error.stack) || error) + "\n");
  process.exit(1);
});
`;
