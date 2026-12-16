import { describe, expect, test } from "bun:test";
import {
  addBackend,
  addDelegation,
  createDraft,
  createHistory,
  diffAgainstDisk,
  moveDelegation,
  removeBackend,
  renameBackend,
  setField,
  validateDraft,
  type Draft,
} from "../src/config-tui/model.ts";
import type { MiwarangConfig } from "../src/config.ts";

const base = (): MiwarangConfig => ({
  backends: {
    opencode: { type: "opencode-cli", command: "opencode", args: ["run"], promptInput: "argument", timeoutMs: 900000 },
    commandcode: { type: "command", command: "commandcode", args: ["-p"], agent: "General" },
    koma: { type: "koma-sdk", command: "koma", args: ["sdk", "serve"] },
  },
  delegation: ["opencode", "commandcode", "koma"],
  runsDirectory: "~/.local/state/miwarang/runs",
});

const draft = (): Draft => createDraft(base());

describe("config-tui draft model", () => {
  test("setField updates one backend and leaves the input untouched", () => {
    const d = draft();
    const next = setField(d, { backend: "opencode", field: "timeoutMs" }, 600000);
    expect(next.backends.opencode.timeoutMs).toBe(600000);
    expect(d.backends.opencode.timeoutMs).toBe(900000);
  });

  test("setField with undefined removes the field", () => {
    const next = setField(draft(), { backend: "opencode", field: "promptInput" }, undefined);
    expect("promptInput" in next.backends.opencode).toBe(false);
  });

  test("rename rewrites the backend id and its delegation entry", () => {
    const next = renameBackend(draft(), "opencode", "oc")
    expect(next.backends.oc).toBeDefined()
    expect(next.backends.opencode).toBeUndefined()
    expect(next.delegation).toEqual(["oc", "commandcode", "koma"])
  })

  test("rename to an existing name is rejected", () => {
    expect(() => renameBackend(draft(), "opencode", "koma")).toThrow("already exists")
  })

  test("remove drops the backend and its delegation entry", () => {
    const next = removeBackend(draft(), "commandcode")
    expect(next.backends.commandcode).toBeUndefined()
    expect(next.delegation).toEqual(["opencode", "koma"])
  })

  test("moveDelegation reorders the chain", () => {
    expect(moveDelegation(draft(), 2, 0).delegation).toEqual(["koma", "opencode", "commandcode"])
  })

  test("moveDelegation rejects an out-of-range index", () => {
    expect(() => moveDelegation(draft(), 0, 9)).toThrow()
  })

  test("delegation rejects duplicates", () => {
    expect(() => addDelegation(draft(), "koma")).toThrow("already in the delegation chain")
  })

  test("validateDraft rejects a dangling delegation entry", () => {
    const broken = removeBackend(draft(), "koma")
    const dangling = { ...broken, delegation: [...broken.delegation, "koma"] }
    const result = validateDraft(dangling)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toContain("unknown backend koma")
  })

  test("validateDraft rejects an unknown backend type", () => {
    const bad = setField(draft(), { backend: "koma", field: "type" }, "nope")
    const result = validateDraft(bad)
    expect(result.ok).toBe(false)
  })

  test("validateDraft accepts the example config", () => {
    expect(validateDraft(draft())).toEqual({ ok: true })
  })

  test("addBackend rejects a duplicate name", () => {
    expect(() => addBackend(draft(), "koma", { type: "koma-sdk" })).toThrow("already exists")
  })

  test("diffAgainstDisk reports field and chain changes", () => {
    const changed = moveDelegation(setField(draft(), { backend: "koma", field: "timeoutMs" }, 1), 2, 0)
    const lines = diffAgainstDisk(changed, base())
    expect(lines.some((l) => l.includes("koma.timeoutMs"))).toBe(true)
    expect(lines.some((l) => l.includes("delegation"))).toBe(true)
  })

  test("diffAgainstDisk is empty when nothing changed", () => {
    expect(diffAgainstDisk(draft(), base())).toEqual([])
  })

  test("history undo returns the previous draft", () => {
    const h = createHistory(draft())
    h.push(setField(h.current(), { backend: "koma", field: "agent" }, "x"))
    expect(h.current().backends.koma.agent).toBe("x")
    expect(h.undo()?.backends.koma.agent).toBeUndefined()
    expect(h.canUndo()).toBe(false)
  })
})
