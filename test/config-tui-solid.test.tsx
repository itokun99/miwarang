import { describe, expect, test } from "bun:test";
import { createSolidApp } from "../src/config-tui/app.tsx";

describe("config-tui solid shell", () => {
  test("renders the main screen with tabs, backend list and field values", async () => {
    const { testRender } = await import("@opentui/solid");
    const disk = {
      backends: { opencode: { type: "opencode-cli" as const, command: "opencode", args: ["run"], timeoutMs: 900000 } },
      delegation: ["opencode"],
    };
    const App = await createSolidApp({
      configPath: "/tmp/probe.json",
      disk,
      deps: { load: async () => disk, save: async () => ({ ok: true, path: "/tmp/probe.json", backedUp: false }), exists: () => false },
    });
    const setup = await testRender(() => <App />, { width: 100, height: 30 });
    try {
      const frame = await setup.waitForFrame((f: string) => f.includes("timeoutMs"));
      expect(frame).toContain("Backends");
      expect(frame).toContain("Delegation");
      expect(frame).toContain("opencode");
      expect(frame).toContain("timeoutMs");
      expect(frame).toContain("900000");
    } finally {
      await setup.dispose();
    }
  });
});
