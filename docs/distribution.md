# Distribution

Where Miwarang is listed, and what is still missing. Keep this file current when a
listing lands; it is the checklist for the adoption work.

## Live today

- npm: [`miwarang`](https://www.npmjs.com/package/miwarang) (CLI + installer + MCP server)
- Docs site: <https://itokun99.github.io/miwarang/>
- GitHub: <https://github.com/itokun99/miwarang>

## One-line description (for lists and directories)

> Prompt-driven delegation across coding-agent harnesses: hand a task to OpenCode CLI,
> Command Code, Koma, or any CLI agent through a configurable chain that falls back on
> provider outages — while every harness keeps owning its model.

## Submission entries

### skills.sh

```sh
npx skills add itokun99/miwarang --skill miwarang
```

The repo carries `skills/miwarang/SKILL.md` (version pinned by `scripts/check-skill.mjs`)
and `skills.sh.json` grouping metadata, so the skill is indexable without a separate
repository.

### OpenCode plugin

```sh
opencode plugin add miwarang-opencode-plugin
```

`integrations/opencode-plugin` is publishable as an npm package (`npm pack --dry-run`
includes `dist/index.js`, `README.md`, `package.json`).

### Awesome lists (pull request to each, alphabetical position)

- `andyrewlee/awesome-agent-orchestrators`
- `bradAGI/awesome-cli-coding-agents`
- `VoltAgent/awesome-agent-skills`
- `hesreallyhim/awesome-claude-code` (agent-orchestration section)

## Positioning note (for the comparison the lists ask for)

Miwarang is infrastructure, not another wrapper: the delegation **chain** with
provider-failure fallback, durable wait/cancel, and an MCP server, versus per-CLI
slash commands (delegate-skills) or a messaging bus (AX). Each harness still owns its
model, which is why the chain can span vendors without proxying credentials.
