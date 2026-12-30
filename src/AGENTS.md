# SOURCE MODULES

## OVERVIEW
TypeScript source for the Miwarang Delegate Senpi extension, host-neutral delegation service, config validation, backend adapters, MCP server, and installer. Earned by module-boundary + symbol-density score.

## WHERE TO LOOK
| Concern | Location | Notes |
|---|---|---|
| Extension composition | `extension.ts` | `miwarangExtension` loads config; `setupExtension` builds RunStore, adapters, tracker, service, then registers `miwarang_delegate`; `createBackend` maps config type to adapter |
| Host-neutral service | `service.ts` | `createMiwarangService`: delegate/wait/cancel orchestration, envelope wrapping, run tracking |
| Delegation chain + fallback | `delegate-routing.ts` | `executeDelegate` walks `config.delegation` (or an explicit override); only `isProviderFailure` (quota/429/session-failure) advances; non-provider failures stop |
| Config load/validate | `config.ts` | v2 shape: `backends` (`opencode-cli`/`command`/`koma-sdk`), `delegation` list, `runsDirectory?`; removed legacy keys each get a v0.9.0 migration message |
| Result envelope | `envelope.ts` | `buildEnvelope` versioned delegate result |
| Streaming callbacks | `stream.ts` | `emitDelta` / `StreamSink` forward backend output chunks |
| Secret redaction | `redact.ts` | `redactSecrets` applied to stdout/stderr/resultText across backends |
| Wait/cancel tools | `run-tools.ts` | `registerRunTools` registers wait/cancel + `/miwarang` command; `backendForRun`: explicit backend → stored run record → chain order |
| Run persistence | `runs/store.ts` | `RunStore` writes opaque `run_<UUID>` JSON records, 0700/0600 modes, rejects path traversal |
| In-session status | `watch.ts` | `createRunTracker`, `formatStatusLine`, `formatRunTable`, `isTerminalState` |
| MCP stdio server | `mcp-server.ts` | JSON-RPC 2.0 newline-delimited; tools `miwarang_delegate`/`miwarang_wait`/`miwarang_cancel` |
| Host installer | `installer.ts` | `runInstall` targets: senpi, pi, opencode (project/global), claude-code, mcp (snippet) |
| Entry shim | `extension.js` | re-exports `./extension.ts` so JS entry points load |

## CONVENTIONS
- Bun executes `.ts` imports directly; no build step. Strict `tsc --noEmit` covers only `src/**/*.ts` (see tsconfig); tests and integrations are outside it.
- Miwarang never selects models: backends receive `{cwd, prompt, agent}` (plus optional `hand`, `resumeSessionId`); the harness owns its model/agent config. `{{agent}}`, `{{cwd}}`, `{{hand}}` and `{{sessionId}}` are the argv placeholders.
- Background command runs are parented by a detached supervisor (`src/backends/run-supervisor.ts` inlined as `bun -e`) that writes the final exit state to `<runId>.result.json`; startup recovery and `wait` share resolution in `src/runs/recovery.ts`.
- Prompts travel as one appended argv value or via stdin (`promptInput: "argument" | "stdin"`); never interpolated into a shell.
- Dependencies stay injectable: `setupExtension` takes config/backends/runStore/timers; backend factories take spawn/run-store seams.
- `omoThreadId` is the host session identity (`ctx.sessionId`), attached to background details and wait/cancel results; it is deliberately not written to persistent run records.
- Backends expose `runForeground`/`start`/`wait`/`cancel`; background fallback stops once a run ID exists.

## ANTI-PATTERNS
- Never interpolate a prompt into a shell command; use an argv array.
- Do not pass an OMO `agent:<name>` target as a harness agent override; separate namespaces.
- Do not add a free-only model filter or any model selection to routing.
- Do not persist prompts or environment variables in run records.
- Do not modify a user's live `~/.config/miwarang/config.json` from tests or the installer without asking.
