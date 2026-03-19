/**
 * Phase 5.5 — GruveonClient. Unified SDK for external API (API key auth).
 * Use from any Node.js / TypeScript project to invoke agents and trigger workflows.
 */
import { ExternalAgentClient } from './external-agents';
import { WorkflowClient } from './workflows';

export interface GruveonClientOptions {
  apiKey: string;
  baseUrl?: string;
}

/**
 * Main SDK entry point for external API (API key auth).
 * Call agents, trigger workflows.
 */
export class GruveonClient {
  public readonly agents: ExternalAgentClient;
  public readonly workflows: WorkflowClient;

  private readonly apiUrl: string;
  private readonly apiKey: string;

  constructor(options: GruveonClientOptions) {
    this.apiKey = options.apiKey;
    this.apiUrl = (options.baseUrl || 'https://app.gruveon.com').replace(/\/$/, '');

    this.agents = new ExternalAgentClient(this.apiUrl, this.apiKey);
    this.workflows = new WorkflowClient(this.apiUrl, this.apiKey);
  }
}
