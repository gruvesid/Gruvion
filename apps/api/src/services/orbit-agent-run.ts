/**
 * Shared Orbit agent run logic — used by /api/orbit/agents/:id/run and /v1/agents/:id/run (platform).
 */
import { randomUUID } from 'crypto';
import { query } from './database';
import { AI_SERVICE_URL } from './ai';
import { getDefaultLLMConfig } from './llm';
import { logLLMUsage } from './llm-usage';
import { emit, EventTypes } from './events';
import { loadRunContext, memoryContextToSystemPrompt, writeRunSummary } from './memory';

function orbitCollectionNameForOrg(orgId: string): string {
  const safe = (orgId || '').replace(/-/g, '_').replace(/\s/g, '_').slice(0, 128);
  return safe ? `org_${safe}_orbit` : `orbit_${orgId}`;
}

export interface RunOrbitAgentOptions {
  message: string;
  history?: unknown[];
  org_id?: string | null;
}

export interface RunOrbitAgentResult {
  run_id: string;
  answer: string;
  steps: unknown[];
  sources: string[];
}

export interface RunOrbitAgentError {
  error: string;
  status: number;
}

/**
 * Run an Orbit agent (same logic as orbit route). Agent must be a full row from orbit_agents.
 */
export async function runOrbitAgent(
  agent: Record<string, unknown>,
  userId: string,
  options: RunOrbitAgentOptions
): Promise<RunOrbitAgentResult | RunOrbitAgentError> {
  const { message, history = [], org_id: reqOrgId } = options;
  const agentId = agent.id as string;

  const llmConfig = await getDefaultLLMConfig(userId);
  if (!llmConfig) {
    return { error: 'No LLM configured. Please add an LLM provider in Settings.', status: 400 };
  }

  const runId = randomUUID();
  let collectionName: string;
  let filterPayload: { source_ids: string[] } | undefined;
  try {
    const agentSourceIdsRaw = agent.source_ids;
    const agentSourceIds = Array.isArray(agentSourceIdsRaw)
      ? agentSourceIdsRaw
      : typeof agentSourceIdsRaw === 'string'
        ? (() => {
            try {
              return JSON.parse(agentSourceIdsRaw as string) as string[];
            } catch {
              return [];
            }
          })()
        : [];
    if (agentSourceIds.length > 0) {
      const firstId = agentSourceIds[0];
      const srcRow = await query(
        'SELECT id, collection_name, org_id FROM orbit_data_sources WHERE id = ? AND user_id = ?',
        [firstId, userId]
      );
      if (srcRow.rows.length) {
        const row = srcRow.rows[0] as { collection_name: string; org_id?: string | null };
        collectionName =
          row.collection_name ||
          (row.org_id ? orbitCollectionNameForOrg(row.org_id) : null) ||
          (reqOrgId && String(reqOrgId).trim() ? orbitCollectionNameForOrg(String(reqOrgId).trim()) : null) ||
          `orbit_${userId.replace(/-/g, '')}`;
        filterPayload = { source_ids: agentSourceIds };
      } else {
        collectionName =
          (reqOrgId && String(reqOrgId).trim() ? orbitCollectionNameForOrg(String(reqOrgId).trim()) : null) ||
          `orbit_${userId.replace(/-/g, '')}`;
      }
    } else {
      collectionName =
        (reqOrgId && String(reqOrgId).trim() ? orbitCollectionNameForOrg(String(reqOrgId).trim()) : null) ||
        `orbit_${userId.replace(/-/g, '')}`;
    }
  } catch {
    collectionName =
      (reqOrgId && String(reqOrgId).trim() ? orbitCollectionNameForOrg(String(reqOrgId).trim()) : null) ||
      `orbit_${userId.replace(/-/g, '')}`;
  }

  await query(
    `INSERT INTO orbit_agent_runs (id, user_id, agent_id, input, status, started_at)
     VALUES (?, ?, ?, ?, 'running', datetime('now'))`,
    [runId, userId, agentId, message]
  );

  let tools: string[] = [];
  try {
    const toolsRaw = agent.tools;
    if (toolsRaw && typeof toolsRaw === 'string') {
      const parsed = JSON.parse(toolsRaw) as unknown;
      tools = Array.isArray(parsed) ? (parsed as string[]).filter((t: unknown) => typeof t === 'string') : [];
    }
  } catch {
    /* ignore */
  }

  const hasSalesforce = tools.includes('salesforce');
  const hasJira = tools.includes('jira');
  const hasGitHub = tools.includes('github');
  let connectorInstances: { jira?: string; github?: string } = {};
  try {
    const raw = agent.connector_instance_ids;
    if (raw && typeof raw === 'string') {
      const parsed = JSON.parse(raw) as Record<string, string>;
      if (parsed.jira && hasJira) connectorInstances.jira = parsed.jira;
      if (parsed.github && hasGitHub) connectorInstances.github = parsed.github;
    }
  } catch {
    /* ignore */
  }
  if (hasJira && !connectorInstances.jira) {
    return { error: 'Jira tool requires a connector instance. Add a Jira connection in Connectors and select it for this agent.', status: 400 };
  }
  if (hasGitHub && !connectorInstances.github) {
    return { error: 'GitHub tool requires a connector instance. Add a GitHub connection in Connectors and select it for this agent.', status: 400 };
  }

  let salesforceOrgs: { id: string; org_name: string }[] = [];
  if (hasSalesforce) {
    const agentOrgId = agent.salesforce_org_id;
    try {
      if (agentOrgId && typeof agentOrgId === 'string') {
        const one = await query(
          'SELECT id, org_id, org_name FROM salesforce_orgs WHERE id = ? AND user_id = ?',
          [agentOrgId.trim(), userId]
        );
        if (one.rows.length) {
          const r = one.rows[0] as { id: string; org_id?: string; org_name?: string };
          salesforceOrgs = [{ id: r.id, org_name: r.org_name || r.org_id || 'Org' }];
        }
      }
      if (salesforceOrgs.length === 0) {
        const orgsRes = await query(
          'SELECT id, org_id, org_name FROM salesforce_orgs WHERE user_id = ?',
          [userId]
        );
        salesforceOrgs = (orgsRes.rows as { id: string; org_id?: string; org_name?: string }[]).map((r) => ({
          id: r.id,
          org_name: r.org_name || r.org_id || 'Org',
        }));
      }
    } catch {
      /* ignore */
    }
    if (salesforceOrgs.length === 0) {
      return {
        error:
          'No Salesforce org connected for your account. Connect an org in Connect Org and select it for this agent, then try again.',
        status: 400,
      };
    }
  }

  const nodeApiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(
    /\/$/,
    ''
  );
  const internalSecret = process.env.ORBIT_INTERNAL_SECRET?.trim() || '';
  const agentRunTimeoutMs = Number(process.env.ORBIT_AGENT_RUN_TIMEOUT_MS) || 120_000;
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | null = setTimeout(() => controller.abort(), agentRunTimeoutMs);

  let agentInstructions = (agent.instructions as string) ?? '';
  const orgIdStr = reqOrgId && String(reqOrgId).trim() ? String(reqOrgId).trim() : null;
  if (orgIdStr) {
    try {
      const memCtx = await loadRunContext(agentId, orgIdStr, userId);
      const memBlock = memoryContextToSystemPrompt(memCtx);
      if (memBlock) agentInstructions = `${agentInstructions}\n\n${memBlock}`;
    } catch {
      /* non-fatal: run without memory context */
    }
  }

  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/agent/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        history,
        collection_name: collectionName,
        agent_instructions: agentInstructions,
        tools: tools.length ? tools : undefined,
        user_id: hasSalesforce || hasJira || hasGitHub ? userId : undefined,
        node_api_url: hasSalesforce || hasJira || hasGitHub ? nodeApiUrl : undefined,
        internal_secret: hasSalesforce || hasJira || hasGitHub ? internalSecret : undefined,
        salesforce_orgs: hasSalesforce && salesforceOrgs.length ? salesforceOrgs : undefined,
        connector_instances: (hasJira || hasGitHub) && Object.keys(connectorInstances).length ? connectorInstances : undefined,
        llm_provider: llmConfig.provider,
        llm_api_key: llmConfig.apiKey,
        llm_model: llmConfig.model,
        filter_payload: filterPayload,
      }),
      signal: controller.signal,
    });
    if (timeoutId) clearTimeout(timeoutId);
    timeoutId = null;

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      throw new Error(`AI service error ${aiRes.status}: ${errText}`);
    }

    const data = (await aiRes.json()) as {
      answer: string;
      steps: unknown[];
      sources: string[];
      usage?: { input_tokens?: number; output_tokens?: number; model?: string };
    };

    if (data.usage && (data.usage.input_tokens || data.usage.output_tokens)) {
      logLLMUsage({
        userId,
        orgId: null,
        callType: 'orbit_agent_run',
        provider: llmConfig.provider,
        model: data.usage.model || llmConfig.model,
        inputTokens: data.usage.input_tokens ?? 0,
        outputTokens: data.usage.output_tokens ?? 0,
        metadata: { agent_id: agentId },
      }).catch(() => {});
    }

    await query(
      `UPDATE orbit_agent_runs
       SET status = 'completed', output = ?, steps = ?, sources_used = ?, completed_at = datetime('now')
       WHERE id = ?`,
      [data.answer, JSON.stringify(data.steps ?? []), JSON.stringify(data.sources ?? []), runId]
    );

    query(
      `INSERT INTO orbit_audit_log (id, user_id, action, resource_type, resource_id, details)
       VALUES (?, ?, 'agent_run', 'agent', ?, ?)`,
      [randomUUID(), userId, agentId, JSON.stringify({ run_id: runId, agent_name: agent.name })]
    ).catch(() => {});

    emit({
      type: EventTypes.AGENT_RUN_COMPLETED,
      source_app: 'orbit',
      org_id: (agent.org_id as string) ?? '',
      user_id: userId,
      payload: { agent_id: agentId, run_id: runId, status: 'completed', duration_ms: null },
    }).catch(() => {});

    if (orgIdStr && data.answer) {
      const summary = data.answer.length > 500 ? `${data.answer.slice(0, 497)}...` : data.answer;
      writeRunSummary(runId, agentId, orgIdStr, userId, summary).catch(() => {});
    }

    return {
      run_id: runId,
      answer: data.answer,
      steps: data.steps ?? [],
      sources: data.sources ?? [],
    };
  } catch (e: unknown) {
    if (timeoutId) clearTimeout(timeoutId);
    const err = e as Error & { name?: string };
    const isTimeout = err?.name === 'AbortError';
    const errorMessage = isTimeout
      ? `Agent request timed out after ${agentRunTimeoutMs / 1000}s. Check that the AI service is running (AI_SERVICE_URL) and try again.`
      : err?.message ?? 'Agent run failed';
    await query(
      `UPDATE orbit_agent_runs
       SET status = 'failed', error_message = ?, completed_at = datetime('now')
       WHERE id = ?`,
      [errorMessage, runId]
    );
    return { error: errorMessage, status: 500 };
  }
}
