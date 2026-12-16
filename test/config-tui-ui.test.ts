import { describe, expect, test } from "bun:test";
import { loadConfig, type MiwarangConfig } from "../src/config.ts";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createUiState, reduce, type Key } from "../src/config-tui/ui-state.ts";
import { helpLines } from "../src/config-tui/keymap.ts";

const load = async (): Promise<MiwarangConfig> =>
  JSON.parse(await readFile(join(import.meta.dir, "..", "config.example.json"), "utf8")) as MiwarangConfig;

const key = (name: string, extra: Partial<Key> = {}): Key => ({ name, ...extra });

describe("config-tui ui state", () => {
  test("hjkl navigates the backend list", async () => {
    let s = createUiState(await load(), await load());
    s = reduce(s, key("j")).state;
    expect(s.backendIndex).toBe(1);
    s = reduce(s, key("k")).state;
    expect(s.backendIndex).toBe(0);
  });

  test("G jumps to the bottom and gg to the top", async () => {
    let s = createUiState(await load(), await load());
    s = reduce(s, key("G")).state;
    expect(s.backendIndex).toBe(2);
    s = reduce(s, key("g")).state;
    s = reduce(s, key("g")).state;
    expect(s.backendIndex).toBe(0);
  });

  test("J/K reorders the delegation chain", async () => {
    let s = createUiState(await load(), await load());
    s = reduce(s, key("2")).state;
    s = reduce(s, key("J")).state;
    expect(s.draft.delegation).toEqual(["commandcode", "opencode", "koma"]);
  });

  test("J/K works when the terminal reports lowercase plus shift", async () => {
    let s = createUiState(await load(), await load());
    s = reduce(s, key("2")).state;
    s = reduce(s, { ...key("j"), shift: true }).state;
    expect(s.draft.delegation).toEqual(["commandcode", "opencode", "koma"]);
    s = reduce(s, key("j")).state;
    s = reduce(s, { ...key("k"), shift: true }).state;
    expect(s.draft.delegation).toEqual(["opencode", "commandcode", "koma"]);
  });

  test("Enter on the Delegation tab does not open a backend field editor", async () => {
    let s = createUiState(await load(), await load());
    s = reduce(s, key("2")).state;
    s = reduce(s, key("enter")).state;
    expect(s.editing).toBe(false);
    expect(s.message).toContain("J/K");
  });

  test("editing a field parses by kind and blocks bad values", async () => {
    let s = createUiState(await load(), await load());
    s = reduce(s, key("l")).state;
    s = reduce(s, key("j")).state;
    s = reduce(s, key("j")).state;
    s = reduce(s, key("j")).state;
    s = reduce(s, key("j")).state;
    s = reduce(s, key("j")).state;
    expect(s.fieldIndex).toBe(5);
    s = reduce(s, key("i")).state;
    expect(s.editing).toBe(true);
    expect(s.editValue).toBe("900000");
    s = reduce(s, { ...key("backspace"), sequence: undefined }).state;
    s = reduce(s, { name: "x", sequence: "x" }).state;
    s = reduce(s, { name: "x", sequence: "x" }).state;
    s = reduce(s, { name: "x", sequence: "x" }).state;
    s = reduce(s, { name: "return", sequence: "\r" }).state;
    expect(s.editing).toBe(true);
    expect(s.message).toContain("non-negative number");
    expect(s.draft.backends.opencode.timeoutMs).toBe(900000);
    s = reduce(s, key("escape")).state;
    expect(s.editing).toBe(false);
  });

  test("a stale g prefix is cleared by any other key", async () => {
    let s = createUiState(await load(), await load());
    s = reduce(s, key("j")).state;
    s = reduce(s, key("j")).state;
    s = reduce(s, key("g")).state;
    s = reduce(s, key("k")).state;
    expect(s.backendIndex).toBe(1);
    s = reduce(s, key("g")).state;
    expect(s.backendIndex).toBe(1);
    s = reduce(s, key("g")).state;
    expect(s.backendIndex).toBe(0);
  });

  test("help lists every group and the core bindings", () => {
    const lines = helpLines().join("\n");
    expect(lines).toContain("Navigation");
    expect(lines).toContain("Editing");
    expect(lines).toContain("Session");
    expect(lines).toContain("Ctrl+d");
    expect(lines).toContain("j j");
  });

  test("quit asks for confirmation when dirty", async () => {
    let s = createUiState(await load(), await load());
    s = reduce(s, key("a")).state;
    expect(s.clean).toBe(false);
    const r = reduce(s, key("q"));
    expect(r.state.dialog).toBe("quit");
  });

  test("example config validates through the draft", async () => {
    const { validateDraft } = await import("../src/config-tui/model.ts");
    expect(validateDraft(await load())).toEqual({ ok: true });
  });

  test("loadConfig still accepts the example", async () => {
    await expect(loadConfig(join(import.meta.dir, "..", "config.example.json"))).resolves.toBeDefined();
  });
});
