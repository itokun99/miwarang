import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function freshHome() {
  const dir = await mkdtemp(join(tmpdir(), "miwarang-install-"));
  process.env.MIWARANG_HOME = dir;
  return dir;
}

describe("installer server entries", () => {
  test("the Claude Code entry carries no unexpanded env placeholder", async () => {
    const dir = await freshHome();
    const { runInstall } = await import("../src/installer.ts");
    const written = await runInstall("claude-code", { global: true });
    expect(written.length).toBeGreaterThan(0);
    const json = JSON.parse(await readFile(join(dir, ".claude", "claude.json"), "utf8"));
    const server = json.mcpServers.miwarang;
    expect(JSON.stringify(server)).not.toContain("${");
    expect(server.env).toBeUndefined();
    expect(server.command).toBeTruthy();
    expect(Array.isArray(server.args)).toBe(true);
  });

  test("the MCP snippet carries no unexpanded env placeholder", async () => {
    await freshHome();
    const { mcpSnippet } = await import("../src/installer.ts");
    expect(mcpSnippet()).not.toContain("${");
  });
});
