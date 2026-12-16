import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseOptions, runConfigCommand } from "../src/config-tui/index.ts";

const sample = {
  backends: { oc: { type: "opencode-cli", command: "opencode", args: ["run"] } },
  delegation: ["oc"],
};

async function capture(fn: () => Promise<number>) {
  const out: string[] = [];
  const origLog = console.log;
  const origErr = console.error;
  console.log = (...a: unknown[]) => out.push(a.join(" "));
  console.error = (...a: unknown[]) => out.push(a.join(" "));
  try {
    const code = await fn();
    return { code, out: out.join("\n") };
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
}

describe("miwarang config command", () => {
  test("parseOptions reads the flags", () => {
    expect(parseOptions(["--check"])).toEqual({ check: true, json: false, edit: false });
    expect(parseOptions([])).toEqual({ check: false, json: false, edit: false });
  });

  test("--check passes a valid config", async () => {
    const dir = await mkdtemp(join(tmpdir(), "miwarang-cli-"));
    const path = join(dir, "config.json");
    await writeFile(path, JSON.stringify(sample), "utf8");
    process.env.MIWARANG_CONFIG = path;
    const { code, out } = await capture(() => runConfigCommand(["--check"]));
    expect(code).toBe(0);
    expect(out).toContain("ok");
  });

  test("--check fails an invalid config with the validator message", async () => {
    const dir = await mkdtemp(join(tmpdir(), "miwarang-cli-"));
    const path = join(dir, "config.json");
    await writeFile(path, JSON.stringify({ ...sample, delegation: ["ghost"] }), "utf8");
    process.env.MIWARANG_CONFIG = path;
    const { code, out } = await capture(() => runConfigCommand(["--check"]));
    expect(code).toBe(1);
    expect(out).toContain("unknown backend ghost");
  });

  test("--json prints the effective config", async () => {
    const dir = await mkdtemp(join(tmpdir(), "miwarang-cli-"));
    const path = join(dir, "config.json");
    await writeFile(path, JSON.stringify(sample), "utf8");
    process.env.MIWARANG_CONFIG = path;
    const { code, out } = await capture(() => runConfigCommand(["--json"]));
    expect(code).toBe(0);
    expect(JSON.parse(out).delegation).toEqual(["oc"]);
  });

  test("non-TTY without a flag validates instead of rendering", async () => {
    const dir = await mkdtemp(join(tmpdir(), "miwarang-cli-"));
    const path = join(dir, "config.json");
    await writeFile(path, JSON.stringify(sample), "utf8");
    process.env.MIWARANG_CONFIG = path;
    const { code } = await capture(() => runConfigCommand([], { load: async () => JSON.parse(await readFile(path, "utf8")), isTTY: false }));
    expect(code).toBe(0);
  });

  test("a missing config is reported with the path", async () => {
    process.env.MIWARANG_CONFIG = "/tmp/definitely-missing-miwarang.json";
    const { code, out } = await capture(() => runConfigCommand(["--check"]));
    expect(code).toBe(1);
    expect(out).toContain("not found");
  });
});
