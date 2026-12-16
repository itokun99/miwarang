# Editing the config in a terminal

`miwarang config` opens a terminal editor for `~/.config/miwarang/config.json`,
so you never have to hand-write the JSON. `miwarang stack` is an alias.

```bash
miwarang config            # interactive editor
miwarang config --check    # validate only, exit 1 on failure
miwarang config --json     # print the effective config
miwarang config --edit     # open $EDITOR, then validate
```

In a non-interactive shell the bare command validates and exits instead of
rendering, so it is safe to call from scripts.

## Layout

Three tabs across the top:

- **Backends** — list on the left, fields on the right. `type` and
  `promptInput` are picked from a set of values; `args` and
  `providerExitCodes` are edited as space-separated values; each
  `providerFailurePatterns` entry must compile as a regular expression.
- **Delegation** — the ordered fallback chain. Reorder with `J` / `K`.
- **General** — `runsDirectory`.

## Keybindings

Vim/tmux friendly:

| Key | Action |
|---|---|
| `h` `j` `k` `l` / arrows | move between panes, lists and fields |
| `J` / `K` | move the delegation entry down / up |
| `g g` / `G` | jump to the top / bottom |
| `Ctrl+d` / `Ctrl+u` | half page down / up |
| `Tab` / `Shift+Tab` | cycle tabs |
| `1` `2` `3` | jump to a tab |
| `i` / `Enter` | edit the focused field, `Esc` cancels |
| `a` / `d` | add / delete |
| `s` | save, after a diff confirmation |
| `u` / `r` / `q` | undo / reload from disk / quit |
| `?` | full help |

## How saving works

Nothing touches disk until you save. Saving first shows a diff and asks for
confirmation, validates the draft with the same rules the extension uses, then
writes atomically (temp file + rename) and keeps one `config.json.bak` backup
per session. An invalid draft never reaches disk. `q` asks before discarding
unsaved changes.
