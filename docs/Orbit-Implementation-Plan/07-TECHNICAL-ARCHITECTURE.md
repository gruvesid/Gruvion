# Orbit Technical Architecture

## High-Level Flow

```
Visual Builder (React + React Flow)
        ↓
Workflow Schema (JSON)
        ↓
Execution Engine (orbit-agent-run / workflow-executor)
        ↓
Node SDK + Integrations (connectors, code-sandbox)
        ↓
Data + AI + Security
```

## Node SDK Contract

Each node type must define:

- **Input schema:** What data it expects (from previous steps)
- **Output schema:** What it produces for downstream steps
- **Config schema:** User-editable parameters (API URL, code, conditions)
- **Credentials:** Optional; OAuth2, API key, etc.
- **Error handling:** Continue / Stop / Retry

## Execution Model

- **DAG execution:** Steps run in topological order.
- **Conditional branching:** Steps with `run_if` / `run_if_branch` only run when condition matches.
- **Parallel branches:** Independent branches can run in parallel (future).
- **Context:** `steps.{id}.output`, `trigger`, env vars.

## Plugin / Connector Pattern

- Connectors live in `apps/api/src/services/connectors/`.
- Credentials in vault; connectors fetch by connection ID.
- Node config references connection (e.g. `connection_id: "slack_prod"`).

## Security

- Code execution: Sandboxed (existing code-sandbox).
- Secrets: Never in workflow JSON; use vault refs.
- RBAC: Workflow run scoped to org/user.
