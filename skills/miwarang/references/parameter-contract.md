# Parameter and result contract

## Delegate

```ts
miwarang_delegate({
  prompt?: string,
  tasks?: Array<{ prompt: string, backend?: string, hand?: string }>,
  mode?: "foreground" | "background",
  backend?: string,
  cwd?: string,
  hand?: string,
  resume?: boolean,
  sessionId?: string,
  output_contract?: "full" | "summary" | "json",
})
```

- `prompt` is required unless `tasks` is given. Preserve the full task,
  constraints, and acceptance criteria.
- `tasks` fans out independent delegations concurrently; a per-item error
  never fails the aggregate call, and result order matches input order.
- `hand` targets a remote execution node. The backend must declare the
  `hand` capability; otherwise the call fails naming the backend.
- `resume: true` continues a stored session given in `sessionId` as a new
  turn. It requires the backend to configure `resumeArgs`; without it the
  call fails explicitly.
- `output_contract` defaults to `full`; `summary` caps the redacted text at
  4 KB and `json` returns only the structured details.
- `mode` defaults to `foreground`.
- `backend` is optional. Omit it to follow the configured delegation chain.
  Setting it explicitly selects only that backend for this call.
- `cwd` is an optional absolute project directory.
- Do not pass `target`, `model`, or `agent`; these are not delegate inputs.

## Wait and cancel

Senpi/OMO, OpenCode, and MCP expose separate tools:

```ts
miwarang_wait({ runId?: string, sessionId?: string, backend?: string })
miwarang_cancel({ runId?: string, sessionId?: string, backend?: string })
```

Pi and OMP expose the same operations through their single `miwarang` tool:

```ts
{ action: "wait" | "cancel", runId: string, backend?: string }
```

Use the exact `runId` returned by a background delegate call. Do not invent
an ID or use a different run's ID.

## Result envelope

Delegate results include a versioned envelope in structured tool details:

```json
{
  "version": 1,
  "state": "completed",
  "backend": "opencode",
  "resolvedVia": "primary",
  "mode": "foreground",
  "exitCode": 0
}
```

The envelope may also include `runId`, `sessionId`, `signal`, `agent`,
`fallback`, `fallbackIndex`, and `omoThreadId`. A background start returns
the run/session ID and `state: "running"`. Wait and cancel return the
terminal state and backend exit/signal information when available.

The host may display the envelope as text instead of structured details. Do
not parse success from the text alone; inspect the state and validate the
delegated work in the workspace.
