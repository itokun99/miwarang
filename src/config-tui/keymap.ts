export type KeyBinding = { keys: string; action: string; group: string };

export const KEYMAP: KeyBinding[] = [
  { keys: "j j / k / arrows", action: "move down / up", group: "Navigation" },
  { keys: "J / K", action: "move delegation entry down / up", group: "Navigation" },
  { keys: "g g / G", action: "jump to top / bottom", group: "Navigation" },
  { keys: "Ctrl+d / Ctrl+u", action: "half page down / up", group: "Navigation" },
  { keys: "Tab / Shift+Tab", action: "cycle panes and tabs", group: "Navigation" },
  { keys: "1 2 3", action: "jump to Backends / Delegation / General", group: "Navigation" },
  { keys: "i / Enter", action: "edit the focused field", group: "Editing" },
  { keys: "Esc", action: "leave edit mode, close dialog", group: "Editing" },
  { keys: "a", action: "add backend, delegation entry or chip", group: "Editing" },
  { keys: "d", action: "delete the selected entry (asks first)", group: "Editing" },
  { keys: "s", action: "save after a diff confirmation", group: "Session" },
  { keys: "u", action: "undo the last change", group: "Session" },
  { keys: "r", action: "reload from disk", group: "Session" },
  { keys: "q", action: "quit (asks when there are unsaved changes)", group: "Session" },
  { keys: "?", action: "toggle this help", group: "Session" },
];

export function helpLines(): string[] {
  const groups = [...new Set(KEYMAP.map((b) => b.group))];
  return groups.flatMap((group) => [
    group,
    ...KEYMAP.filter((b) => b.group === group).map((b) => `  ${b.keys.padEnd(20)} ${b.action}`),
    "",
  ]);
}
