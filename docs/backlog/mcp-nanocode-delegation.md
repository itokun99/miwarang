# MCP Delegation Hardening & Nanocode Adapter

Backlog and technical RFC. Status: **proposal, awaiting review**. No implementation code changes are part of this document.

Date: 2026-12-16
Repo: `itokun99/miwarang`

---

## 1. What I verified (and what I could not)

| Claim from the brief | Verdict | Evidence |
|---|---|---|
| Naocode ships native harnesses for Codex, Claude, Antigravity and Pi | Verified | [nanocode README](https://github.com/nanocodexyz/nanocode): "native backends for Codex, Claude, Antigravity ... and Pi" |
| `--harness`, `--model`, `--thinking`, `--tier` exist as per-run flags | Verified | README master: "`--model`, `--harness`, `--thinking`, `--tier` and `NANOCODE_MODEL` still win for one run"; `nc default claude opus high fast` persists defaults |
| `NANOCODE_NC=0` skips the `nc` alias | Verified | README: "set NANOCODE_NC=0 to skip the nc alias" |
| GateLog is an append-only session log on SQLite / Postgres / Durable Objects | Verified | README, "Cloud agents are a database problem" |
| Code Mode exposes every tool as an async JS function; subagents take typed `output_contract` and are awaited with `wait_agent` | Verified | README, "Code Mode: compose tools in code, not context" |
| Hands: any machine dials outbound over WSS; a cell targets one with `hand: "<name>"`; pair with `nanocode hand <url> --name dev -C <dir>` | Verified | README, "The Hands protocol"; "Pair a hand" |
| `nc` is a single Rust binary; `nanocode-ts` is distributed as release tarballs, not npm | Verified | README install block, TS tab in [docs](https://nanocode.xyz/docs/introduction/getting-started) |
| Nanocode speaks MCP | **Not found** | No MCP section in the README or getting-started docs. Nanocode is a CLI/SDK harness, not an MCP server. |
| Exact headless invocation (`nanocode exec ...`, prompt via argv or stdin) | **Unverified** | Needs `nc --help` from a machine with `nc` installed; I did not install it here. |

Consequence: integrating Nanocode is a **CLI backend** concern (`command` type in Miwarang), not a new MCP transport. Miwarang would be the MCP server; `nc` is the process Miwarang spawns.

Direction check (2026-12-16): Nanocode is **not** a general orchestration gateway for other harnesses. Its native backends are Codex, Claude and Antigravity (`crates/README.md`), plus a minimal Pi-style loop; it has no delegation to opencode, commandcode, koma, pi-host or senpi. Its MCP support is a **client** (`nanocode-mcp`, `nanocode-mcp-tools`), so the only possible reverse path is Nanocode-as-MCP-client calling Miwarang's server, which is unverified. Treat Nanocode as an **optional extra backend**, and adopt its ideas (Code Mode contracts, GateLog durability, Hands) rather than its orchestrator role.

Custom provider support: not verified. The only documented model access paths are subscriptions, API keys, cloud-provider integrations, and Machine Payments; the Codex client crate mentions "gateways" without public detail.

---

## 2. Current MCP architecture (audited)

- One stdio MCP server: `src/mcp-server.ts`. JSON-RPC 2.0, newline-delimited, hand-rolled. Protocol versions: `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05` (`mcp-server.ts:26`).
- Tools: `miwarang_delegate`, `miwarang_wait`, `miwarang_cancel` (`mcp-server.ts:51`). No resources, prompts, progress notifications, or cancellation handling.
- "Adapter registry" is a two-line switch: `createBackend(id, backend, store)` maps config `type` to a factory (`mcp-server.ts:38`, mirrored in `extension.ts`). Types: `opencode-cli`, `command`, `koma-sdk` (`config.ts:3`). There is no per-harness MCP adapter, and `pi` / `senpi` are **hosts** Miwarang installs into (`installer.ts:20`), not delegation harnesses.
- Delegation chain: `executeDelegate` walks `config.delegation` (or one override), advancing only on provider failures (`delegate-routing.ts`).
- Session/output handling: `RunStore` writes `run_<uuid>.json` records (0600) with lifecycle fields; `wait`/`cancel` resolve a run by explicit backend → stored record → chain order (`run-tools.ts`). Result text is redacted (`redact.ts`).
- MCP result shape: `toolResult(text, details)` always returns the full text plus pretty-printed JSON details (`mcp-server.ts:93`).

---

## 3. Gap analysis

| # | Gap | Where it bites | Severity |
|---|---|---|---|
| G1 | **No output contract.** Every call returns full text + full JSON details. A Nanocode/Codex run can emit hundreds of KB into the orchestrator context. | `mcp-server.ts:93`, `service.ts` | High |
| G2 | **No resume.** MCP `wait`/`cancel` accept only `runId` (`mcp-server.ts` schemas) while `run-tools.ts:39` already supports `sessionId`. Delegation records never store a harness `sessionId`, and the in-process `active` map in `command.ts` is lost when the MCP server restarts. | `mcp-server.ts`, `runs/store.ts`, `backends/command.ts` | High |
| G3 | **No fan-out aggregation.** MCP clients can issue concurrent `tools/call`s (the handler is async), but there is no batch input and no per-item partial-failure report. | `mcp-server.ts` | Medium |
| G4 | **No remote target.** Only `cwd` is forwarded; there is no `hand`-like selector, and no backend capability declaration for it. | `mcp-server.ts:61`, `backends/types.ts` | Medium |
| G5 | **New harness = config only.** A CLI harness is already expressible as a `command` backend with `args`; nothing validates harness-specific hazards (binary alias, prompt transport). | `config.ts`, `installer.ts` | Low |
| G6 | **Model-selection conflict.** The brief proposes passing `--model` / `--thinking` / `--tier`. Repo rule: "Never select or pass a model anywhere in Miwarang" (`AGENTS.md`, `src/backends/AGENTS.md`). | design decision | High (decision) |
| G7 | **Background runs die with the server.** Children are spawned by the MCP server process; a host restart orphans them and `wait` cannot re-attach. | `backends/command.ts` | High |
| G8 | **No MCP cancellation.** `notifications/cancelled` is ignored; every notification is dropped (`mcp-server.ts:171`), and a long foreground call cannot be interrupted from the client. | `mcp-server.ts` | Medium |

---

## 4. Backlog

Complexity: **S** < 1 day, **M** 1-3 days, **L** 3-7 days, **XL** > 1 week.

### Epic MCP-NC: Harden MCP delegation and add Nanocode

#### MVP (ship first)

**NC-1 - Document Nanocode as a `command` backend profile** (S)
- Task: add a `config.example.json` entry and a docs page showing `nanocode` with `promptInput`, `args` including the desired `--harness`, and `timeoutMs`.
- Acceptance: a config using `command: "nanocode"` validates with `miwarang config --check`; a delegation through it completes in PTY QA; no code change to `src/`.

**NC-2 - `nc` alias collision guard** (M)
- Task: `miwarang doctor` warns when the configured command resolves to a non-Nanocode `nc` (BSD netcat on macOS) and suggests `nanocode` or `NANOCODE_NC=0`.
- Acceptance: doctor reports `nc` → netcat as a warning with the fix, `nanocode` as ok; test covers both via a fake `PATH`.

**OC-1 - `output_contract` on all three MCP tools** (M)
- Task: enum `full | summary | json`, default `full` (backward compatible). `summary`: redacted text capped (e.g. 4 KB tail + truncation marker). `json`: the envelope only, no raw text.
- Acceptance: schema published in `tools/list`; each mode tested on a 1 MB fake output; secrets still redacted; default behavior byte-identical to today.

**RS-1 - Persist and accept harness `sessionId`** (M)
- Task: store `sessionId` (when the adapter returns one) in the run record; add `sessionId` to the MCP `wait`/`cancel` schemas.
- Acceptance: delegate (background) → wait by `sessionId` works; store record contains no prompt or env; record is 0600.

#### Next

**RS-2 - Resume a delegated session as a new turn** (L)
- Task: optional backend config `resumeArgs` (argv template with `{{sessionId}}`, e.g. `["exec", "--resume", "{{sessionId}}"]`) plus MCP `resume: true` flag on `delegate` that reuses a stored `sessionId` instead of starting fresh.
- Acceptance: an interrupted run can be continued with one call; when a backend has no `resumeArgs`, the call fails with an explicit error, never silently starts a new session.
- Note: warm resume **latency** is Nanocode's GateLog property; Miwarang only stores and replays the session id.

**RM-1 - `hand` target with capability gating** (M)
- Task: `hand?: string` on `miwarang_delegate`; `{{hand}}` placeholder in backend args; a backend must declare `supportsHand: true` in config or the call is rejected.
- Acceptance: with a hand-capable backend the value reaches argv; with any other backend the error names the backend and the missing capability.

**MC-1 - MCP cancellation and progress** (M)
- Task: honor `notifications/cancelled` by aborting the in-flight run; emit `notifications/progress` when the client sends a progress token.
- Acceptance: a cancelled foreground call terminates the child process (no orphan) and replies with a cancelled error object.

**RS-3 - Recover runs after a server restart** (L)
- Task: on startup, read non-terminal run records; `wait` re-attaches by pid liveness instead of the in-memory map.
- Acceptance: kill the MCP server mid-run, restart, `wait` returns the final state of the child still running; a dead pid resolves to `failed` with the last recorded state.

#### Advanced (only after the above)

**FO-1 - Fan-out with partial failure** (L)
- Task: `miwarang_delegate` accepts `tasks: [{prompt, backend?, hand?}]` and returns one aggregated result with per-item `ok | error`; concurrency capped by config.
- Acceptance: 3 tasks, one failing backend → 2 successes + 1 item error, aggregated call does not throw; ordering preserved.

**NC-3 - First-class `nanocode-cli` backend type** (M, *not recommended yet*)
- Task: sugar over `command` with Nanocode defaults.
- Recommendation: **skip**. It duplicates `command` and bakes harness choices into Miwarang. Revisit only if `resumeArgs`/`hand` need Nanocode-specific semantics.

---

## 5. MCP tool schema proposal

```json
{
  "name": "miwarang_delegate",
  "inputSchema": {
    "type": "object",
    "properties": {
      "prompt": { "type": "string" },
      "mode": { "type": "string", "enum": ["foreground", "background"] },
      "backend": { "type": "string" },
      "cwd": { "type": "string" },
      "hand": { "type": "string", "description": "Optional remote execution node; only backends declaring supportsHand accept it." },
      "sessionId": { "type": "string", "description": "Optional harness session to continue." },
      "resume": { "type": "boolean", "description": "Continue sessionId instead of starting a new session." },
      "output_contract": { "type": "string", "enum": ["full", "summary", "json"], "default": "full" },
      "tasks": {
        "type": "array",
        "description": "Optional fan-out. Mutually exclusive with prompt.",
        "items": {
          "type": "object",
          "properties": { "prompt": { "type": "string" }, "backend": { "type": "string" }, "hand": { "type": "string" } },
          "required": ["prompt"]
        }
      }
    },
    "required": []
  }
}
```

`miwarang_wait` / `miwarang_cancel`: add `sessionId` (existing `runId` stays), keep `backend`.

Aggregated fan-out result:

```json
{
  "items": [
    { "index": 0, "ok": true, "backend": "nanocode", "sessionId": "…", "text": "…" },
    { "index": 1, "ok": false, "backend": "koma", "error": "quota exceeded" }
  ],
  "ok": 1,
  "failed": 1
}
```

---

## 6. Driver interface proposal

Keep `BackendAdapter` as is; add optional, backward-compatible members:

```ts
export interface BackendCapabilities {
  resume?: boolean;   // honors resumeArgs / sessionId
  hand?: boolean;     // accepts {{hand}}
  fanOut?: boolean;   // safe to run concurrently within one server
}

export interface BackendAdapter {
  type?: string;
  capabilities?: BackendCapabilities;
  runForeground(request: DelegateRequest & { sessionId?: string; hand?: string }): Promise<BackendResult>;
  start(request: DelegateRequest & { sessionId?: string; hand?: string }): Promise<BackendResult>;
  wait?(id: string): Promise<BackendResult>;
  cancel?(id: string): Promise<BackendResult>;
}
```

Backends without `capabilities` keep today's behavior; `supportsHand`/`resumeArgs` come from `BackendConfig`, so no new backend type is required.

---

## 7. Edge cases and risks

- **`nc` alias.** On macOS `nc` is BSD netcat. Never default to `nc`; prefer `nanocode` and let `NANOCODE_NC=0` disable the alias. Doctor must check the resolved binary.
- **Auth and subscriptions differ per harness.** Nanocode itself states it is an independent client and that subscription access is subject to each provider's terms and enforcement; API keys or cloud integrations are the alternative paths. Miwarang must not store or forward credentials; the harness owns auth. Document this per harness instead of pretending a uniform login.
- **Model flags conflict with a core rule.** `--model/--thinking/--tier` imply model selection. Recommendation: Miwarang stays model-agnostic; users put those flags in their own backend `args`. Needs your sign-off (open question Q1).
- **MCP timeouts.** Many hosts cap a single `tools/call` (often ~60 s). Long builds must use `mode: background` + `wait`; document that and prefer `timeoutMs` below the host cap for foreground.
- **Partial failure in fan-out.** Never throw on the aggregate; per-item errors are data. A provider failure inside one item may still advance that item's chain (existing rule).
- **Background runs and server lifetime.** Until RS-3, a host restart loses the child. Say so in the docs now.
- **Context flooding.** `output_contract` is also the mitigation for prompt injection through harness output: capped, redacted, and clearly marked as delegated text.
- **Resume semantics.** Resume is a *new turn* with the stored session, not a replay of a killed process; the prompt is not persisted (by design), so the caller must resend intent.

---

## 8. Open questions for review

- **Q1.** Do we keep Miwarang model-agnostic (harness flags only in user `args`), or is `--harness` (not `--model`) acceptable as a first-class field?
- **Q2.** Is `hand` generic (any backend declaring support) or Nanocode-specific (`nanocodeHand`)?
- **Q3.** Should `output_contract` default to `summary` for MCP (breaking) or stay `full` (compatible) in v1?
- **Q4.** Fan-out: implement in Miwarang (FO-1) or leave it to the MCP client, which can already issue parallel calls?
