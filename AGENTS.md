# PROJECT KNOWLEDGE BASE

**Generated:** 2026-12-05
**Commit:** e0b6fcb
**Branch:** main

## OVERVIEW
Miwarang Delegate: a unified prompt-driven delegation tool. Hosts (Senpi/OMO extension, OpenCode V2 plugin, Pi/OMP extensions, MCP clients) hand a plain prompt to Miwarang; a configured `delegation` chain of harness backends (OpenCode CLI, Command Code, Koma SDK) executes it with their own model/agent. TypeScript on Bun, no build step, one runtime dep (`typebox`).

## STRUCTURE
```
miwarang/
├── src/                  # extension entry, service, routing, config, MCP server, installer
│   ├── backends/         # command + koma adapters, adapter contract
│   └── runs/             # persistent run_<uuid> store (0600 JSON)
├── integrations/         # opencode-plugin/, pi-extension/, omp-extension/ (+ checked-in dist/)
├── skills/miwarang/      # canonical Agent Skill (SKILL.md + 4 references)
├── test/                 # bun:test suites by module + support/extension-harness.ts
├── scripts/              # check-skill.mjs (skill consistency gate)
├── bin/miwarang.js       # Node-shebang launcher -> spawns Bun on src/installer.ts
├── docs/releases/        # v0.1.0–v0.10.4 release notes (gh release body is the file verbatim)
└── config.example.json   # v2 config: backends + delegation chain
```

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| Change delegation behavior | `src/delegate-routing.ts` | chain walk, provider-failure fallback (`isProviderFailure`) |
| Add a backend type | `src/backends/` + `createBackend` in `src/extension.ts` + validation in `src/config.ts` | follow CONTRIBUTING.md |
| Config validation / legacy migration | `src/config.ts` | removed keys (routes, defaultRoute, defaultModels, pricePolicy, defaultBackend, blockNativeTask) each emit a v0.9.0 migration message |
| Host-neutral service API | `src/service.ts` | `createMiwarangService` — delegate/wait/cancel + envelope |
| MCP server | `src/mcp-server.ts` | JSON-RPC 2.0 stdio; three miwarang_* tools |
| Installer targets | `src/installer.ts` | senpi, pi, opencode, claude-code, mcp snippet |
| npm CLI entry | `bin/miwarang.js` | Node shebang; spawns `bun src/installer.ts` |
| Wait/cancel resolution | `src/run-tools.ts` | explicit backend → stored run record → chain order |
| Run persistence | `src/runs/store.ts` | opaque run IDs; path-traversal rejection |
| In-session status | `src/watch.ts` | tracker, status line, `/miwarang` table |
| Skill payload + gate | `skills/miwarang/`, `scripts/check-skill.mjs` | `npm run check:skill` must pass |
| Release notes | `docs/releases/<v>.md` | `## Fixed` / `## Included` / `## Verification` with concrete counts |

## CODE MAP
Refs = identifier occurrences under `src/` + `test/`.

| Symbol | Type | Location | Refs | Role |
|--------|------|----------|------|------|
| RunStore | interface | `src/runs/store.ts` | 28 | persistent run records |
| MiwarangConfig | interface | `src/config.ts` | 22 | config v2 contract |
| createCommandBackend | function | `src/backends/command.ts` | 18 | CLI adapter lifecycle |
| BackendAdapter | interface | `src/backends/types.ts` | 16 | adapter contract |
| backendForRun | function | `src/run-tools.ts` | 15 | run→backend resolution |
| TrackedRun | interface | `src/watch.ts` | 14 | in-memory run state |
| redactSecrets | function | `src/redact.ts` | 13 | cross-backend redaction |
| isTerminalState | function | `src/watch.ts` | 13 | terminal run detection |
| createRunTracker | function | `src/watch.ts` | 11 | session run tracker |
| BackendConfig | interface | `src/config.ts` | 10 | per-backend config |
| runInstall | function | `src/installer.ts` | 10 | host installer dispatch |
| buildCommandInvocation | function | `src/backends/command.ts` | 10 | argv construction |
| createKomaBackend | function | `src/backends/koma.ts` | 9 | Koma SDK adapter |
| RunRecord | interface | `src/runs/store.ts` | 8 | stored record shape |
| createMiwarangService | function | `src/service.ts` | 7 | host-neutral service |
| validateConfig | function | `src/config.ts` | 7 | config v2 gate |
| buildEnvelope | function | `src/envelope.ts` | 6 | versioned result envelope |
| loadConfig | function | `src/config.ts` | 5 | read + validate |
| setupExtension | function | `src/extension.ts` | 4 | compose adapters/tools |
| executeDelegate | function | `src/delegate-routing.ts` | 3 | chain execution |
| emitDelta | function | `src/stream.ts` | 3 | streaming callbacks |
| registerRunTools | function | `src/run-tools.ts` | 3 | wait/cancel + /miwarang |

## CONVENTIONS
- Bun executes `.ts` imports directly, `.ts` suffix in imports, no build step; strict `tsc --noEmit` covers only `src/**/*.ts`.
- Miwarang is model-agnostic: backends get `{cwd, prompt, agent}`; never a model. `{{agent}}`/`{{cwd}}` are the only argv placeholders.
- Prompt transport is one argv value or stdin (`promptInput`), never shell interpolation.
- Tests are `bun:test`, split by module; `test/support/extension-harness.ts` provides mock backends and a UI recorder.
- Integrations ship checked-in `dist/` bundles; regenerate, never hand-edit.

## ANTI-PATTERNS (THIS PROJECT)
- Never commit API keys, tokens, or generated run data; never edit a user's live `~/.config/miwarang/config.json`.
- Never select or pass a model anywhere in Miwarang; the harness owns it.
- Do not publish/release or push this repository unless the user asks.
- Do not load the extension through both the global wrapper and `senpi -e` (double registration).

## UNIQUE STYLES
- Release flow: bump `package.json`, write `docs/releases/<v>.md` (Fixed/Included/Verification with concrete counts), `chore(release): vX.Y.Z` commit, annotated tag, `gh release create --notes-file`.
- Verification claims cite commands and counts, never adjectives.
- Skill version is pinned by `scripts/check-skill.mjs` (currently 1.2.0) and must match `skills/miwarang/SKILL.md`.

## COMMANDS
```bash
bun install                                   # typebox only
bun test                                      # full suite
npm run check                                 # tsc --noEmit (src/)
npm run check:skill                           # skill consistency gate
npx miwarang init                             # interactive installer (published package)
bun src/installer.ts init --target mcp        # local installer
MIWARANG_CONFIG=path bun src/mcp-server.ts    # run MCP server
senpi -e ./src/extension.ts                   # one-off load; omit if global wrapper present
```

## NOTES
- `MIWARANG_CONFIG` overrides the config path; default `~/.config/miwarang/config.json`; invalid config fails extension load.
- Senpi caches the extension module; `/reload` after editing `src/`.
- `.omo/`, `.commandcode/`, `docs/superpowers/plans/` are local state, git-ignored.
- npm dist-tags: `latest` = 0.10.4, `legacy` = 0.10.3.
