# BACKEND ADAPTERS

## OVERVIEW
Executor adapters behind the delegation chain: `command.ts` runs any configured CLI (both `opencode-cli` and `command` types), `koma.ts` speaks the Koma SDK protocol, `types.ts` defines the shared `BackendAdapter` contract. Earned as a distinct domain (845 LOC, three modules, 18+ refs).

## WHERE TO LOOK
| Concern | Location | Notes |
|---|---|---|
| Command invocation | `command.ts` `buildCommandInvocation` | Expands `{{agent}}`/`{{cwd}}` in args; appends prompt as one argv value or writes stdin; returns executable + argv separately |
| Command lifecycle | `command.ts` `createCommandBackend` | `runForeground`, `start` (background + RunStore record), `wait`, `cancel` (terminal state, exit code, signal); stdout chunks stream through `onUpdate` |
| OpenCode via CLI | `extension.ts` `createBackend` | `opencode-cli` maps to `createCommandBackend` with defaults `opencode run --agent {{agent}}` — there is no separate opencode backend file |
| Koma SDK adapter | `koma.ts` `createKomaBackend` | `openSession` + SDK turn protocol; same four lifecycle methods; protocol version and capability checks on adapter init |
| Adapter contract | `types.ts` | `BackendAdapter` (runForeground/start/wait/cancel), `BackendResult` |

## CONVENTIONS
- No model anywhere in the backend surface: invocation is `{cwd, prompt, agent}`; the harness picks its own model.
- `redactSecrets` (src/redact.ts) is applied to command stdout/stderr/resultText and Koma assistant text before anything is returned or stored.
- Provider failures (quota/429/OpenCode session-failure patterns) signal fallback; all other failures are surfaced as-is so the chain stops.
- Background runs write lifecycle records to `RunStore` immediately; `wait` resolves from the store after the process exits.

## CONVENTIONS (continued)
- Foreground provider failures (quota/429/OpenCode session-failure patterns) are the only fallback signal; a background start failure falls back only before a run ID is returned.
- Command timeout (config `timeoutMs`) surfaces as an error, not a silent kill.
- Koma adapter validates the protocol version and required capabilities at construction; mismatches fail closed.

## ANTI-PATTERNS
- Never shell-interpolate a prompt; argv array only.
- Do not add a `--model` flag or model candidate list.
- Do not store prompts or env vars in run records.
- Do not mark a non-provider error as fallback-worthy to "retry" it.
- Do not hand-roll OpenCode REST calls; the `opencode-cli` type exists precisely to avoid the experimental API.
