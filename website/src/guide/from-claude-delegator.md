# Coming from claude-delegator

[`jarrodwatts/claude-delegator`](https://github.com/jarrodwatts/claude-delegator) is
archived: it delegated to a second harness through Codex's `codex mcp-server`, which
Codex removed. Its skill files still describe the workflow, so this page maps each
piece onto Miwarang.

## What changes

| claude-delegator | Miwarang |
|---|---|
| One MCP server per target harness, configured per skill | One delegation chain in `~/.config/miwarang/config.json`; add any CLI harness as a `command` backend |
| Routes by naming a target | No targets: the prompt is the contract, and the chain order decides |
| No provider-outage handling | Provider failures advance the chain automatically (exit codes, message patterns, or built-in outage wording) |
| Skill-only distribution | Host artifacts: Senpi/OMO extension, OpenCode plugin, Pi/OMP extension, MCP server |

## Setup

```sh
npx miwarang init --target claude-code
npx miwarang doctor
```

The first command registers the MCP server in `~/.claude/claude.json`. The second
verifies that Bun is present, that the config is valid, and that every backend's
binary resolves.

## Replacing a delegator skill

A claude-delegator skill that said "send this task to Codex" becomes a backend plus a
prompt:

```json
{
  "backends": {
    "codex": {
      "type": "command",
      "command": "codex",
      "args": ["exec", "-"],
      "promptInput": "stdin",
      "timeoutMs": 900000
    }
  },
  "delegation": ["codex"]
}
```

Then call `miwarang_delegate` with the task prompt. To keep a second harness available
when Codex hits a quota wall, add it after `codex` in `delegation`; the chain advances
there on a provider failure and stops on an ordinary task failure.

## What you gain

- `miwarang_wait` / `miwarang_cancel` for background runs, with run records under
  `~/.local/state/miwarang/runs` (0600 files in a 0700 directory, prompts never stored).
- Cross-harness fallback that survives a provider outage mid-task.
- `miwarang doctor` when a run fails before it starts.

## What you lose

- Skill files that named a model. Miwarang never selects a model: each harness owns its
  own, so a workflow that depended on forcing `--model` has to move that choice into the
  harness's own configuration.
