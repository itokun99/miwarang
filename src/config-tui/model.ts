import { validateConfig, type BackendConfig, type MiwarangConfig } from "../config.ts";

export type Draft = MiwarangConfig;

export type FieldPath = {
  backend: string;
  field: keyof BackendConfig;
};

const clone = (config: Draft): Draft => JSON.parse(JSON.stringify(config)) as Draft;

export function createDraft(config: MiwarangConfig): Draft {
  return clone(config);
}

export function setField(draft: Draft, path: FieldPath, value: unknown): Draft {
  const next = clone(draft);
  const backend = next.backends[path.backend];
  if (!backend) throw new Error(`Backend ${path.backend} does not exist`);
  if (value === undefined) delete backend[path.field];
  else backend[path.field] = value;
  return next;
}

export function renameBackend(draft: Draft, from: string, to: string): Draft {
  if (from === to) return clone(draft);
  if (!to.trim()) throw new Error("Backend name cannot be empty");
  if (draft.backends[to]) throw new Error(`Backend ${to} already exists`);
  if (!draft.backends[from]) throw new Error(`Backend ${from} does not exist`);
  const next = clone(draft);
  const entries = Object.entries(next.backends).map(([id, backend]) =>
    id === from ? ([to, backend] as const) : ([id, backend] as const),
  );
  next.backends = Object.fromEntries(entries);
  next.delegation = next.delegation.map((id) => (id === from ? to : id));
  return next;
}

export function addBackend(draft: Draft, name: string, backend: BackendConfig): Draft {
  if (!name.trim()) throw new Error("Backend name cannot be empty");
  if (draft.backends[name]) throw new Error(`Backend ${name} already exists`);
  const next = clone(draft);
  next.backends[name] = backend;
  return next;
}

export function removeBackend(draft: Draft, name: string): Draft {
  const next = clone(draft);
  delete next.backends[name];
  next.delegation = next.delegation.filter((id) => id !== name);
  return next;
}

export function moveDelegation(draft: Draft, from: number, to: number): Draft {
  const next = clone(draft);
  const chain = next.delegation;
  if (from < 0 || from >= chain.length || to < 0 || to >= chain.length) {
    throw new Error(`Cannot move delegation entry ${from} to ${to}`);
  }
  const [entry] = chain.splice(from, 1);
  chain.splice(to, 0, entry!);
  return next;
}

export function addDelegation(draft: Draft, name: string): Draft {
  const next = clone(draft);
  if (next.delegation.includes(name)) throw new Error(`${name} is already in the delegation chain`);
  next.delegation.push(name);
  return next;
}

export function removeDelegation(draft: Draft, index: number): Draft {
  const next = clone(draft);
  if (index < 0 || index >= next.delegation.length) throw new Error(`No delegation entry at ${index}`);
  next.delegation.splice(index, 1);
  return next;
}

export type Validation =
  | { ok: true }
  | { ok: false; message: string };

export function validateDraft(draft: Draft): Validation {
  try {
    validateConfig(draft);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
}

export function toConfig(draft: Draft): MiwarangConfig {
  return clone(draft);
}

const stable = (value: unknown): string =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );

export function diffAgainstDisk(draft: Draft, disk: MiwarangConfig): string[] {
  const lines: string[] = [];
  const ids = new Set([...Object.keys(draft.backends), ...Object.keys(disk.backends)]);
  for (const id of [...ids].sort()) {
    const a = disk.backends[id];
    const b = draft.backends[id];
    if (!a) {
      lines.push(`+ backend ${id}`);
      continue;
    }
    if (!b) {
      lines.push(`- backend ${id}`);
      continue;
    }
    const fields = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const field of [...fields].sort()) {
      const before = stable(a[field]);
      const after = stable(b[field]);
      if (before !== after) lines.push(`  ${id}.${field}: ${before ?? "∅"} -> ${after ?? "∅"}`);
    }
  }
  if (stable(draft.delegation) !== stable(disk.delegation)) {
    lines.push(`  delegation: [${disk.delegation.join(", ")}] -> [${draft.delegation.join(", ")}]`);
  }
  if (stable(draft.runsDirectory) !== stable(disk.runsDirectory)) {
    lines.push(`  runsDirectory: ${disk.runsDirectory ?? "∅"} -> ${draft.runsDirectory ?? "∅"}`);
  }
  return lines;
}

export function setGeneral(draft: Draft, field: "runsDirectory", value: string | undefined): Draft {
  const next = clone(draft);
  if (value === undefined || value === "") delete next[field];
  else next[field] = value;
  return next;
}

export function createHistory(initial: Draft) {
  const stack: Draft[] = [clone(initial)];
  return {
    current: (): Draft => stack[stack.length - 1]!,
    push(next: Draft): Draft {
      stack.push(clone(next));
      return stack[stack.length - 1]!;
    },
    undo(): Draft | undefined {
      if (stack.length <= 1) return undefined;
      stack.pop();
      return stack[stack.length - 1];
    },
    canUndo(): boolean {
      return stack.length > 1;
    },
  };
}

export type History = ReturnType<typeof createHistory>;
