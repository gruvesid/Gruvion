# Phase 3: Data & Logic Tools

> n8n/Workato-style data transformation and logic nodes.

## Scope (Prioritized)

| Node | Description | Complexity |
|------|-------------|------------|
| Edit Fields | Rename/remove/set fields (UI-driven) | Medium |
| Rename Keys | Map object keys | Low |
| Remove Duplicates | Dedupe by key | Low |
| Function / Function Item | Expression per item | Medium |
| Aggregate | Group by, sum, count | Medium |
| Sort | Sort array by field | Low |
| Date & Time | Parse, format, add duration | Low |
| Split In Batches | Process items in batches | Medium |

## Implementation Notes

- **Edit Fields:** Form builder for add/rename/remove operations.
- **Rename Keys:** Key-value map (old_key → new_key).
- **Aggregate:** Group by field, aggregations (sum, count, avg).
- **Sort:** Field + direction (asc/desc).
- **Date & Time:** Use `date-fns` or similar; expression for input date.

## Backend

- All logic nodes: expression engine + in-memory transforms.
- No new external services; extend `workflow-expressions` and node handlers.

## Estimate

**6–8 hours** (cumulative for all nodes)
