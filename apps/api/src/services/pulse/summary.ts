/**
 * Pulse Executive Summary — gather context and generate via user's configured LLM.
 */
import { query } from '../database';
import { getDefaultLLMConfig } from '../llm';
import { randomUUID } from 'crypto';

export interface SummaryContext {
  projectName: string;
  periodStart: string;
  periodEnd: string;
  signalCounts: Record<string, number>;
  avgSentiment: number | null;
  healthScore: string | null;
  healthFactors: Record<string, number> | null;
  topEscalationSnippets: string[];
  sampleAppreciationSnippets: string[];
}

export async function gatherSummaryContext(
  projectId: string,
  projectName: string,
  periodStart: string,
  periodEnd: string
): Promise<SummaryContext> {
  const [sigRows, sentRows, healthRow, escSnippets, apprSnippets] = await Promise.all([
    query(
      `SELECT signal_type, COUNT(*) as cnt FROM pulse_signals s
       JOIN pulse_emails e ON s.email_id = e.id
       WHERE s.project_id = ? AND e.received_at >= ? AND e.received_at <= ?
       GROUP BY signal_type`,
      [projectId, periodStart, periodEnd]
    ),
    query(
      `SELECT AVG(s.score) as avg_score FROM pulse_sentiments s
       JOIN pulse_emails e ON s.email_id = e.id
       WHERE s.project_id = ? AND e.received_at >= ? AND e.received_at <= ?`,
      [projectId, periodStart, periodEnd]
    ),
    query(
      `SELECT score, factors FROM pulse_health_scores
       WHERE project_id = ? ORDER BY computed_at DESC LIMIT 1`,
      [projectId]
    ),
    query(
      `SELECT s.snippet FROM pulse_signals s
       JOIN pulse_emails e ON s.email_id = e.id
       WHERE s.project_id = ? AND s.signal_type = 'escalation' AND e.received_at >= ? AND e.received_at <= ?
       ORDER BY s.created_at DESC LIMIT 5`,
      [projectId, periodStart, periodEnd]
    ),
    query(
      `SELECT s.snippet FROM pulse_signals s
       JOIN pulse_emails e ON s.email_id = e.id
       WHERE s.project_id = ? AND s.signal_type = 'appreciation' AND e.received_at >= ? AND e.received_at <= ?
       ORDER BY s.created_at DESC LIMIT 3`,
      [projectId, periodStart, periodEnd]
    ),
  ]);

  const signalCounts = (sigRows.rows as { signal_type: string; cnt: number }[]).reduce(
    (a, r) => ({ ...a, [r.signal_type]: r.cnt }),
    {} as Record<string, number>
  );
  const avgSentiment = (sentRows.rows[0] as { avg_score: number | null })?.avg_score ?? null;
  const health = healthRow.rows[0] as { score?: string; factors?: string } | undefined;
  const healthFactors = health?.factors ? (JSON.parse(health.factors) as Record<string, number>) : null;
  const topEscalationSnippets = (escSnippets.rows as { snippet?: string }[])
    .map((r) => r.snippet || '')
    .filter(Boolean);
  const sampleAppreciationSnippets = (apprSnippets.rows as { snippet?: string }[])
    .map((r) => r.snippet || '')
    .filter(Boolean);

  return {
    projectName,
    periodStart,
    periodEnd,
    signalCounts,
    avgSentiment,
    healthScore: health?.score ?? null,
    healthFactors,
    topEscalationSnippets,
    sampleAppreciationSnippets,
  };
}

