# Pending Features Implementation Plan

> Phased implementation of remaining architecture features (excluding MCP Server).

**STATUS: ✅ ALL PHASES COMPLETE**

**📚 API Documentation:** See [docs/api/README.md](../api/README.md) for complete API reference.

---

## Time Estimate Summary

| Phase | Features | Estimated Time | Status |
|-------|----------|----------------|--------|
| **A: Quick Wins** | Go Links, Scroll API, Slack Connector | ~2-3 hours | ✅ Complete |
| **B: Search Enhancement** | Federated Search, Personalization Signals | ~3-4 hours | ✅ Complete |
| **C: Advanced Chunking** | Semantic/Code-aware/Hierarchical, OCR | ~4-5 hours | ✅ Complete |
| **D: Enterprise Graph** | People Graph, Activity Tracking, Analytics | ~5-6 hours | ✅ Complete |
| **E: Workflow Enhancements** | Sandboxed Code Execution, Error Workflows | ~3-4 hours | ✅ Complete |
| **Total** | | **~17-22 hours** | **Done** |

---

## Phase A: Quick Wins (High Value, Low Effort)

### A.1 Go Links
Short URLs for knowledge articles: `go/benefits`, `go/oncall`

**Files to modify/create:**
- `apps/api/src/services/knowledge.ts` - Add go_links table operations
- `apps/api/src/routes/knowledge.ts` - Add go-links CRUD + redirect
- `apps/api/src/services/database.ts` - Add knowledge_go_links table

**API Endpoints:**
```
POST   /api/v1/knowledge/go-links     # Create go link
GET    /api/v1/knowledge/go-links     # List go links
DELETE /api/v1/knowledge/go-links/:id # Delete go link
GET    /go/:slug                      # Redirect to article
```

### A.2 Scroll API Endpoint
Expose paginated browse of vector collections.

**Files to modify:**
- `apps/ai-service/app/api/orbit_routes.py` - Add scroll endpoint

**API Endpoint:**
```
POST /orbit/collections/:name/scroll
```

### A.3 Slack Connector
Integration for workflow automation.

**Files to create:**
- `apps/api/src/services/connectors/slack.ts` - Slack Web API connector

**Capabilities:**
- Send message to channel
- Send DM to user
- Upload file
- React to message

---

## Phase B: Search Enhancement

### B.1 Federated Search
Multi-collection parallel search with RRF merge.

**Files to modify:**
- `apps/ai-service/app/services/vectorstore.py` - Add federated_search function
- `apps/ai-service/app/api/orbit_routes.py` - Add federated search endpoint

**API Endpoint:**
```
POST /orbit/search/federated
{
  "query": "...",
  "collections": ["col1", "col2"],
  "limit": 10
}
```

### B.2 Personalization Signals
User activity-based ranking boosts.

**Files to modify/create:**
- `apps/api/src/services/database.ts` - Add user_activity table
- `apps/api/src/services/activity.ts` (NEW) - Activity tracking service
- `apps/ai-service/app/services/vectorstore.py` - Add personalization boosting

**Signals:**
- Recently viewed document: +0.3
- Team-authored document: +0.2
- Frequent source: +0.15
- Click-through: +0.15

---

## Phase C: Advanced Chunking

### C.1 Advanced Chunking Strategies
**Files to modify:**
- `apps/ai-service/app/services/chunking.py` - Add new strategies

**New Strategies:**
1. **Semantic Chunking** - Split at similarity drops
2. **Code-Aware Chunking** - Split by function/class
3. **Hierarchical Chunking** - Parent (2000 chars) + child (500 chars)

### C.2 OCR for Images
**Files to create:**
- `apps/ai-service/app/services/ocr.py` - Tesseract integration

**Dependencies:**
```bash
pip install pytesseract pillow
# System: apt install tesseract-ocr (Linux) or brew install tesseract (Mac)
```

---

## Phase D: Enterprise Graph & Analytics

### D.1 Enterprise Graph
Person/document relationships for intelligent search.

**Files to create:**
- `apps/api/src/services/enterprise-graph.ts` - Graph service
- DB tables: `graph_persons`, `graph_relationships`, `graph_activities`

**Relationship Types:**
- authored, edited, viewed, mentioned_in
- member_of, reports_to
- relates_to, tagged_with

### D.2 Cost Tracking & Analytics
**Files to modify:**
- `apps/api/src/services/database.ts` - Add cost_tracking table
- `apps/api/src/routes/analytics.ts` (NEW) - Analytics endpoints

---

## Phase E: Workflow Enhancements

### E.1 Sandboxed Code Execution
Safe JavaScript execution in workflows.

**Files to create:**
- `apps/api/src/services/workflow-nodes/code-sandbox.ts` - VM2/isolated-vm sandbox

**Safety:**
- Timeout limits (30s default)
- Memory limits
- No file/network access by default

### E.2 Error Workflow Handler
Run alternate workflow on failure.

**Files to modify:**
- `apps/api/src/services/workflow-executor.ts` - Add error handler support
- DB: Add `error_workflow_id` column to workflows

---

## Implementation Order

1. **Phase A** - Start here (quick wins, immediate value)
2. **Phase B** - Build on A for better search
3. **Phase C** - Enhance indexing quality
4. **Phase D** - Enterprise-grade features
5. **Phase E** - Advanced workflow capabilities

Each phase is independently deployable.
