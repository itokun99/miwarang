# HOST INTEGRATIONS

## OVERVIEW
Native adapters for non-Senpi hosts, one package per host with a checked-in `dist/` bundle (sources are TypeScript; dist is generated, >1000 LOC each — never hand-edit). Earned as a distinct domain (three host packages, own package.json per package).

## WHERE TO LOOK
| Host | Entry | Behavior |
|---|---|---|
| OpenCode V2 | `opencode-plugin/index.ts` → `dist/index.js` | Registers three tools; delegate and cancel call `permission.assert` before executing |
| Pi | `pi-extension/miwarang.ts` → `dist/miwarang.js` | Registers one `miwarang` tool handling delegate, wait, and cancel actions |
| OMP | `omp-extension/miwarang.ts` → `dist/miwarang.js` | Same combined tool; exec-tier actions confirmed by default; `MIWARANG_OMP_CONFIRM=0` disables confirmation |

## STRUCTURE
Each package holds its TypeScript entry, a generated `dist/` bundle, a package.json pointing at dist, and (opencode-plugin) an ignore file for build artifacts.

## CONVENTIONS
- Each package mirrors the shared service contract (`createMiwarangService` from `src/service.ts`) but is bundled standalone — the dist bundle must be rebuilt when the shared source changes.
- Host permission/confirmation surfaces differ: OpenCode gates via `permission.assert`, OMP uses an env-togglable confirm step. Keep host gating in the adapter, not in the service.
- `omoThreadId` on these hosts is the host's session id (`context.sessionID` in OpenCode).

## CONVENTIONS (continued)
- Bundles are built with `bun build` per package; package.json in each package points `main`/`exports` at `dist/`.
- Integration tests (`test/integrations.test.ts`) pin the registered tool surface and gating; run them after touching any entry — the OMP leg can skip via env when its runtime is absent.
- MCP is not an integration package: hosts wanting MCP use `src/mcp-server.ts` via the `mcp` installer target.
- Each adapter re-validates the service result envelope before rendering host output, so envelope changes require rebuilding all three.

## ANTI-PATTERNS
- Never hand-edit anything under `dist/`; regenerate.
- Do not add a model or agent override specific to one host at the service layer.
- Do not skip the permission/confirmation gate in an adapter.
