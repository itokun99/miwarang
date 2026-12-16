import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { MiwarangConfig } from "../config.ts";
import { BACKEND_FIELDS, GENERAL_FIELDS, formatField } from "./fields.ts";
import { helpLines } from "./keymap.ts";
import { createDraft } from "./model.ts";
import { loadDisk, saveDraft } from "./save.ts";
import { createUiState, currentBackend, currentSpec, reduce, type Effect, type Key } from "./ui-state.ts";

const TABS = ["Backends", "Delegation", "General"] as const;
const LABEL_WIDTH = 24;

const truncate = (value: string, width: number): string =>
  value.length <= width ? value : `${value.slice(0, Math.max(0, width - 1))}…`;

type RunConfigUiDeps = {
  load: typeof loadDisk;
  save: typeof saveDraft;
  exists: typeof existsSync;
  openEditor?: (path: string) => void;
};

export async function runConfigUi(
  configPath: string,
  deps: RunConfigUiDeps = { load: loadDisk, save: saveDraft, exists: existsSync },
): Promise<number> {
  const disk: MiwarangConfig = (await deps.load(configPath)) ?? {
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

  const { render } = await import("@opentui/solid");
  const App = await createSolidApp({ configPath, disk, deps, saveState });
  await render(App);
  return 0;
}

export async function createSolidApp(ctx: {
  configPath: string;
  disk: MiwarangConfig;
  deps: RunConfigUiDeps;
  saveState?: { backedUp: boolean };
}) {
  const { createSignal } = await import("solid-js");
  const { useKeyboard, useRenderer, useTerminalDimensions } = await import("@opentui/solid");

  const { configPath, deps, saveState = { backedUp: false } } = ctx;
  let rendererRef: { destroy: () => void } | undefined;
  const [state, setState] = createSignal(createUiState(createDraft(ctx.disk), ctx.disk));

  const applyEffects = async (effects: Effect[]) => {
    for (const fx of effects) {
      if (fx.kind === "quit") {
        rendererRef?.destroy();
        return;
      }
      if (fx.kind === "reload") {
        const fresh = await deps.load(configPath);
        if (fresh) setState({ ...createUiState(createDraft(fresh), fresh), message: "Reloaded from disk" });
      }
      if (fx.kind === "save") {
        const res = await deps.save(fx.draft, configPath, saveState);
        if (res.ok) {
          const fresh = await deps.load(configPath);
          setState((s) => ({
            ...(fresh ? createUiState(createDraft(fresh), fresh) : s),
            disk: fx.draft,
            clean: true,
            message: `Saved → ${res.path}${res.backedUp ? " (backup .bak)" : ""}`,
          }));
        } else {
          setState((s) => ({ ...s, message: res.error }));
        }
      }
    }
  };

  const onKey = (key: Key) => {
    const result = reduce(state(), key);
    setState(result.state);
    if (result.effects.length) void applyEffects(result.effects);
  };

  const App = () => {
    const renderer = useRenderer();
    rendererRef = renderer;
    const dims = useTerminalDimensions();
    useKeyboard((key) =>
      onKey({ name: key.name, ctrl: key.ctrl, shift: key.shift, sequence: key.sequence }),
    );

    const width = () => dims().width;
    const height = () => dims().height;
    const listWidth = () => Math.min(30, Math.max(18, Math.floor(width() / 3)));
    const innerList = () => Math.max(10, listWidth() - 4);
    const innerForm = () => Math.max(20, width() - listWidth() - 6);
    const valueWidth = () => Math.max(8, innerForm() - LABEL_WIDTH - 2);
    const mark = (on: boolean) => (on ? "▸" : " ");

    const backendNames = () => Object.keys(state().draft.backends);

    const listLines = () => {
      const s = state();
      if (s.tab === "Delegation") {
        return [
          ...s.draft.delegation.map(
            (n, i) => truncate(`${mark(i === s.delegationIndex && s.pane === "list")} ${i + 1}. ${n}`, innerList()),
          ),
          "",
          "[J/K] move  [a] add  [d] remove",
        ];
      }
      if (s.tab === "General") {
        return GENERAL_FIELDS.map((spec, i) => `${mark(i === s.fieldIndex && s.pane === "list")} ${spec.label}`);
      }
      return [
        ...backendNames().map((n, i) => truncate(`${mark(i === s.backendIndex && s.pane === "list")} ${n}`, innerList())),
        "",
        "[a] new   [d] delete",
      ];
    };

    const formLines = () => {
      const s = state();
      const editingHere = s.editing;
      if (s.tab === "Delegation") {
        return [
          "Order is priority: the first backend that answers wins.",
          "",
          ...s.draft.delegation.map((n, i) => `${mark(i === s.delegationIndex && s.pane === "list")} ${i + 1}. ${n}`),
        ];
      }
      if (s.tab === "General") {
        const value = String((s.draft as Record<string, unknown>).runsDirectory ?? "");
        return [
          `${mark(s.pane === "form")} ${"runsDirectory".padEnd(LABEL_WIDTH)}${editingHere ? truncate(s.editValue + "▏", valueWidth()) : truncate(value || "(default)", valueWidth())}`,
        ];
      }
      const backend = (s.draft.backends[currentBackend(s) ?? ""] ?? {}) as Record<string, unknown>;
      return BACKEND_FIELDS.map((spec, i) => {
        const focused = i === s.fieldIndex && s.pane === "form";
        const raw = formatField(backend, spec);
        const shown =
          editingHere && focused
            ? truncate(s.editValue + "▏", valueWidth())
            : truncate(raw || (spec.optional ? "" : "<required>"), valueWidth());
        return `${mark(focused)} ${spec.label.padEnd(LABEL_WIDTH)}${shown}`;
      });
    };

    const formTitle = () => {
      const s = state();
      if (s.tab === "Backends") return `Backend: ${currentBackend(s) ?? "—"}`;
      return s.tab;
    };

    const dialogText = () => {
      const s = state();
      if (s.dialog === "help") return helpLines().join("\n");
      if (s.dialog === "save") return ["Save changes?", ...s.dialogLines, "[y] confirm · [Esc/n] cancel"].join("\n");
      if (s.dialog === "quit") return "Unsaved changes. [y] quit · [Esc/n] stay";
      if (s.dialog === "delete") return "Delete selected? [y] confirm · [Esc/n] cancel";
      return "";
    };

    const spec = () => currentSpec(state());
    const dirty = () => (state().clean ? "" : "  ● unsaved");

    return (
      <box flexDirection="column" width={width()} height={height()}>
        <text fg="#7dd3fc">{truncate(`miwarang · config  ${configPath}${dirty()}`, width() - 1)}</text>
        <text fg="#a5b4fc">
          {TABS.map((t, i) => (state().tab === t ? `[${i + 1} ${t}]` : ` ${i + 1} ${t} `)).join("  ")}
        </text>
        <box flexDirection="row" flexGrow={1}>
          <box borderStyle="rounded" title="list" paddingLeft={1} paddingRight={1} width={listWidth()} flexShrink={0}>
            <text>{listLines().join("\n")}</text>
          </box>
          <box borderStyle="rounded" title={formTitle()} paddingLeft={1} paddingRight={1} flexGrow={1}>
            <text>
              {formLines().join("\n")}
              {state().editing ? `\n\nedit ${spec()?.label ?? "value"} · Enter apply · Esc cancel` : ""}
            </text>
          </box>
        </box>
        <text fg="#fb7185">{state().message ? truncate(state().message, width() - 1) : ""}</text>
        <text fg="#fde68a">{dialogText()}</text>
        <text fg="#94a3b8">
          {"hjkl move · J/K reorder · i edit · a add · d delete · s save · u undo · r reload · ? help · q quit"}
        </text>
      </box>
    );
  };

  return App;
}

export function openEditorFor(path: string): void {
  const editor = process.env.EDITOR || process.env.VISUAL || "vi";
  const result = spawnSync(editor, [path], { stdio: "inherit" });
  if (result.status !== 0) throw new Error(`Editor exited with ${result.status}`);
}
