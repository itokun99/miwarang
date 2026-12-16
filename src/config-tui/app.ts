import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { KeyEvent } from "@opentui/core";
import type { MiwarangConfig } from "../config.ts";
import { helpLines } from "./keymap.ts";
import { createDraft } from "./model.ts";
import { BACKEND_FIELDS, formatField } from "./fields.ts";
import { loadDisk, saveDraft } from "./save.ts";
import { createUiState, currentBackend, reduce, type UiState } from "./ui-state.ts";
import { GENERAL_FIELDS } from "./fields.ts";

const DEFAULT_TABS = ["Backends", "Delegation", "General"];

export async function runConfigUi(
  configPath: string,
  deps: {
    load: typeof loadDisk;
    save: typeof saveDraft;
    exists: typeof existsSync;
    openEditor?: (path: string) => void;
  } = { load: loadDisk, save: saveDraft, exists: existsSync },
): Promise<number> {
  let disk: MiwarangConfig = (await deps.load(configPath)) ?? {
    backends: existsSync(join(process.cwd(), "config.example.json"))
      ? (JSON.parse(await Bun.file(join(process.cwd(), "config.example.json")).text()) as MiwarangConfig).backends
      : { opencode: { type: "opencode-cli", command: "opencode", args: ["run"] } },
    delegation: ["opencode"],
  };
  const initial = createDraft(disk);
  const saveState = { backedUp: false };

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.log(`Config: ${configPath}`);
    console.log(`Backends: ${Object.keys(initial.backends).join(", ")}`);
    console.log("Run in a terminal for the interactive editor, or use --check / --json / --edit.");
    return 0;
  }

  const { BoxRenderable, TextRenderable, InputRenderable, createCliRenderer } = await import("@opentui/core");
  const renderer = await createCliRenderer();
  let state: UiState = createUiState(initial, disk);
  let quitCode = 0;

  const root = new BoxRenderable(renderer, { id: "root", width: 100, height: 28, border: false });
  renderer.root.add(root);

  const header = new TextRenderable(renderer, { id: "header", content: "", fg: "#7dd3fc" });
  const tabs = new TextRenderable(renderer, { id: "tabs", content: "", fg: "#a5b4fc" });
  const help = new TextRenderable(renderer, { id: "hint", content: "hjkl move · l form · h list · i edit · a add · d delete · s save · q quit · ? help", fg: "#94a3b8" });
  const bodyBox = new BoxRenderable(renderer, { id: "body", flexDirection: "row", height: 14 });
  const listTitle = new TextRenderable(renderer, { id: "list-title", content: "", fg: "#facc15" });
  const listBox = new TextRenderable(renderer, { id: "list", content: "", fg: "#e2e8f0" });
  const formTitle = new TextRenderable(renderer, { id: "form-title", content: "", fg: "#facc15" });
  const formBox = new TextRenderable(renderer, { id: "form", content: "", fg: "#e2e8f0" });
  const message = new TextRenderable(renderer, { id: "message", content: "", fg: "#fb7185" });
  const dialogText = new TextRenderable(renderer, { id: "dialog", content: "", fg: "#fde68a" });
  const input = new InputRenderable(renderer, { id: "editor", width: 60, placeholder: "editing… Esc cancel · Enter apply" });

  const left = new BoxRenderable(renderer, { width: 28, borderStyle: "rounded", title: "list" });
  left.add(listTitle); left.add(listBox);
  const right = new BoxRenderable(renderer, { flexGrow: 1, borderStyle: "rounded", title: "form" });
  right.add(formTitle); right.add(formBox); right.add(input);
  bodyBox.add(left); bodyBox.add(right);

  root.add(header); root.add(tabs); root.add(bodyBox); root.add(message); root.add(dialogText); root.add(help);

  const render = () => {
    const dirty = state.clean ? "" : "  ● unsaved";
    header.content = `miwarang · config  ${configPath}${dirty}`;
    tabs.content = DEFAULT_TABS.map((t, i) => (state.tab === t ? `[${i + 1} ${t}]` : ` ${i + 1} ${t} `)).join("  ");
    const names = Object.keys(state.draft.backends);
    if (state.tab === "Backends") {
      listTitle.content = "Backends";
      listBox.content = names.map((n, i) => `${i === state.backendIndex && state.pane === "list" ? "▸" : " "} ${n}`).join("\n") + "\n\n[a] new backend\n[d] delete";
      const b = state.draft.backends[currentBackend(state) ?? ""] ?? {};
      formTitle.content = `Backend: ${currentBackend(state) ?? "—"}`;
      formBox.content = BACKEND_FIELDS.map((spec, i) => {
        const cur = i === state.fieldIndex && state.pane === "form";
        const val = state.editing && cur ? state.editValue : formatField(b as any, spec);
        return `${cur ? "▸" : " "} ${spec.label.padEnd(24)} ${val || (spec.optional ? "" : "<required>")}`;
      }).join("\n");
    } else if (state.tab === "Delegation") {
      listTitle.content = "Delegation (order = priority)";
      listBox.content = state.draft.delegation.map((n, i) => `${i === state.delegationIndex && state.pane === "list" ? "▸" : " "} ${i + 1}. ${n}`).join("\n") + "\n\n[J/K] reorder · [a] add missing · [d] remove";
      formTitle.content = "Chain";
      formBox.content = state.draft.delegation.join(" → ") || "empty";
    } else {
      listTitle.content = "General";
      listBox.content = GENERAL_FIELDS.map((spec, i) => `${i === state.fieldIndex ? "▸" : " "} ${spec.label}`).join("\n");
      formTitle.content = "runsDirectory";
      const val = state.editing ? state.editValue : String((state.draft as any).runsDirectory ?? "");
      formBox.content = `${state.pane === "form" ? "▸" : " "} ${val}`;
    }
    message.content = state.message || "";
    if (state.dialog === "help") dialogText.content = helpLines().join("\n");
    else if (state.dialog === "save") dialogText.content = `Save changes?\n${state.dialogLines.join("\n")}\n[y] confirm · [Esc/n] cancel`;
    else if (state.dialog === "quit") dialogText.content = "Unsaved changes. [y] quit · [Esc/n] stay";
    else if (state.dialog === "delete") dialogText.content = "Delete selected? [y] confirm · [Esc/n] cancel";
    else dialogText.content = "";
    if (state.editing) {
      input.value = state.editValue;
      input.focus();
    } else {
      renderer.blurRenderable(input);
    }
  };

  const onKey = async (ev: KeyEvent) => {
    const name = ev.name;
    const ctrl = !!ev.ctrl;
    const shift = !!ev.shift;
    if (state.editing && !ctrl && name !== "escape" && name !== "return" && name !== "enter") {
      if (name === "backspace") state = { ...state, editValue: state.editValue.slice(0, -1) };
      else if (ev.sequence && ev.sequence.length === 1 && ev.sequence >= " ") state = { ...state, editValue: state.editValue + ev.sequence };
      render();
      return;
    }
    const keyName = name === "return" ? "enter" : name;
    const { state: nextState, effects } = reduce(state, { name: keyName, ctrl, shift });
    state = nextState;
    for (const fx of effects) {
      if (fx.kind === "quit") {
        renderer.destroy();
        return;
      }
      if (fx.kind === "reload") {
        const fresh = await deps.load(configPath);
        if (fresh) {
          state = createUiState(createDraft(fresh), fresh);
          state.message = "Reloaded from disk";
        }
      }
      if (fx.kind === "save") {
        const res = await deps.save(fx.draft, configPath, saveState);
        if (res.ok) {
          const fresh = await deps.load(configPath);
          if (fresh) state = createUiState(createDraft(fresh), fresh);
          state = { ...state, clean: true, message: `Saved → ${res.path}${res.backedUp ? " (backup .bak)" : ""}` };
          state.disk = fx.draft;
        } else {
          state = { ...state, message: res.error };
        }
      }
    }
    render();
  };

  renderer.keyInput.on("keypress", onKey);
  renderer.once("destroy", () => renderer.keyInput.off("keypress", onKey));
  render();
  await new Promise<void>((resolve) => renderer.once("destroy", () => resolve()));
  return quitCode;
}

export function openEditorFor(path: string): void {
  const editor = process.env.EDITOR || process.env.VISUAL || "vi";
  const root = join(dirname(path), "..");
  void root;
  const res = spawnSync(editor, [path], { stdio: "inherit" });
  if (res.status !== 0) throw new Error(`Editor exited with ${res.status}`);
}
