# Glean – Future Enhancements

## 1. Workflow Canvas (n8n-style) — ✅ In progress
- **Status:** Basic canvas added at `/glean/canvas`
- **Current:** Horizontal node flow, palette, config panel, save/run
- **Next:**
  - Drag-and-drop to reorder nodes
  - Visual connection lines (SVG) between nodes
  - Zoom/pan for large workflows
  - Conditional branches (if/else)
  - Loops (for each item)

## 2. Agent Tools (function calling)
- **Goal:** Allow agents to call tools (search, HTTP, Salesforce)
- **Implementation:**
  - Add `tools` config to agents: `["search", "http"]`
  - Use LLM function/tool-calling API (OpenAI tools, etc.)
  - Execute tool calls, pass results back to LLM
- **Dependencies:** LLM provider must support tool calling

## 3. Multi-agent flows
- **Goal:** Agents that can invoke other agents
- **Implementation:**
  - Add `agent_id` to workflow agent step (optional)
  - When set, use that agent's instructions and context
  - Chain: Agent A → Agent B → final answer

## 4. Fine-tuning export
- **Status:** Already available via `POST /api/glean/export-dataset`
- **Enhancement:** UI for export with source filter, format options (JSONL, CSV)

## 5. Advanced canvas (React Flow)
- **Goal:** Full n8n-style canvas with:
  - Free-form node placement
  - Drag from palette onto canvas
  - Connection handles (input/output)
  - Subflows / nested workflows
- **Dependency:** Install `@xyflow/react` (may require fixing pnpm link on Windows)
