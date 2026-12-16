import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveDraft } from "../src/config-tui/save.ts";
import { createDraft, setField, validateDraft } from "../src/config-tui/model.ts";
import type { MiwarangConfig } from "../src/config.ts";

const sample = (): MiwarangConfig => ({
  backends: { oc: { type: "opencode-cli", command: "opencode", args: ["run"] } },
  delegation: ["oc"],
});

async function withDir(fn: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "miwarang-save-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("config-tui save", () => {
  test("writes the draft and keeps one backup", async () => {
    await withDir(async (dir) => {
      const path = join(dir, "config.json");
      await writeFile(path, JSON.stringify(sample()), "utf8");
      const state = { backedUp: false };
      const draft = setField(createDraft(sample()), { backend: "oc", field: "timeoutMs" }, 1000);
      const first = await saveDraft(draft, path, state);
      expect(first.ok).toBe(true);
      const written = JSON.parse(await readFile(path, "utf8"));
      expect(written.backends.oc.timeoutMs).toBe(1000);
      expect(existsSync(`${path}.bak`)).toBe(true);
      const second = await saveDraft(setField(draft, { backend: "oc", field: "agent" }, "x"), path, state);
      expect(second.ok).toBe(true);
      const backup = JSON.parse(await readFile(`${path}.bak`, "utf8"));
      expect(backup.backends.oc.timeoutMs).toBeUndefined();
    });
  });

  test("an invalid draft never touches disk", async () => {
    await withDir(async (dir) => {
      const path = join(dir, "config.json");
      await writeFile(path, JSON.stringify(sample()), "utf8");
      const broken = { ...sample(), delegation: ["ghost"] };
      expect(validateDraft(broken).ok).toBe(false);
      const result = await saveDraft(broken as any, path, { backedUp: false });
      expect(result.ok).toBe(false);
      expect(JSON.parse(await readFile(path, "utf8")).delegation).toEqual(["oc"]);
      expect(existsSync(`${path}.bak`)).toBe(false);
    });
  });
});
