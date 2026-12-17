# How delegation works

```text
calling agent
  │  miwarang_delegate(prompt)
  ▼
Miwarang
  │  walks the `delegation` chain, in order
  ▼
backend 1 ── provider failure ──▶ backend 2
  │         (quota, 429, session)        │
  └──────────────┬───────────────────────┘
                 ▼
   result returns to the caller, which
   validates it
```

Background runs short-circuit that path: `miwarang_delegate` returns a
`runId` as soon as the backend starts, and the caller later collects the
terminal result with `miwarang_wait` or stops it with `miwarang_cancel`.

1. The calling agent invokes `miwarang_delegate` with a `prompt` (plus optional
   `mode`, `backend`, `cwd`).
2. Miwarang walks the configured `delegation` chain in order and hands the
   prompt to the first available backend.
3. The backend harness (OpenCode CLI, Command Code, Koma, …) executes the task
   with its own configured model and agent.
4. The result returns to the caller, which validates it.

There are no routes and no targets: the prompt is the contract. If a backend
fails with a provider error (quota, rate limit, upstream session failure),
Miwarang continues to the next backend in the chain for foreground work and
for background work before a run ID is returned. Once a background run has
started, failures surface through `miwarang_wait` instead of being retried
silently.

## Per-backend agents

Each backend can name the agent its harness should run, via the backend's own
`agent` config field. For example, OpenCode can delegate to an `Orchestrator`
agent while Command Code delegates to its `General` agent. Miwarang passes that
agent through (`--agent {{agent}}` for OpenCode) and never overrides a
harness's model.

## Background runs

Background runs carry the caller's thread/session identity (`omoThreadId`)
alongside the backend run/session ID, so the main orchestrator can correlate
and validate results. Track them with:

- The TUI footer status line (active runs and runtime).
- `/miwarang` — lists tracked runs with state, elapsed time, and backend.
- `miwarang_wait` — retrieves a terminal result by the returned `runId`.
- `miwarang_cancel` — requests cancellation using that same identifier.

There is no separate DAG watch process to become orphaned; the main agent can
start multiple background delegations and wait for each returned ID.

See the [tools reference](../reference/tools.md) for the exact contract and
[lifecycle](../reference/lifecycle.md) for terminal states and troubleshooting.
