// `miwarang doctor`: one line per check plus a summary; exit 1 when a check fails.
import { access, readFile, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export type CheckStatus = "ok" | "warn" | "fail";

export interface DoctorCheck {
  name: string;
  status: CheckStatus;
  detail: string;
}

export interface DoctorReport {
  checks: DoctorCheck[];
  failed: number;
  warned: number;
}

function configPath(): string {
  return process.env.MIWARANG_CONFIG ?? join(homedir(), ".config/miwarang/config.json");
}

function runsDefault(): string {
  return join(homedir(), ".local/state/miwarang/runs");
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function which(binary: string): Promise<string | undefined> {
  try {
    const { stdout } = await run(process.platform === "win32" ? "where" : "which", [binary]);
    return stdout.trim().split("\n")[0] || undefined;
  } catch {
    return undefined;
  }
}

// `nc` is also BSD netcat on macOS. A backend configured with the bare `nc` command is
// almost always meant to be Nanocode, so warn with the fix instead of silently running netcat.
function ncCollisionDetail(binary: string, found: string): string | undefined {
  if (binary !== "nc") return undefined;
  if (/(^|\/)nanocode$/.test(found) || found.includes("nanocode")) return undefined;
  return `${binary} resolves to ${found} - that is likely netcat, not Nanocode. Use \`nanocode\` or set NANOCODE_NC=0 to drop the nc alias.`;
}

export async function runDoctor(): Promise<DoctorReport> {
  const checks: DoctorCheck[] = [];

  checks.push({
    name: "bun runtime",
    status: typeof process.versions.bun === "string" ? "ok" : "fail",
    detail:
      typeof process.versions.bun === "string"
        ? `bun ${process.versions.bun}`
        : "Miwarang runs on Bun 1.4+; install it from https://bun.sh",
  });

  let config: any;
  const path = configPath();
  try {
    config = JSON.parse(await readFile(path, "utf8"));
    checks.push({ name: "config", status: "ok", detail: path });
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException)?.code === "ENOENT";
    checks.push({
      name: "config",
      status: "fail",
      detail: missing
        ? `not found at ${path}; run \`npx miwarang init\``
        : `${path}: ${(error as Error).message}`,
    });
  }

  if (config) {
    try {
      const { validateConfig } = await import("./config.ts");
      validateConfig(config);
      checks.push({ name: "config shape", status: "ok", detail: `v2, ${Object.keys(config.backends ?? {}).length} backend(s)` });
    } catch (error) {
      checks.push({ name: "config shape", status: "fail", detail: (error as Error).message });
    }
  }

  const backends = config?.backends ?? {};
  for (const [id, backend] of Object.entries<any>(backends)) {
    const binary = typeof backend.command === "string" ? backend.command.split(/\s+/)[0] : undefined;
    if (!binary) {
      checks.push({ name: `backend ${id}`, status: "warn", detail: "no command configured" });
      continue;
    }
    const found = await which(binary);
    const collision = found ? ncCollisionDetail(binary, found) : undefined;
    checks.push({
      name: `backend ${id}`,
      status: collision ? "warn" : found ? "ok" : "fail",
      detail: collision ?? (found ? `${binary} at ${found} (type ${backend.type})` : `${binary} not found on PATH (type ${backend.type})`),
    });
  }

  const channel = config?.delegation;
  checks.push({
    name: "delegation chain",
    status: Array.isArray(channel) && channel.length ? "ok" : "fail",
    detail: Array.isArray(channel) && channel.length ? channel.join(" -> ") : "config.delegation is empty",
  });

  const runsDir = config?.runsDirectory ?? runsDefault();
  try {
    await import("node:fs/promises").then(({ mkdir }) => mkdir(runsDir, { recursive: true, mode: 0o700 }));
    const info = await stat(runsDir);
    const mode = (info.mode & 0o777).toString(8);
    const tooOpen = process.platform !== "win32" && (info.mode & 0o077) !== 0;
    checks.push({
      name: "run directory",
      status: tooOpen ? "warn" : "ok",
      detail: `${runsDir} (mode ${mode})${tooOpen ? " - should be 700" : ""}`,
    });
  } catch (error) {
    checks.push({ name: "run directory", status: "fail", detail: `${runsDir}: ${(error as Error).message}` });
  }

  const home = process.env.MIWARANG_HOME ?? homedir();
  const hosts: Array<[string, string]> = [
    ["Senpi/OMO extension", join(home, ".omo", "agent", "extensions", "miwarang", "extension.ts")],
    ["Pi extension", join(home, ".pi", "agent", "extensions", "miwarang.js")],
    ["OpenCode plugin", join(home, ".config", "opencode", "plugins", "miwarang")],
    ["Claude Code MCP", join(home, ".claude", "claude.json")],
  ];
  const installed: string[] = [];
  for (const [label, path] of hosts) {
    if (await fileExists(path)) installed.push(label);
  }
  checks.push({
    name: "host installs",
    status: installed.length ? "ok" : "warn",
    detail: installed.length ? installed.join(", ") : "no host artifact found; run `npx miwarang init --target <host>`",
  });

  const failed = checks.filter((c) => c.status === "fail").length;
  const warned = checks.filter((c) => c.status === "warn").length;
  return { checks, failed, warned };
}

export function formatDoctorReport(report: DoctorReport): string {
  const icon = { ok: "ok  ", warn: "warn", fail: "FAIL" } as const;
  const lines = report.checks.map((c) => `${icon[c.status]}  ${c.name}: ${c.detail}`);
  const summary =
    report.failed > 0
      ? `${report.failed} check(s) failed${report.warned ? `, ${report.warned} warning(s)` : ""}`
      : report.warned > 0
        ? `ready, ${report.warned} warning(s)`
        : "ready - all checks passed";
  return [...lines, "", summary].join("\n");
}

if (import.meta.main) {
  const report = await runDoctor();
  console.log(formatDoctorReport(report));
  process.exit(report.failed > 0 ? 1 : 0);
}
