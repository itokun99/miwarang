# MCP server

Any MCP-speaking host (Claude Code, Cursor, OpenCode, …) can run the Miwarang
stdio server directly:

```sh
MIWARANG_CONFIG=~/.config/miwarang/config.json bun src/mcp-server.ts
```

The server speaks JSON-RPC 2.0 over stdio and exposes three tools:

- `miwarang_delegate`
- `miwarang_wait`
- `miwarang_cancel`

Every result carries the versioned envelope documented in the
[tools reference](../reference/tools.md).

## Registering with a host

The installer wires this for Claude Code (`npx miwarang init --target
claude-code`) and prints a ready-to-paste snippet for other hosts:

```json
{
  "mcpServers": {
    "miwarang": {
      "command": "bun",
      "args": ["src/mcp-server.ts"],
      "env": { "MIWARANG_CONFIG": "~/.config/miwarang/config.json" }
    }
  }
}
```

`MIWARANG_CONFIG` overrides the config path; the default is
`~/.config/miwarang/config.json`. See
[configuration](../reference/configuration.md).
