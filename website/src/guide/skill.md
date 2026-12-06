# Agent skill

The Miwarang tool and its Agent Skill live in the same repository. Install the
skill with the skills CLI:

```sh
npx skills add itokun99/miwarang --skill miwarang
```

List the available skills first with:

```sh
npx skills add itokun99/miwarang --list
```

## What the skill teaches an agent

- **When to delegate** — the task benefits from a second agent and separate
  context, the caller can keep coordinating while the task runs, and the
  configured chain should absorb provider outages.
- **The fast path** — preserve the complete task prompt, constraints,
  acceptance criteria, and absolute `cwd`; foreground by default; omit
  `backend` so the chain decides; never pass `model` or `agent`; validate the
  delegated result before reporting success.
- **Fallback behavior** — provider failures advance the chain; configuration
  and command errors stop immediately; background failover happens only before
  a run ID exists.

The skill lives at `skills/miwarang/SKILL.md` with detailed references covering
the parameter contract, configuration, lifecycle and troubleshooting, and host
installation. The repository also ships `skills.sh.json` display metadata and
`npm run check:skill` to validate the skill files. After the npm package is
published, users who install it as a dependency can use the skills CLI's
experimental npm skill sync.

## Host differences

- **OMO/Senpi** — installs the extension. It registers separate delegate,
  wait, and cancel tools and attaches `omoThreadId` to background runs.
- **OpenCode** — installs the V2 plugin, which registers separate tools and
  checks the host permission rules before delegate/cancel operations.
- **Pi** — installs one `miwarang` tool with an `action` for delegate, wait, or
  cancel. Pi extensions run with the process's OS permissions.
- **OMP** — installs one `miwarang` tool and asks for interactive confirmation
  before delegate/cancel by default.
- **Claude Code and generic MCP hosts** — run the stdio MCP server. The host
  decides how to present and approve each tool call.

All adapters use the same Miwarang config and host-neutral service. Backend
models remain owned by their respective harnesses.
