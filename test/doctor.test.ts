import { describe, expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function withHome(configBody: unknown | null) {
  const dir = await mkdtemp(join(tmpdir(), "miwarang-doctor-"));
  const configPath = join(dir, "config.json");
  if (configBody !== null) await writeFile(configPath, JSON.stringify(configBody));
  process.env.MIWARANG_HOME = dir;
  process.env.MIWARANG_CONFIG = configPath;
  return { dir, configPath };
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
});
