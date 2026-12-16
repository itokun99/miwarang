import { describe, expect, test } from "bun:test";
import { BACKEND_FIELDS, formatField, parseField } from "../src/config-tui/fields.ts";

const spec = (field: string) => BACKEND_FIELDS.find((f) => f.field === field)!;

describe("config-tui typed fields", () => {
  test("enum rejects a value outside its choices", () => {
    expect(parseField(spec("type"), "nope")).toEqual({ ok: false, error: "type must be one of opencode-cli, command, koma-sdk" });
    expect(parseField(spec("type"), "koma-sdk")).toEqual({ ok: true, value: "koma-sdk" });
  });

  test("number rejects negatives and non-numeric text", () => {
    expect(parseField(spec("timeoutMs"), "-1").ok).toBe(false);
    expect(parseField(spec("timeoutMs"), "abc").ok).toBe(false);
    expect(parseField(spec("timeoutMs"), "900000")).toEqual({ ok: true, value: 900000 });
  });

  test("chips split on whitespace and commas", () => {
    expect(parseField(spec("args"), "run --flag")).toEqual({ ok: true, value: ["run", "--flag"] });
    expect(parseField(spec("providerExitCodes"), "429, 402")).toEqual({ ok: true, value: ["429", "402"] });
    expect(parseField(spec("providerExitCodes"), "429 abc").ok).toBe(false);
  });

  test("regex list rejects an entry that does not compile", () => {
    expect(parseField(spec("providerFailurePatterns"), "quota exhausted")).toEqual({ ok: true, value: ["quota exhausted"] });
    expect(parseField(spec("providerFailurePatterns"), "valid, (unclosed").ok).toBe(false);
  });

  test("an optional field accepts empty input and clears", () => {
    expect(parseField(spec("agent"), "")).toEqual({ ok: true, value: undefined });
    expect(parseField(spec("type"), "")).toEqual({ ok: false, error: "type is required" });
  });

  test("formatField renders arrays space-separated", () => {
    expect(formatField({ args: ["run", "-p"] }, spec("args"))).toBe("run -p");
    expect(formatField({}, spec("agent"))).toBe("");
  });
});
