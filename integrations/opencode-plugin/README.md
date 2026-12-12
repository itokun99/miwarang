# miwarang-opencode-plugin

Miwarang delegation tools for [OpenCode](https://opencode.ai) v2: `miwarang_delegate`,
`miwarang_wait`, and `miwarang_cancel`. A delegated task is handed to the configured
delegation chain (OpenCode CLI, Command Code, Koma, or any command-line agent); each
harness keeps owning its model and agent — Miwarang never selects a model.

## Install

```sh
opencode plugin add miwarang-opencode-plugin
```

Or add it to `opencode.jsonc`:

```jsonc
{
  "plugins": ["miwarang-opencode-plugin"]
}
```

Configure the delegation chain in `~/.config/miwarang/config.json` (run
`npx miwarang init` to create one, `npx miwarang doctor` to check it).

## Tools

- `miwarang_delegate` — hand a prompt to the chain. Returns a result, or a run id for background work.
- `miwarang_wait` — collect a background run's result.
- `miwarang_cancel` — stop a background run.

`miwarang_delegate` and `miwarang_cancel` ask OpenCode's permission gate before executing.

## License

MIT. Source: [itokun99/miwarang](https://github.com/itokun99/miwarang).
