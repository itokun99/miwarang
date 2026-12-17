import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const originalPath = process.env.PATH ?? "";

async function withHome(configBody: unknown | null) {
  const dir = await mkdtemp(join(tmpdir(), "miwarang-doctor-"));
  const bin = join(dir, "bin");
  await mkdir(bin, { recursive: true });
  const configPath = join(dir, "config.json");
  if (configBody !== null) await writeFile(configPath, JSON.stringify(configBody));
  process.env.MIWARANG_HOME = dir;
  process.env.MIWARANG_CONFIG = configPath;
  process.env.PATH = `${bin}${delimiter}${originalPath}`;
  return { dir, bin, configPath };
}

async function fakeBinary(bin: string, name: string) {
  const path = join(bin, name);
  await writeFile(path, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  return path;
}

describe("miwarang doctor", () => {
  test("reports a missing config as a failure with the init hint", async () => {
    const { runDoctor, formatDoctorReport } = await import("../src/doctor.ts");
    const { dir } = await withHome(null);
    const report = await runDoctor();
    const configCheck = report.checks.find((c) => c.name === "config");
    expect(configCheck?.status).toBe("fail");
    expect(configCheck?.detail).toContain("npx miwarang init");
    expect(report.failed).toBeGreaterThan(0);
    expect(formatDoctorReport(report)).toContain("FAIL");
    process.env.MIWARANG_HOME = dir;
  });

  test("flags a backend whose binary is not on PATH", async () => {
    const { runDoctor } = await import("../src/doctor.ts");
    await withHome({
      backends: {
        ghost: { type: "command", command: "miwarang-no-such-binary-xyz", args: [], timeoutMs: 1000 },
      },
      delegation: ["ghost"],
    });
    const report = await runDoctor();
    const backend = report.checks.find((c) => c.name === "backend ghost");
    expect(backend?.status).toBe("fail");
    expect(backend?.detail).toContain("not found on PATH");
  });

  test("passes the config shape and chain checks for a valid config", async () => {
    const { runDoctor, formatDoctorReport } = await import("../src/doctor.ts");
    await withHome({
      backends: {
        echo: { type: "command", command: "echo", args: ["ok"], promptInput: "argument", timeoutMs: 1000 },
      },
      delegation: ["echo"],
    });
    const report = await runDoctor();
    expect(report.checks.find((c) => c.name === "config shape")?.status).toBe("ok");
    expect(report.checks.find((c) => c.name === "delegation chain")?.status).toBe("ok");
    expect(report.checks.find((c) => c.name === "backend echo")?.status).toBe("ok");
    expect(formatDoctorReport(report)).toContain("delegation chain: echo");
  });

  test("warns when the nc alias resolves to netcat instead of nanocode", async () => {
    const { runDoctor } = await import("../src/doctor.ts");
    const { bin } = await withHome({
      backends: {
        ncbackend: { type: "command", command: "nc", args: ["-l"], promptInput: "argument", timeoutMs: 1000 },
      },
      delegation: ["ncbackend"],
    });
    await fakeBinary(bin, "nc");
    const report = await runDoctor();
    const backend = report.checks.find((c) => c.name === "backend ncbackend");
    expect(backend?.status).toBe("warn");
    expect(backend?.detail).toContain("netcat");
    expect(backend?.detail).toContain("NANOCODE_NC=0");
  });

  test("accepts nc when the resolved binary is nanocode", async () => {
    const { runDoctor } = await import("../src/doctor.ts");
    const { bin } = await withHome({
      backends: {
        ncbackend: { type: "command", command: "nc", args: [], promptInput: "argument", timeoutMs: 1000 },
      },
      delegation: ["ncbackend"],
    });
    await mkdir(join(bin, "nanocode"), { recursive: true });
    await fakeBinary(join(bin, "nanocode"), "nc");
    process.env.PATH = `${join(bin, "nanocode")}${delimiter}${process.env.PATH}`;
    const report = await runDoctor();
    const backend = report.checks.find((c) => c.name === "backend ncbackend");
    expect(backend?.status).toBe("ok");
  });
});
