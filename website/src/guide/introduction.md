# Introduction

Miwarang is a unified, prompt-driven delegation tool. It hands a complete task
prompt to configured second-orchestrator harnesses — OpenCode CLI, Command
Code, Koma, or any command-line agent — while every harness keeps owning its
model and agent. Miwarang never selects a model and never runs an agent itself.

## What it is for

- The calling agent invokes `miwarang_delegate` with a `prompt` (plus optional
  `mode`, `backend`, `cwd`).
- Miwarang walks the configured `delegation` chain in order and hands the
  prompt to the first available backend.
- The backend harness executes the task with its own configured model and
  agent.
- The result returns to the caller, which validates it.

There are no routes and no targets: the prompt is the contract.

## Why one primary harness

Most agent setups drift toward *harness hopping*: switch to Claude Code for
Claude, to Codex CLI for GPT, back again for a sub-agent. Each switch costs
context, changes the tool schema and the execution loop, and adds
configuration friction. Miwarang takes the other side of that trade: you keep
one primary harness, and it orchestrates the work.

- **Harness and model are separate concerns.** Miwarang locks in no global
  model. Each harness keeps owning its model choice, its sub-agent routing,
  and the plugins or extensions installed in it.
- **Context stays consistent across delegations.** Because the primary harness
  does not change mid-flow, tool definitions, execution state, and context
  carry over between delegated tasks. Per-task and per-sub-agent model choice
  still follows each harness's capabilities and the user's own gateway or
  router.
- **The prompt is the contract.** There are no routes and no model lists: a
  delegation is a complete prompt handed to the next backend in the chain, and
  the harness decides how to execute it.

Multi-harness orchestrators such as [T3 Code](https://t3.codes/) and
[Orca](https://orca.dev/) solve a different problem: running many CLIs or
worktrees in parallel. Miwarang focuses on smooth delegation inside one
primary harness, with model autonomy left to each harness.

## Where it runs

It ships in four shapes backed by one core:

| Shape | What it gives the host |
| --- | --- |
| Senpi/OMO extension | `miwarang_delegate` / `miwarang_wait` / `miwarang_cancel` tools, a status line, and `/miwarang` |
| OpenCode V2 plugin | The same three tools, gated by the host's permission rules |
| Pi and OMP extensions | One `miwarang` tool with an `action` parameter |
| stdio MCP server | `miwarang_delegate`, `miwarang_wait`, `miwarang_cancel` for any MCP-speaking host (Claude Code, Cursor, OpenCode, …) |

All shapes share one configuration file and one host-neutral service.

## Next steps

- [Install](../guide/install.md) it for your host.
- See [how delegation works](../guide/quickstart.md).
- Configure backends in the [configuration reference](../reference/configuration.md).
