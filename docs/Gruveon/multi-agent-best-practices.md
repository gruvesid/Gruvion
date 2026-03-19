# Multi-Agent Best Practices
## Running Two or More AI Agents (e.g. Claude Code + Cursor) on the Same Codebase

---

## Recommended Agent Split

| Agent | Responsibility |
|---|---|
| **Claude Code** | Backend — API routes, database schema, services, Python AI service |
| **Cursor** | Frontend — UI components, Next.js pages, Tailwind styling |

You can also split by feature rather than layer:
- Agent A owns Feature X end-to-end (backend + frontend)
- Agent B owns Feature Y end-to-end
As long as they never touch the same files at the same time.

---

## Core Rules

### 1. Always Use Git Branches
- Each agent works on its own branch
- Never both work on `main` directly
- Merge via PR after review
- Example: `feat/connectors-backend` (Claude Code), `feat/connectors-ui` (Cursor)

### 2. Commit Before Handing Off
- When switching tasks between agents, always commit current work first
- Prevents the second agent from seeing unstaged changes and duplicating or overwriting them

### 3. Define Clear File Ownership
- Agree upfront which agent owns which files/directories
- No two agents should edit the same file simultaneously
- If both need to change a shared file, one goes first and commits, then the other rebases

### 4. High-Risk Shared Files — Extra Caution
These files are touched by both frontend and backend work — coordinate carefully:

| File | Risk | Rule |
|---|---|---|
| `apps/api/src/services/database.ts` | Schema changes affect everything | Only one agent edits at a time. Always commit immediately after schema changes. |
| `apps/api/src/index.ts` | Route registration | Append-only. Each agent adds its own routes, never removes others. |
| `apps/api/src/middleware/auth.ts` | Auth affects all routes | Never modify unless explicitly planned. Extend, don't change. |
| `.env` / `.env.local` | Environment config | Never edited by agents — only the developer changes these manually |

### 5. Never Force Push or Reset Hard
- Agents must never run `git push --force`, `git reset --hard`, or `git clean -f`
- These can destroy the other agent's uncommitted work

### 6. Pull Before Starting
- Always `git pull` (or rebase from main) before starting a new task
- Prevents working on stale code and avoids surprise merge conflicts

---

## Conflict Resolution Order

If two agents produce conflicting changes:
1. Identify which change is more recent / more correct
2. Keep both changes if they're in different parts of the file
3. If truly conflicting logic — **developer decides**, not the agents
4. After resolution, run the app and verify nothing is broken before continuing

---

## Communication Pattern Between Agents

Since agents don't talk to each other directly, use these coordination methods:

- **Git commit messages** — descriptive commits act as signals ("Added connectors table to database.ts — backend ready for UI integration")
- **TODO comments** — leave a comment like `// TODO(cursor): wire this endpoint to the UI` when backend is ready
- **Docs/task lists** — use a shared task doc or GitHub issues to track what each agent is doing
- **PR descriptions** — always describe what the PR adds so the other agent can see what's merged

---

## Gruveon-Specific File Assignments

| File/Directory | Assigned To |
|---|---|
| `apps/api/src/services/database.ts` | Claude Code (backend) |
| `apps/api/src/routes/*.ts` | Claude Code (backend) |
| `apps/api/src/services/*.ts` | Claude Code (backend) |
| `apps/ai-service/app/**/*.py` | Claude Code (backend) |
| `apps/web/src/app/**/*.tsx` | Cursor (frontend) |
| `apps/web/src/components/**/*.tsx` | Cursor (frontend) |
| `apps/api/src/index.ts` | **Shared — coordinate before editing** |
| `apps/api/src/middleware/auth.ts` | **Shared — coordinate before editing** |
