# Orbit Variable UX Plan — Salesforce Flow–Style Clarity

## Goal
Make the node properties panel easier to understand: what goes in, what comes out, and how to use one node's output as another's input.

## Phases

### Phase A — Quick wins ✓
1. **VarPicker enhancement**
   - Show friendly labels: "Input" (workflow start), "Step 0: Has input?" (step label + index)
   - Tooltip shows exact expression inserted: `{{input}}` or `{{steps.N.output}}`
   - Optional: insert label-based refs `{{steps.LabelSlug.output}}` (backend supports both)
2. **Node Inputs/Outputs summary**
   - Compact "Data flow" box at top of properties panel
   - "Can use: Input, Step 0 (Has input?), …"
   - "Produces: Step N output (use {{steps.N.output}} in later steps)"

### Phase B — Datapill picker ✓
- Dropdown "Insert variable" button that lists all available variables grouped by:
  - Workflow → Input
  - Previous steps → Step 0: Has input?, Step 1: When true, …
- Click inserts the correct `{{steps.N.output}}` or `{{input}}`

### Phase C — Workflow variables panel ✓
- Collapsible "Available variables" section listing all vars and where used.

## Compatibility
- **Backend** supports `{{input}}`, `{{steps.N.output}}` (index-based), and `{{steps.LabelSlug.output}}` (label-based).
- **Existing workflows** continue to work — no schema change.
- **Execution** unchanged — same interpolation logic.

---

## How It Works

### 1. Data Flow Summary (Node Inputs/Outputs)
When you select a node, a **"Data flow"** box appears at the top of the properties panel. It shows:
- **This node can use** — The workflow trigger input and all previous steps (by index and label).
- **This node produces** — The expression to reference this node's output in later steps, e.g. `{{steps.2.output}}`.

### 2. Insert Variable Picker
Under each field that accepts template expressions (Expression, Run if, Prompt, Body, etc.), there is an **"Insert variable"** section with clickable chips:
- **Input** (green) — Inserts `{{input}}` (workflow trigger input).
- **Step labels** (purple) — Each upstream step shown by its label (e.g. "Has input?", "When true"). Clicking inserts `{{steps.N.output}}`.

Hover over a chip to see the exact expression that will be inserted.

### 3. Variable Syntax
| Syntax | Meaning |
|--------|---------|
| `{{input}}` | Workflow trigger input |
| `{{steps.0.output}}` | Output from step at index 0 |
| `{{steps.N.output}}` | Output from step at index N |
| `{{steps.LabelSlug.output}}` | Output from step with matching label (e.g. `Has_input` for "Has input?") |
| `{{item}}` | Current item in a loop |

### 4. Backend Resolution
The AI service resolves variables in this order:
1. `{{input}}` → trigger input
2. `{{steps.N.output}}` → output from step N (index-based)
3. `{{steps.LabelSlug.output}}` → output from step whose label slug matches (spaces→underscores, alphanumeric only)

### 5. Merge Node Fix
The Merge node now has a VarPicker under both **Input A** and **Input B**, so you can insert variables into each field independently.
