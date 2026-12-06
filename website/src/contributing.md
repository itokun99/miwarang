# Contributing

Thanks for helping improve Miwarang Delegate.

## Before you start

- Use Bun 1.4 or later.
- Keep changes focused and describe the user-visible behavior they affect.
- Do not commit API keys, access tokens, local agent credentials, or generated
  run data.
- Open an issue or discussion first for substantial behavior or configuration
  changes.

## Development

Install dependencies and run the tests:

```sh
bun install
bun test
bunx tsc --noEmit
```

For changes to OpenCode integration, also test with a local OpenCode v2 service
and a model available in its authenticated catalog. Do not hardcode credentials
or OpenCode-specific headers; use the local `opencode api` command.

## Documentation website

The docs site lives in `website/` and is built with VitePress:

```sh
bun run docs:dev       # dev server with hot reload
bun run docs:build     # generate release pages + production build
bun run docs:preview   # serve the built dist locally
```

Release pages are generated from `docs/releases/*.md` by
`scripts/gen-release-pages.mjs`; edit release notes there, not in
`website/src/releases/`.

## Adding a backend

- Add a backend adapter under `src/backends/`.
- Register its backend type in `src/extension.ts`.
- Use executable-plus-argv invocation for command-line tools; do not
  interpolate prompts into a shell command.
- Add tests for argument construction, foreground results, background tracking,
  and cancellation.
- Update `config.example.json` and the README with the backend configuration.

## Pull requests

Include a concise summary, the reason for the change, and the verification
commands you ran. Keep generated files, local configuration, and test
credentials out of the pull request.

## License

Miwarang Delegate is distributed under the MIT License. See
[LICENSE](https://github.com/itokun99/miwarang/blob/main/LICENSE).
