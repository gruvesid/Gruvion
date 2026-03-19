# Orbit Workflow Implementation Plan

> Phased plan to bring Orbit workflow node parity with Build (outer workflow), and extend with essential n8n/Workato-style nodes for a competitive low-code automation platform.

## Overview

This plan addresses:
1. **Gap closure** — Add nodes that exist in Workflows (Build) but are missing in Orbit
2. **n8n/Workato alignment** — Research-based prioritization of high-impact nodes
3. **Platform completeness** — Phased roadmap for Core, Data, HTTP, Database, AI, and SaaS integrations

## Document Index

| File | Purpose |
|------|---------|
| [00-CURRENT-STATE-AND-GAPS.md](./00-CURRENT-STATE-AND-GAPS.md) | Current node inventory, Workflow vs Orbit gap analysis |
| [01-PHASE-1-CORE-NODES-PARITY.md](./01-PHASE-1-CORE-NODES-PARITY.md) | Code, Set, Wait, Switch, Merge, Email, Slack |
| [02-PHASE-2-TRIGGERS-SCHEDULE.md](./02-PHASE-2-TRIGGERS-SCHEDULE.md) | Schedule trigger, Webhook trigger variants |
| [03-PHASE-3-DATA-LOGIC.md](./03-PHASE-3-DATA-LOGIC.md) | Edit Fields, Function, Sort, Aggregate, Date & Time |
| [04-PHASE-4-HTTP-API-TOOLS.md](./04-PHASE-4-HTTP-API-TOOLS.md) | GraphQL, OpenAPI, OAuth2 API, Respond to Webhook |
| [05-PHASE-5-DATABASE-CONNECTORS.md](./05-PHASE-5-DATABASE-CONNECTORS.md) | PostgreSQL, MongoDB, Redis, Supabase |
| [06-PHASE-6-AI-ENHANCEMENTS.md](./06-PHASE-6-AI-ENHANCEMENTS.md) | Embeddings, Text Moderation, Model routing |
| [07-TECHNICAL-ARCHITECTURE.md](./07-TECHNICAL-ARCHITECTURE.md) | Node SDK, execution model, plugin system |
| [08-IMPLEMENTATION-ROADMAP.md](./08-IMPLEMENTATION-ROADMAP.md) | Master roadmap with phases and estimates |

## Quick Reference

**Current Orbit nodes:** 9 (http, webhook, search, transform, agent, condition, loop, workflow, salesforce)  
**Current Workflow nodes:** 19 (incl. triggers, Code, Set, Wait, Switch, Merge, Email, Slack)  
**Primary gap:** Code, Set, Wait, Switch, Merge, Send Email, Send Slack — **Phase 1** targets these.

## TL;DR Priority (n8n/Workato-style)

For agentic workflows, ETL, and AI pipelines, the most-used stack is:

> **Webhook + HTTP Request + Code + IF + Merge + OpenAI + Vector DB + Schedule Trigger**

Phase 1 delivers parity with Build and adds the missing logic/data nodes. Phases 2–6 extend platform capability toward n8n/Workato-level coverage.
