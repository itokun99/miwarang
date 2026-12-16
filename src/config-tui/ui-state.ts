import type { MiwarangConfig } from "../config.ts";
import { BACKEND_FIELDS, GENERAL_FIELDS, formatField, parseField, type FieldSpec } from "./fields.ts";
import {
  addDelegation,
  addBackend,
  createDraft,
  createHistory,
  diffAgainstDisk,
  moveDelegation,
  removeBackend,
  removeDelegation,
  renameBackend,
  setField,
  setGeneral,
  validateDraft,
  type Draft,
  type History,
} from "./model.ts";

export type Tab = "Backends" | "Delegation" | "General";
export const TABS: Tab[] = ["Backends", "Delegation", "General"];

export type Pane = "list" | "form";

export type UiState = {
  draft: Draft;
  disk: MiwarangConfig;
  history: History;
  tab: Tab;
  pane: Pane;
  backendIndex: number;
  fieldIndex: number;
  delegationIndex: number;
  editing: boolean;
  editValue: string;
  message: string;
  dialog: "none" | "help" | "save" | "quit" | "delete";
  dialogLines: string[];
  gPending: boolean;
  clean: boolean;
};

export type Effect =
  | { kind: "save"; draft: Draft }
  | { kind: "quit" }
  | { kind: "reload" };

export type Key = { name: string; ctrl?: boolean; shift?: boolean; sequence?: string };

export function createUiState(draft: Draft, disk: MiwarangConfig): UiState {
  const history = createHistory(draft);
  return {
    draft,
    disk,
    history,
    tab: "Backends",
    pane: "list",
    backendIndex: 0,
    fieldIndex: 0,
    delegationIndex: 0,
    editing: false,
    editValue: "",
    message: "",
    dialog: "none",
    dialogLines: [],
    gPending: false,
    clean: true,
  };
}

export const backendNames = (state: UiState): string[] => Object.keys(state.draft.backends);

export const currentBackend = (state: UiState): string | undefined =>
  backendNames(state)[state.backendIndex];

export const currentSpec = (state: UiState): FieldSpec | undefined =>
  state.tab === "General" ? GENERAL_FIELDS[state.fieldIndex] : BACKEND_FIELDS[state.fieldIndex];

const clamp = (n: number, max: number) => Math.max(0, Math.min(n, Math.max(0, max - 1)));

function commit(state: UiState, next: Draft): UiState {
  state.history.push(next);
  return {
    ...state,
    draft: next,
    clean: false,
    message: "",
    backendIndex: clamp(state.backendIndex, Object.keys(next.backends).length),
  };
}

function move(state: UiState, delta: number): UiState {
  if (state.pane === "list") {
    if (state.tab === "Delegation") {
      return { ...state, delegationIndex: clamp(state.delegationIndex + delta, state.draft.delegation.length) };
    }
    return { ...state, backendIndex: clamp(state.backendIndex + delta, backendNames(state).length) };
  }
  const fields = state.tab === "General" ? GENERAL_FIELDS : BACKEND_FIELDS;
  return { ...state, fieldIndex: clamp(state.fieldIndex + delta, fields.length) };
}

function switchTab(state: UiState, tab: Tab): UiState {
  return { ...state, tab, pane: "list", fieldIndex: 0, gPending: false };
}

function beginEdit(state: UiState): UiState {
  if (state.tab === "Delegation") {
    return { ...state, message: "Use J/K to reorder, a to add, d to remove" };
  }
  const spec = currentSpec(state);
  if (!spec) return state;
  const value =
    state.tab === "General"
      ? String(state.draft[spec.field] ?? "")
      : formatField(state.draft.backends[currentBackend(state)!] ?? {}, spec);
  return { ...state, editing: true, editValue: value };
}

function applyEdit(state: UiState): UiState {
  const spec = currentSpec(state);
  if (!spec) return { ...state, editing: false };
  const parsed = parseField(spec, state.editValue);
  if (!parsed.ok) return { ...state, message: parsed.error };
  try {
    const next =
      state.tab === "General"
        ? setGeneral(state.draft, "runsDirectory", parsed.value as string | undefined)
        : setField(state.draft, { backend: currentBackend(state)!, field: spec.field }, parsed.value);
    const validation = validateDraft(next);
    return { ...commit({ ...state, editing: false }, next), message: validation.ok ? "" : validation.message };
  } catch (error) {
    return { ...state, message: (error as Error).message };
  }
}

function confirmDelete(state: UiState): UiState {
  if (state.tab === "Delegation") {
    if (!state.draft.delegation.length) return state;
    return commit(state, removeDelegation(state.draft, state.delegationIndex));
  }
  const name = currentBackend(state);
  if (!name || Object.keys(state.draft.backends).length <= 1) {
    return { ...state, message: "At least one backend is required" };
  }
  return commit(state, removeBackend(state.draft, name));
}

