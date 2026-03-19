# Practical Testing Guide: Building & Testing Gruveon

> **Purpose:** Step-by-step guide to test the entire Gruveon platform
> **Audience:** Developers, QA Engineers, Integration Teams

---

## Table of Contents

1. [Quick Start](#1-quick-start)
2. [Testing Matrix](#2-testing-matrix)
3. [End-to-End Test Flows](#3-end-to-end-test-flows)
4. [Agent Development Guide](#4-agent-development-guide)
5. [External System Integration](#5-external-system-integration)
6. [Opportunity Scoring Pipeline](#6-opportunity-scoring-pipeline)
7. [Complete Demo Scenarios](#7-complete-demo-scenarios)

---

## 1. Quick Start

### Start All Services

```bash
# Terminal 1: Database + Redis
docker-compose up -d

# Terminal 2: API Server
cd apps/api
pnpm dev
# → http://localhost:4001

# Terminal 3: AI Service
cd apps/ai-service
uvicorn app.main:app --port 8001 --reload
# → http://localhost:8001

# Terminal 4: Web App
cd apps/web
pnpm dev
# → http://localhost:3001
```

### Verify Health

```bash
# Check all services
curl http://localhost:4001/health
curl http://localhost:8001/health
curl http://localhost:3001

# Expected: All return 200 OK
```

---

## 2. Testing Matrix

### Feature Coverage

| Feature | Unit Test | API Test | E2E Test | Manual Test |
|---------|-----------|----------|----------|-------------|
| Authentication | ✅ | ✅ | ✅ | ✅ |
| Document Indexing | ✅ | ✅ | - | ✅ |
| Vector Search | ✅ | ✅ | - | ✅ |
| Federated Search | ✅ | ✅ | - | ✅ |
| Enterprise Graph | ✅ | ✅ | ✅ | ✅ |
| Go Links | ✅ | ✅ | - | ✅ |
| Workflows | ✅ | ✅ | ✅ | ✅ |
| Code Sandbox | ✅ | ✅ | - | ✅ |
| Activity Tracking | ✅ | ✅ | - | ✅ |
| Cost Tracking | ✅ | ✅ | ✅ | ✅ |
| Chunking | ✅ | ✅ | - | ✅ |
| OCR | ✅ | ✅ | - | ✅ |

### Test Commands

```bash
# Node.js Unit Tests
cd apps/api && pnpm test

# Python Unit Tests
cd apps/ai-service && python -m pytest tests/ -v

# E2E Tests
cd apps/web && pnpm test:e2e

# E2E with UI
cd apps/web && pnpm test:e2e:ui
```

---

## 3. End-to-End Test Flows

### Flow 1: Document Lifecycle

```
Index → Search → View → Track Activity → Personalized Search
```

**Step-by-step:**

```bash
# 1. Create collection
curl -X POST http://localhost:4001/api/v1/orbit/collections \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "name": "company_wiki",
    "description": "Company knowledge base"
  }'

# 2. Index documents
curl -X POST http://localhost:4001/api/v1/orbit/collections/index \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "collection": "company_wiki",
    "text": "Our vacation policy allows 20 days PTO per year. Unused days roll over up to 5 days maximum.",
    "metadata": {
      "title": "Vacation Policy",
      "source": "hr_portal",
      "category": "policies"
    }
  }'

# 3. Search
curl -X POST http://localhost:4001/api/v1/orbit/search \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "collection": "company_wiki",
    "query": "How many vacation days do I get?",
    "limit": 5
  }'

# 4. Track activity (user viewed document)
curl -X POST http://localhost:4001/api/v1/analytics/activity \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "activityType": "view",
    "entityType": "document",
    "entityId": "DOCUMENT_ID_FROM_SEARCH"
  }'

# 5. Search again (should see boost)
# Document viewed recently will rank higher
```

### Flow 2: Workflow Automation

```
Create Workflow → Trigger via Webhook → Execute → Check Results
```

```bash
# 1. Create workflow
curl -X POST http://localhost:4001/api/v1/workflows \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "name": "Lead Notification",
    "description": "Notify sales team of new leads",
    "triggerType": "webhook",
    "isActive": true,
    "nodes": [
      {
        "id": "trigger",
        "type": "trigger",
        "data": { "label": "Webhook Trigger" },
        "position": { "x": 0, "y": 0 }
      },
      {
        "id": "rag",
        "type": "rag_query",
        "data": { 
          "query": "What do we know about company: {{trigger.company}}",
          "collection": "company_research"
        },
        "position": { "x": 200, "y": 0 }
      },
      {
        "id": "code",
        "type": "code",
        "data": {
          "code": "const score = $input.amount > 10000 ? \"hot\" : \"warm\"; return { ...input, leadScore: score };"
        },
        "position": { "x": 400, "y": 0 }
      }
    ],
    "edges": [
      { "source": "trigger", "target": "rag" },
      { "source": "rag", "target": "code" }
    ]
  }'

# Response contains workflow ID
WORKFLOW_ID=<from response>

# 2. Trigger workflow via webhook
curl -X POST http://localhost:4001/api/v1/webhooks/$WORKFLOW_ID \
  -H "Content-Type: application/json" \
  -d '{
    "company": "Acme Corp",
    "lead_name": "John Smith",
    "amount": 50000,
    "source": "web_form"
  }'

# Response contains run ID
RUN_ID=<from response>

# 3. Check execution status
curl http://localhost:4001/api/v1/workflows/runs/$RUN_ID \
  -H "Authorization: Bearer YOUR_TOKEN"

# Expected: status: "completed", with node outputs
```

### Flow 3: Enterprise Graph

```
Add People → Create Relationships → Calculate Boosts → Search with Personalization
```

```bash
# 1. Add people to graph
curl -X POST http://localhost:4001/api/v1/graph/persons \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "email": "alice@company.com",
    "name": "Alice Johnson",
    "slackId": "U123"
  }'

curl -X POST http://localhost:4001/api/v1/graph/persons \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "email": "bob@company.com",
    "name": "Bob Smith",
    "googleId": "google-456"
  }'

# 2. Create relationship
curl -X POST http://localhost:4001/api/v1/graph/relationships \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "fromType": "person",
    "fromId": "ALICE_ID",
    "toType": "person",
    "toId": "BOB_ID",
    "relationshipType": "reports_to"
  }'

# 3. Get graph boosts
curl http://localhost:4001/api/v1/graph/boosts \
  -H "Authorization: Bearer YOUR_TOKEN"

# Expected: Document and topic boosts based on user's position
```

---

## 4. Agent Development Guide

### Agent Types

| Agent Type | Purpose | Tools |
|------------|---------|-------|
| **Research Agent** | Company/topic research | web_search, rag_query, summarize |
| **Sales Agent** | Lead qualification | crm_lookup, scoring, email |
| **Support Agent** | Customer service | kb_search, ticket_ops, escalate |
| **Data Agent** | ETL operations | query, transform, load |

### Creating a Research Agent

```bash
# Create agent
curl -X POST http://localhost:4001/api/v1/agents \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "name": "Company Research Agent",
    "description": "Researches companies for sales team",
    "systemPrompt": "You are a company research assistant. When asked about a company, search for relevant information and provide a comprehensive summary including: company overview, recent news, financial status, key personnel, and potential opportunities.",
    "tools": [
      "vector_search",
      "rag_query",
      "summarize",
      "web_search"
    ],
    "modelConfig": {
      "model": "gpt-4o",
      "temperature": 0.3,
      "maxTokens": 2000
    },
    "guardrails": {
      "blockedTopics": ["competitors_internal_data"],
      "maxIterations": 5,
      "requireApproval": false
    }
  }'

# Execute agent
curl -X POST http://localhost:4001/api/v1/agents/AGENT_ID/execute \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "query": "Research Microsoft Azure and their enterprise offerings"
  }'
```

### Agent with Multiple Tools

```bash
# Lead Qualification Agent
curl -X POST http://localhost:4001/api/v1/agents \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "name": "Lead Qualification Agent",
    "description": "Qualifies leads based on company research",
    "systemPrompt": "You are a lead qualification assistant. For each lead:\n1. Research the company\n2. Check our CRM for past interactions\n3. Score the lead (1-100)\n4. Provide recommended next actions",
    "tools": [
      "vector_search",
      "crm_lookup",
      "calculate_score",
      "generate_actions"
    ],
    "modelConfig": {
      "model": "gpt-4o",
      "temperature": 0.2
    }
  }'
```

---

## 5. External System Integration

### Receiving Data via Webhook

**Setup inbound webhook:**

```bash
# Create webhook endpoint for external system
curl -X POST http://localhost:4001/api/v1/integrations/webhooks \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "name": "HubSpot Lead Webhook",
    "sourceSystem": "hubspot",
    "eventTypes": ["contact.created", "deal.updated"],
    "workflowId": "WORKFLOW_TO_TRIGGER"
  }'

# Returns webhook URL: /api/v1/webhooks/inbound/WEBHOOK_ID
```

**External system sends data:**

```bash
# HubSpot sends contact data
curl -X POST http://localhost:4001/api/v1/webhooks/inbound/WEBHOOK_ID \
  -H "Content-Type: application/json" \
  -H "X-HubSpot-Signature": "signature" \
  -d '{
    "eventType": "contact.created",
    "objectId": "12345",
    "properties": {
      "email": "lead@company.com",
      "firstname": "Jane",
      "lastname": "Doe",
      "company": "Tech Corp",
      "jobtitle": "CTO"
    }
  }'
```

### Pushing Data to Salesforce

```bash
# 1. Configure Salesforce connector
curl -X POST http://localhost:4001/api/v1/connectors \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "type": "salesforce",
    "name": "Production Salesforce",
    "config": {
      "instanceUrl": "https://your-org.salesforce.com",
      "apiVersion": "v59.0"
    }
  }'

# 2. Authenticate (OAuth flow)
# Redirect user to: /api/v1/connectors/CONNECTOR_ID/oauth

# 3. Push data to Salesforce
curl -X POST http://localhost:4001/api/v1/connectors/CONNECTOR_ID/records \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "operation": "upsert",
    "objectType": "Lead",
    "externalIdField": "Email",
    "records": [
      {
        "Email": "lead@company.com",
        "FirstName": "Jane",
        "LastName": "Doe",
        "Company": "Tech Corp",
        "Lead_Score__c": 85,
        "AI_Insights__c": "High-value prospect based on company size and industry match"
      }
    ]
  }'
```

### Workflow: External CRM → Process → Salesforce

```bash
# Complete integration workflow
curl -X POST http://localhost:4001/api/v1/workflows \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "name": "External Lead to Salesforce",
    "triggerType": "webhook",
    "nodes": [
      {
        "id": "trigger",
        "type": "trigger"
      },
      {
        "id": "enrich",
        "type": "rag_query",
        "data": {
          "query": "Company info: {{trigger.company}}",
          "collections": ["company_research", "news"]
        }
      },
      {
        "id": "score",
        "type": "code",
        "data": {
          "code": "const score = calculateLeadScore($input); return { ...$input, score };"
        }
      },
      {
        "id": "salesforce",
        "type": "connector",
        "data": {
          "connectorId": "SF_CONNECTOR_ID",
          "operation": "upsert",
          "objectType": "Lead",
          "mapping": {
            "Email": "{{trigger.email}}",
            "FirstName": "{{trigger.firstName}}",
            "LastName": "{{trigger.lastName}}",
            "Company": "{{trigger.company}}",
            "Lead_Score__c": "{{score.score}}"
          }
        }
      }
    ],
    "edges": [
      { "source": "trigger", "target": "enrich" },
      { "source": "enrich", "target": "score" },
      { "source": "score", "target": "salesforce" }
    ]
  }'
```

---

## 6. Opportunity Scoring Pipeline

### Scoring Rules Definition

```bash
# Create scoring rule set
curl -X POST http://localhost:4001/api/v1/scoring/rules \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "name": "Enterprise Lead Scoring v1",
    "description": "Scores B2B enterprise opportunities",
    "maxScore": 100,
    "rules": [
      {
        "name": "Deal Size",
        "field": "amount",
        "conditions": [
          { "operator": ">=", "value": 100000, "score": 30 },
          { "operator": ">=", "value": 50000, "score": 20 },
          { "operator": ">=", "value": 10000, "score": 10 }
        ]
      },
      {
        "name": "Industry Match",
        "field": "industry",
        "conditions": [
          { "operator": "in", "value": ["Technology", "Finance", "Healthcare"], "score": 20 }
        ]
      },
      {
        "name": "Company Size",
        "field": "employees",
        "conditions": [
          { "operator": ">=", "value": 1000, "score": 15 },
          { "operator": ">=", "value": 100, "score": 10 }
        ]
      },
      {
        "name": "Engagement",
        "field": "engagement_score",
        "conditions": [
          { "operator": ">=", "value": 80, "score": 20 },
          { "operator": ">=", "value": 50, "score": 10 }
        ]
      },
      {
        "name": "Stage Progress",
        "field": "stage",
        "conditions": [
          { "operator": "=", "value": "Negotiation", "score": 15 },
          { "operator": "=", "value": "Proposal", "score": 10 }
        ]
      }
    ]
  }'
```

### Score an Opportunity

```bash
# Evaluate opportunity
curl -X POST http://localhost:4001/api/v1/scoring/evaluate \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "rulesId": "RULES_ID",
    "data": {
      "amount": 75000,
      "industry": "Technology",
      "employees": 500,
      "engagement_score": 65,
      "stage": "Proposal"
    }
  }'

# Response:
{
  "score": 70,
  "maxScore": 100,
  "grade": "B",
  "breakdown": {
    "Deal Size": 20,
    "Industry Match": 20,
    "Company Size": 10,
    "Engagement": 10,
    "Stage Progress": 10
  },
  "missingPoints": [
    { "rule": "Deal Size", "reason": "Amount below $100k", "potentialPoints": 10 },
    { "rule": "Company Size", "reason": "Employees below 1000", "potentialPoints": 5 }
  ],
  "recommendations": [
    "High-value deal in target industry",
    "Consider executive engagement to increase engagement score",
    "Push for larger deal size if possible"
  ]
}
```

### Complete Scoring Pipeline

```bash
# Workflow: Receive → Score → Enrich → Push to SF

# 1. External system sends opportunity
curl -X POST http://localhost:4001/api/v1/webhooks/WEBHOOK_ID \
  -H "Content-Type: application/json" \
  -d '{
    "opportunity_id": "opp-12345",
    "name": "Enterprise Software Deal",
    "amount": 75000,
    "company": "Tech Innovators Inc",
    "industry": "Technology",
    "employees": 500,
    "stage": "Proposal",
    "engagement_score": 65
  }'

# 2. Workflow executes:
#    a. Receives data
#    b. Scores using rules
#    c. Searches for company info in vector DB
#    d. Generates AI insights
#    e. Pushes to Salesforce

# 3. Response to external system:
{
  "opportunity_id": "opp-12345",
  "score": 70,
  "grade": "B",
  "ai_insights": "Tech Innovators Inc is a growing technology company with strong fundamentals. Their recent product launch indicates expansion plans. Recommended approach: Executive-level engagement with focus on scalability benefits.",
  "recommended_actions": [
    "Schedule executive demo",
    "Send case study: Similar company in technology sector",
    "Prepare ROI analysis"
  ],
  "salesforce_status": "updated",
  "salesforce_id": "006xxxx..."
}
```

---

## 7. Complete Demo Scenarios

### Demo 1: Full Sales Intelligence Pipeline

**Scenario:** External CRM sends lead, Gruveon processes, scores, enriches, and updates Salesforce.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                        DEMO 1: SALES INTELLIGENCE                            │
└──────────────────────────────────────────────────────────────────────────────┘

Step 1: External CRM (HubSpot) sends new deal
────────────────────────────────────────────
POST /api/v1/webhooks/hubspot-deals
{
  "deal_id": "deal-789",
  "company": "GlobalTech Solutions",
  "contact": "Sarah Chen",
  "email": "sarah@globaltech.com",
  "amount": 125000,
  "stage": "Qualification"
}

Step 2: Gruveon Workflow Executes
────────────────────────────────────────────
1. Receive webhook data
2. Search company in Enterprise Graph → Find existing relationships
3. Query vector DB for company research → 5 relevant documents found
4. Calculate lead score → 82/100 (Grade A)
5. Generate AI insights using RAG

Step 3: AI Insights Generated
────────────────────────────────────────────
"GlobalTech Solutions is a 5-year-old technology company with 350 employees.
They recently raised Series B funding ($20M). Our records show 3 previous
interactions with their team. Sarah Chen is the VP of Operations.
Recommendation: This is a strong fit for our enterprise tier based on
company size and growth trajectory. Consider offering a pilot program."

Step 4: Update Salesforce
────────────────────────────────────────────
- Create/Update Lead record
- Set Lead_Score__c = 82
- Set AI_Insights__c = <generated insights>
- Set Next_Best_Action__c = "Schedule discovery call"

Step 5: Return Response to HubSpot
────────────────────────────────────────────
{
  "status": "processed",
  "score": 82,
  "grade": "A",
  "salesforce_id": "00Qxxxx...",
  "next_action": "Schedule discovery call"
}
```

### Demo 2: Support Ticket Intelligence

**Scenario:** Support system sends ticket, Gruveon finds solutions, generates response.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                        DEMO 2: SUPPORT INTELLIGENCE                          │
└──────────────────────────────────────────────────────────────────────────────┘

Step 1: Support System Sends Ticket
────────────────────────────────────────────
POST /api/v1/webhooks/support-tickets
{
  "ticket_id": "TICK-4567",
  "customer": "Acme Corp",
  "subject": "SSO not working after update",
  "description": "After the latest update, our users cannot log in using SAML SSO...",
  "priority": "high"
}

Step 2: Gruveon Agent Processes
────────────────────────────────────────────
1. Search knowledge base for "SSO SAML login issues"
2. Find 3 relevant articles with >0.8 similarity
3. Search past tickets for similar issues → 5 resolved tickets found
4. Identify common solution pattern

Step 3: Generate Response
────────────────────────────────────────────
{
  "ticket_id": "TICK-4567",
  "confidence": 0.89,
  "suggested_response": "Hi,\n\nThank you for reaching out. This issue is related to a certificate expiration that occurred with our latest update.\n\n**Solution:**\n1. Navigate to Settings > Security > SAML\n2. Click 'Regenerate Certificate'\n3. Download the new certificate\n4. Upload to your IdP (Okta/Azure AD)\n\nThis should resolve the login issues immediately.\n\nBest regards,\nSupport Team",
  "knowledge_sources": [
    { "title": "SAML Certificate Renewal Guide", "confidence": 0.92 },
    { "title": "Post-Update SSO Troubleshooting", "confidence": 0.87 }
  ],
  "similar_tickets": ["TICK-3890", "TICK-4012", "TICK-4234"],
  "requires_escalation": false
}
```

### Demo 3: Multi-Source Document Analysis

**Scenario:** Analyst asks complex question spanning multiple data sources.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                       DEMO 3: MULTI-SOURCE ANALYSIS                          │
└──────────────────────────────────────────────────────────────────────────────┘

Step 1: Analyst Query
────────────────────────────────────────────
POST /api/v1/chat
{
  "query": "What are our Q4 sales targets and how are we tracking against competitors?",
  "collections": ["sales_docs", "competitor_intel", "internal_reports"],
  "include_citations": true
}

Step 2: Federated Search
────────────────────────────────────────────
Search across 3 collections:
- sales_docs: 4 relevant documents (Q4 planning docs)
- competitor_intel: 6 relevant documents (competitor analysis)
- internal_reports: 3 relevant documents (pipeline reports)

RRF Fusion merges results, ranks by combined relevance

Step 3: RAG Response
────────────────────────────────────────────
{
  "answer": "**Q4 Sales Targets:**\nOur Q4 targets are $12.5M in new ARR [1], with a focus on enterprise accounts ($100k+ deals) [2].\n\n**Current Progress:**\nAs of this week, we've closed $8.2M (66% of target) with $6.1M in qualified pipeline [3].\n\n**Competitive Landscape:**\nCompetitor A has announced a similar product launch in Q4, pricing 15% below our entry tier [4]. However, our enterprise features (SSO, advanced analytics) remain differentiators [5].\n\n**Recommendation:**\nFocus remaining quarter on enterprise deals where we have competitive advantage.",
  
  "citations": [
    { "id": 1, "source": "Q4 Sales Plan.docx", "page": 3 },
    { "id": 2, "source": "Q4 Sales Plan.docx", "page": 5 },
    { "id": 3, "source": "Weekly Pipeline Report", "date": "2024-10-15" },
    { "id": 4, "source": "Competitor A Analysis", "section": "Pricing" },
    { "id": 5, "source": "Competitive Positioning Guide", "page": 12 }
  ],
  
  "follow_up_questions": [
    "What deals are at risk in the current pipeline?",
    "Which enterprise accounts should we prioritize?",
    "What's our win rate against Competitor A this quarter?"
  ]
}
```

### Demo 4: Automated Data Pipeline

**Scenario:** Scheduled workflow syncs data between systems nightly.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                        DEMO 4: AUTOMATED SYNC                                │
└──────────────────────────────────────────────────────────────────────────────┘

Workflow: Nightly Salesforce → Analysis → Report

Trigger: Cron "0 2 * * *" (2 AM daily)

Step 1: Pull Salesforce Data
────────────────────────────────────────────
- Query: All opportunities updated in last 24 hours
- Result: 47 opportunities retrieved

Step 2: Analyze Each Opportunity
────────────────────────────────────────────
For each opportunity:
  - Calculate/update lead score
  - Enrich with company research
  - Detect sentiment from recent activities
  - Identify risks (stalled deals, competitor mentions)

Step 3: Generate Daily Report
────────────────────────────────────────────
{
  "report_date": "2024-10-16",
  "summary": {
    "opportunities_analyzed": 47,
    "score_changes": 12,
    "at_risk_deals": 3,
    "recommended_actions": 8
  },
  "highlights": [
    "Deal 'Enterprise Agreement - TechCorp' moved to Negotiation",
    "3 deals have stalled >14 days (review needed)",
    "Competitor mentioned in 2 deal activities"
  ],
  "at_risk": [
    { "name": "Deal ABC", "reason": "No activity 21 days", "amount": 85000 },
    { "name": "Deal XYZ", "reason": "Competitor mentioned", "amount": 120000 }
  ]
}

Step 4: Distribute Report
────────────────────────────────────────────
- Email to sales leadership
- Post summary to #sales-daily Slack channel
- Update Salesforce dashboard
```

---

## Summary

This guide provides:

1. **Quick Start** - Get all services running locally
2. **Testing Matrix** - What to test and how
3. **End-to-End Flows** - Complete data journeys
4. **Agent Development** - Creating different agent types
5. **External Integration** - Connecting external systems
6. **Opportunity Scoring** - Rule-based scoring pipeline
7. **Demo Scenarios** - Real-world use cases

Use these scenarios to:
- Verify all components work together
- Demonstrate platform capabilities to stakeholders
- Identify edge cases and gaps
- Train new team members on the system
