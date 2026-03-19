/**
 * @gruveon/sdk — Platform SDK for Gruveon.
 * Use in Orbit, Shift, Sense, or any app that calls the platform API.
 *
 * @example External API (API key)
 * import { GruveonClient } from '@gruveon/sdk';
 * const gruveon = new GruveonClient({ apiKey: 'gvn_live_xxx', baseUrl: 'https://app.gruveon.com' });
 * const result = await gruveon.agents.run('agent_id', 'What is the refund policy?');
 *
 * @example Internal platform (JWT)
 * import { AgentClient, KnowledgeClient } from '@gruveon/sdk';
 * const agents = new AgentClient(API_URL, token, 'shift');
 * const summary = await agents.run('agent_id', input);
 */

export { GruveonClient } from './client';
export type { GruveonClientOptions } from './client';

export { AgentClient } from './agents';
export type { AgentSummary, AgentRunResult, AgentRunOptions } from './agents';

export { ExternalAgentClient } from './external-agents';
export type { ExternalAgentSummary, ExternalAgentRunResult, ExternalAgentRunOptions } from './external-agents';

export { WorkflowClient } from './workflows';
export type { WorkflowSummary, WorkflowTriggerResult, WorkflowRunResult } from './workflows';

export { KnowledgeClient } from './knowledge';
export type { KnowledgeSearchResult, KnowledgeSearchOptions } from './knowledge';

export { ConnectorClient } from './connectors';
export type { ConnectorSummary } from './connectors';

export { AuditClient } from './audit';
export type { AuditEntry, ListAuditOptions } from './audit';

export { EventClient, EventTypes } from './events';
export type { PlatformEvent } from './events';

export {
  GruveonError,
  RateLimitError,
  ScopeError,
  InvalidApiKeyError,
} from './errors';