function addEntry(state: UiState): UiState {
  if (state.tab === "Delegation") {
    const missing = backendNames(state).find((n) => !state.draft.delegation.includes(n));
    if (!missing) return { ...state, message: "Every backend is already in the chain" };
    return commit(state, addDelegation(state.draft, missing));
  }
  let name = "new-backend";
  let i = 1;
  while (state.draft.backends[name]) name = `new-backend-${++i}`;
  return commit(state, addBackend(state.draft, name, { type: "command", command: "", args: [] }));
}

export function reduce(state: UiState, key: Key): { state: UiState; effects: Effect[] } {
  const noEffect: Effect[] = [];
  const next = (s: UiState) => ({ state: s, effects: noEffect });

  if (state.dialog === "help") {
    return key.name === "escape" || key.name === "?" ? next({ ...state, dialog: "none" }) : next(state);
  }
  if (state.dialog === "quit") {
    if (key.name === "y") return { state, effects: [{ kind: "quit" }] };
    if (key.name === "escape" || key.name === "n") return next({ ...state, dialog: "none" });
    return next(state);
  }
  if (state.dialog === "save") {
    if (key.name === "y") return { state: { ...state, dialog: "none" }, effects: [{ kind: "save", draft: state.draft }] };
    if (key.name === "escape" || key.name === "n") return next({ ...state, dialog: "none" });
    return next(state);
  }
  if (state.dialog === "delete") {
    if (key.name === "y") return next({ ...confirmDelete(state), dialog: "none" });
    if (key.name === "escape" || key.name === "n") return next({ ...state, dialog: "none" });
    return next(state);
  }

  if (state.editing) {
    if (key.name === "escape") return next({ ...state, editing: false, editValue: "" });
    if (key.name === "return" || key.name === "enter") return next(applyEdit(state));
    if (key.name === "backspace") return next({ ...state, editValue: state.editValue.slice(0, -1) });
    const ch = key.sequence;
    if (ch && ch.length === 1 && ch >= " " && !key.ctrl) return next({ ...state, editValue: state.editValue + ch });
    return next(state);
  }

  if (key.ctrl && key.name === "d") return next(move(state, 5));
  if (key.ctrl && key.name === "u") return next(move(state, -5));

  const name = key.shift && key.name.length === 1 ? key.name.toUpperCase() : key.name;
  if (state.gPending && name !== "g") state = { ...state, gPending: false };
  switch (name) {
    case "j": return next(move(state, 1));
    case "k": return next(move(state, -1));
    case "h": return next(state.pane === "form" ? { ...state, pane: "list" } : state);
    case "l": return next(state.pane === "list" ? { ...state, pane: "form" } : state);
    case "down": return next(move(state, 1));
    case "up": return next(move(state, -1));
    case "tab": return next(switchTab(state, TABS[(TABS.indexOf(state.tab) + 1) % TABS.length]!));
    case "1": return next(switchTab(state, "Backends"));
    case "2": return next(switchTab(state, "Delegation"));
    case "3": return next(switchTab(state, "General"));
    case "g":
      if (state.gPending) {
        return next({ ...state, gPending: false, backendIndex: 0, delegationIndex: 0, fieldIndex: 0 });
      }
      return next({ ...state, gPending: true });
    case "G":
      return next({ ...state, gPending: false, backendIndex: backendNames(state).length - 1, delegationIndex: state.draft.delegation.length - 1 });
    case "i":
    case "return":
    case "enter":
      return next(beginEdit(state));
    case "a": return next(addEntry(state));
    case "d": return next({ ...state, dialog: "delete" });
    case "J":
      if (state.tab === "Delegation" && state.delegationIndex < state.draft.delegation.length - 1) {
        return next(commit(state, moveDelegation(state.draft, state.delegationIndex, state.delegationIndex + 1)));
      }
      return next(state);
    case "K":
      if (state.tab === "Delegation" && state.delegationIndex > 0) {
        return next(commit(state, moveDelegation(state.draft, state.delegationIndex, state.delegationIndex - 1)));
      }
      return next(state);
    case "s": {
      const validation = validateDraft(state.draft);
      if (!validation.ok) return next({ ...state, message: validation.message });
      const diff = diffAgainstDisk(state.draft, state.disk);
      if (!diff.length) return next({ ...state, message: "No changes to save" });
      return next({ ...state, dialog: "save", dialogLines: diff });
    }
    case "u": {
      const prev = state.history.undo();
      if (!prev) return next({ ...state, message: "Nothing to undo" });
      return next({ ...state, draft: prev, message: "" });
    }
    case "r": return { state: { ...state, dialog: "none" }, effects: [{ kind: "reload" }] };
    case "q":
      return state.clean ? { state, effects: [{ kind: "quit" }] } : next({ ...state, dialog: "quit" });
    case "?": return next({ ...state, dialog: "help" });
    case "escape": return next({ ...state, gPending: false, dialog: "none" });
    default: return next(state);
  }
}
