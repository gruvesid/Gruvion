# Phase 1: Core Nodes Parity

> Add nodes that exist in Workflow (Build) but are missing in Orbit. **Status: Complete.**

## Scope

| Node | StepType | Backend Handler | UI Config |
|------|----------|-----------------|-----------|
| Code | `code` | Sandboxed JS (code-sandbox service) | Code editor, timeout |
| Set | `set` | Key-value map | Field editor (key → expression) |
| Wait | `wait` | Delay (ms or ISO duration) | Duration input |
| Switch | `switch` | Multi-branch conditions | Rules editor (condition → output) |
| Merge | `merge` | Combine two inputs | Mode: append/merge |
| Send Email | `send_email` | SMTP / Gmail connector | To, subject, body |
| Send Slack | `send_slack` | Slack connector | Channel, message |

## Files to Modify

| File | Changes |
|------|---------|
| `apps/web/src/components/orbit/WorkflowFlowCanvas.tsx` | Add `code`, `set`, `wait`, `switch`, `merge`, `send_email`, `send_slack` to `StepType` and `STEP_META` |
| `apps/web/src/components/orbit/OrbitNodePalette.tsx` | Add 7 new steps to `ORBIT_STEPS` |
| `apps/web/src/components/orbit/` (step config panels) | Add config UI for each new step type |
| `apps/api/src/services/orbit-agent-run.ts` | Extend execution to handle new step types |
| `apps/api/src/routes/workflows.ts` | Ensure workflow run accepts new node types |

## Step Node Rendering

- **Code:** Single output handle
- **Set:** Single output handle
- **Wait:** Single output handle
- **Switch:** Multiple source handles (one per rule + default)
- **Merge:** Two target handles (A, B), one source
- **Send Email / Slack:** Single output handle

## Backend Dependencies

- Code: `apps/api/src/services/code-sandbox.ts` (existing)
- Set: Inline expression evaluation
- Wait: `setTimeout` / job queue delay
- Switch: Expression evaluation per rule
- Merge: Pass-through / array concat
- Email: `apps/api/src/services/connectors/email.ts` (if exists) or SMTP
- Slack: `apps/api/src/services/connectors/slack.ts` (existing)

## Implemented

**UI:**
- **WorkflowFlowCanvas.tsx:** StepType, STEP_META, StepNode handles for code, set, wait, switch (3 outputs), merge (2 inputs)
- **OrbitNodePalette.tsx:** 7 new steps in palette
- **orbit/canvas/page.tsx:** STEP_META, DEFAULT_CONFIG, config panels, validation, processDesc

**Backend (AI service + API):**
- **orbit_routes.py:** Handlers for set, wait, switch, code, merge, send_email, send_slack
- **API orbit.ts:** Internal endpoints `/api/orbit/internal/execute-code`, `execute-email`, `execute-slack`
- Code step: calls API code-sandbox via internal endpoint
- Set: interpolates fields JSON, returns object
- Wait: asyncio.sleep
- Switch: evaluates rule1/rule2, outputs "1", "2", or "default"
- Merge: combines input_a and input_b (append arrays or merge objects)
- Send Email: uses SMTP from env via sendNotificationEmail
- Send Slack: uses first active Slack connector for user via executeConnectorAction
