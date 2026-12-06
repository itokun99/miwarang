# Install

One npm package, one command — the installer asks which host you use and wires
the right artifact:

```sh
npx miwarang init
```

The installer asks which host you use and wires the right artifact:

- **OMO / Senpi** — copies the extension into
  `~/.omo/agent/extensions/miwarang/` and seeds
  `~/.config/miwarang/config.json` from the example when none exists.
- **Pi** — copies the extension into `~/.pi/agent/extensions/miwarang.js`.
- **OpenCode** — copies the plugin into `.opencode/plugins/miwarang/`
  (or `~/.config/opencode/plugins/` with `--global`).
- **Claude Code** — registers the MCP server in the project `.mcp.json` and
  `~/.claude/claude.json`.
- **Other MCP host** — prints a ready-to-paste `mcpServers` snippet.

## Non-interactive install

```sh
npx miwarang init --target senpi
npx miwarang init --target pi
npx miwarang init --target opencode --global
npx miwarang init --target claude-code
npx miwarang init --target mcp
npx miwarang uninstall --target senpi
```

## Requirements

- Bun 1.4 or later
- At least one configured harness: OpenCode CLI, Command Code, Koma, or any
  command-line agent
- For the Senpi/OMO extension: Senpi 5.1.30 or later

## Install from source

Clone the repository and run the installer from the checkout:

```sh
git clone https://github.com/itokun99/miwarang.git
cd miwarang
bun install
bun src/installer.ts init
```

The extension is written in TypeScript and executed directly by Bun; a thin
`src/extension.js` shim keeps the installed wrapper working without changes.
Restart Senpi or run `/reload` to load the extension.

Once the global wrapper exists, start Senpi normally; do not also pass `-e`
for the same extension or Senpi will register its tools twice. Before
installing the wrapper, a one-off test can use:

```sh
senpi -e ~/Projects/miwarang/src/extension.ts
```

## Configuration path

Set `MIWARANG_CONFIG` to use a different config file; without it the extension
and MCP server read `~/.config/miwarang/config.json`. See
[configuration](../reference/configuration.md) for the full reference.

## MCP server

Any MCP host can run the server directly — see [MCP server](../guide/mcp-server.md).
