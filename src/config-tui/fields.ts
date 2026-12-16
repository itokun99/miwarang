import { BACKEND_TYPES, type BackendConfig } from "../config.ts";

export type FieldKind = "text" | "number" | "enum" | "chips" | "regex-list";

export type FieldSpec = {
  field: keyof BackendConfig;
  label: string;
  kind: FieldKind;
  choices?: readonly string[];
  optional?: boolean;
};

export const BACKEND_FIELDS: FieldSpec[] = [
  { field: "type", label: "type", kind: "enum", choices: BACKEND_TYPES },
  { field: "command", label: "command", kind: "text", optional: true },
  { field: "args", label: "args", kind: "chips", optional: true },
  { field: "agent", label: "agent", kind: "text", optional: true },
  { field: "promptInput", label: "promptInput", kind: "enum", choices: ["argument", "stdin"], optional: true },
  { field: "timeoutMs", label: "timeoutMs", kind: "number", optional: true },
  { field: "providerExitCodes", label: "providerExitCodes", kind: "chips", optional: true },
  { field: "providerFailurePatterns", label: "providerFailurePatterns", kind: "regex-list", optional: true },
];

export const GENERAL_FIELDS: FieldSpec[] = [
  { field: "runsDirectory", label: "runsDirectory", kind: "text", optional: true },
];

export type ParseResult = { ok: true; value: unknown } | { ok: false; error: string };

export function parseField(spec: FieldSpec, raw: string): ParseResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    if (spec.optional) return { ok: true, value: undefined };
    return { ok: false, error: `${spec.label} is required` };
  }
  switch (spec.kind) {
    case "number": {
      const n = Number(trimmed);
      if (!Number.isFinite(n) || n < 0) return { ok: false, error: `${spec.label} must be a non-negative number` };
      return { ok: true, value: n };
    }
    case "enum": {
      if (!spec.choices?.includes(trimmed)) {
        return { ok: false, error: `${spec.label} must be one of ${spec.choices?.join(", ")}` };
      }
      return { ok: true, value: trimmed };
    }
    case "chips": {
      const parts = trimmed.split(/[\s,]+/).filter(Boolean);
      if (spec.field === "providerExitCodes" && parts.some((p) => !/^\d+$/.test(p))) {
        return { ok: false, error: "providerExitCodes must be integers" };
      }
      return { ok: true, value: parts };
    }
    case "regex-list": {
      const parts = trimmed.split(/[\n,]+/).map((p) => p.trim()).filter(Boolean);
      for (const part of parts) {
        try {
          new RegExp(part);
        } catch {
          return { ok: false, error: `invalid regex: ${part}` };
        }
      }
      return { ok: true, value: parts };
    }
    default:
      return { ok: true, value: trimmed };
  }
}

export function formatField(backend: Record<string, unknown>, spec: FieldSpec): string {
  const value = backend[spec.field];
  if (value === undefined) return "";
  if (Array.isArray(value)) return value.join(" ");
  return String(value);
}
