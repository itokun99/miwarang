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
