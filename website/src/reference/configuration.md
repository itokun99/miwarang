# Configuration

The default config path is `~/.config/miwarang/config.json`. Set
`MIWARANG_CONFIG` to load a different file. An invalid config fails the
extension load.

Edit it interactively with `miwarang config` (see
[Editing the config in a terminal](../guide/config-tui.md)), or validate it
with `miwarang config --check`.

Configuration has three top-level parts:

- `backends` — map of backend id to its config.
- `delegation` — ordered chain of backend ids; the first available backend
  wins, later entries act as fallbacks.
- `runsDirectory` — where background command/koma run records are stored
  (default `~/.local/state/miwarang/runs`).

```json
{
  "backends": {
    "opencode": {
      "type": "opencode-cli",
      "command": "opencode",
      "args": ["run"],
      "promptInput": "argument",
      "timeoutMs": 900000
    },
    "commandcode": {
      "type": "command",
      "command": "commandcode",
      "args": [
        "-p",
        "--no-session",
        "--yolo",
        "--max-turns",
        "200",
        "--tools-enable",
        "agent,agent_output",
        "-t"
      ],
      "promptInput": "argument",
      "timeoutMs": 900000,
      "agent": "General"
    },
    "koma": {
      "type": "koma-sdk",
      "command": "koma",
      "args": ["sdk", "serve"],
      "timeoutMs": 900000
    }
  },
  "delegation": ["opencode", "commandcode", "koma"],
  "runsDirectory": "~/.local/state/miwarang/runs"
}
```

This mirrors the repository's `config.example.json`.

## Backend types

- **`opencode-cli`** — runs `opencode run` (the supported automation path per
  [opencode.ai/docs](https://opencode.ai/docs/cli)). The OpenCode harness
  supplies its configured model; Miwarang only passes the configured agent.
  The old experimental `opencode-v2` SDK backend was removed in v0.9.0.
- **`command`** — any executable plus an argv array. Placeholders:
  `{{agent}}` and `{{cwd}}`. `promptInput` is `argument` (append the prompt as
  one argument) or `stdin` (default; write the prompt to stdin). Commands run
  without a shell; prompts are never interpolated into a command string.
- **`koma-sdk`** — speaks Koma's SDK stdio adapter (`koma sdk serve`), a JSON
  Lines protocol (`hello`, `create`, `submit`, `state` events, `interrupt`,
  `detach`). Koma's headless `koma run` prints only session metadata, so the
  SDK adapter is the supported path. Koma owns its model and agent; Miwarang
  sends only the prompt, cwd, and policy (default
  `{ "plan": "forbid", "approval": "reject" }`).

## Harness-owned models and agents

Miwarang does not select models. Do not add a model list or a model flag for
the delegator to calculate. Each harness uses its own model configuration. Set
a backend's optional `agent` field only when that harness needs a specific
agent. Use `{{agent}}` in command arguments to pass the configured agent to
that harness; do not pass an agent name in the delegate call.

## Delegation order

The `delegation` array establishes the primary backend and its ordered
fallbacks. Do not use OMO intent routes or target names; routing is configured
in Miwarang itself.

## Migrating from v0.8.x

The v0.8 keys `routes`, `defaultRoute`, `defaultModels`, `pricePolicy`,
`defaultBackend`, and `blockNativeTask`, and the `opencode-v2` backend type,
were removed. Miwarang rejects configs containing them with a message naming
the replacement. Move the preferred backend to the front of `delegation`, put
per-harness agents on each backend, and delete route/model lists — the
harnesses own model choice now.

## Command Code recipe

```json
"commandcode": {
  "type": "command",
  "command": "commandcode",
  "args": ["-p", "--no-session", "--yolo", "--max-turns", "200", "--tools-enable", "agent,agent_output", "-t"],
  "promptInput": "argument",
  "timeoutMs": 900000,
  "agent": "General"
}
```

Command Code print mode uses its built-in General agent unless the harness is
configured otherwise. `--tools-enable agent,agent_output` lets General delegate
to the agents registered in that Command Code installation. `--yolo` is
required: print mode denies file writes and shell by default, so without it
the harness cannot perform edits or run tools. With `--yolo`, commandcode
auto-approves every tool call — scope each delegation with an explicit `cwd`
and prefer dedicated worktrees for risky edits.

## Security

Do not commit credentials or secrets. Store credentials in the selected
harness's own authenticated configuration. Avoid delegating secrets in a
prompt; Miwarang redacts common secret patterns from captured backend output,
but redaction is not a substitute for keeping secrets out of the task.