export async function generateAndStoreSummary(
  projectId: string,
  userId: string,
  context: SummaryContext
): Promise<{ id: string; summaryText: string; riskThemes: string[]; suggestedActions: string[] }> {
  // Use the user's configured LLM (same as signal classification) — not the AI service env vars
  const llmConfig = await getDefaultLLMConfig(userId).catch(() => null);
  if (!llmConfig) {
    throw new Error('No LLM configured. Go to LLM Connector and add an API key.');
  }

  const contextParts: string[] = [
    `Project: ${context.projectName}`,
    `Period: ${context.periodStart} to ${context.periodEnd}`,
    `Signal counts: ${JSON.stringify(context.signalCounts)}`,
  ];
  if (context.avgSentiment != null) contextParts.push(`Average sentiment: ${context.avgSentiment.toFixed(2)}`);
  if (context.healthScore) contextParts.push(`Health score: ${context.healthScore}`);
  if (context.healthFactors) contextParts.push(`Health factors: ${JSON.stringify(context.healthFactors)}`);
  if (context.topEscalationSnippets.length) {
    contextParts.push('Top escalation snippets:\n' + context.topEscalationSnippets.slice(0, 5).map(s => `- ${s.slice(0, 200)}`).join('\n'));
  }
  if (context.sampleAppreciationSnippets.length) {
    contextParts.push('Sample appreciation snippets:\n' + context.sampleAppreciationSnippets.slice(0, 3).map(s => `- ${s.slice(0, 150)}`).join('\n'));
  }

  const systemPrompt = 'You are an expert project and delivery analyst. Generate a concise executive summary for revenue managers. Base your analysis strictly on the provided signal data. Be factual and avoid speculation. Respond with valid JSON only, no markdown. Use this exact structure:\n{"summary_text": "2-4 paragraph executive summary", "risk_themes": ["theme1", "theme2"], "suggested_actions": ["action1", "action2"]}';
  const userPrompt = 'Context:\n' + contextParts.join('\n') + '\n\nGenerate the executive summary JSON:';

  const isReasoning = /^(o1|o3)(-|$)/.test(llmConfig.model ?? '');
  const bodyPayload: Record<string, unknown> = {
    model: llmConfig.model,
    ...(isReasoning ? { max_completion_tokens: 1500 } : { max_tokens: 1500, temperature: 0.3 }),
  };

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let apiUrl: string;

  if (llmConfig.provider === 'anthropic') {
    apiUrl = 'https://api.anthropic.com/v1/messages';
    headers['x-api-key'] = llmConfig.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    bodyPayload['system'] = systemPrompt;
    bodyPayload['messages'] = [{ role: 'user', content: userPrompt }];
    bodyPayload['max_tokens'] = 1500;
    delete bodyPayload['max_completion_tokens'];
  } else {
    apiUrl = 'https://api.openai.com/v1/chat/completions';
    headers['Authorization'] = `Bearer ${llmConfig.apiKey}`;
    bodyPayload['messages'] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];
  }

  // Retry on 429
  let res: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch(apiUrl, { method: 'POST', headers, body: JSON.stringify(bodyPayload) });
    if (res.status !== 429) break;
    await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, attempt)));
  }
  if (!res || !res.ok) {
    const errText = await res?.text().catch(() => '');
    throw new Error(`LLM error ${res?.status}: ${errText.slice(0, 200)}`);
  }

  const llmData = await res.json() as Record<string, unknown>;
  let content = '';
  if (llmConfig.provider === 'anthropic') {
    content = ((llmData.content as { type: string; text: string }[])?.[0]?.text) ?? '';
  } else {
    content = ((llmData.choices as { message: { content: string } }[])?.[0]?.message?.content) ?? '';
  }

  // Strip markdown code blocks if present
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  const jsonStr = jsonMatch ? jsonMatch[0] : content;

  let data: { summary_text: string; risk_themes: string[]; suggested_actions: string[] };
  try {
    data = JSON.parse(jsonStr);
  } catch {
    data = { summary_text: content.slice(0, 2000), risk_themes: [], suggested_actions: [] };
  }

  const id = randomUUID();
  await query(
    `INSERT INTO pulse_executive_summaries (id, user_id, project_id, period_start, period_end, summary_text, risk_themes, suggested_actions)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      userId,
      projectId,
      context.periodStart,
      context.periodEnd,
      data.summary_text,
      JSON.stringify(data.risk_themes || []),
      JSON.stringify(data.suggested_actions || []),
    ]
  );
  return {
    id,
    summaryText: data.summary_text,
    riskThemes: data.risk_themes || [],
    suggestedActions: data.suggested_actions || [],
  };
}
