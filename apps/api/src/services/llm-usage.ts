import { query } from './database';

// Pricing per 1M tokens (USD)
const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  'gpt-4o': { input: 2.5, output: 10 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-4-turbo': { input: 10, output: 30 },
  'gpt-4': { input: 30, output: 60 },
  'gpt-3.5-turbo': { input: 0.5, output: 1.5 },
  'claude-opus-4-20250514': { input: 15, output: 75 },
  'claude-sonnet-4-20250514': { input: 3, output: 15 },
  'claude-haiku-3-5-20241022': { input: 0.8, output: 4 },
  'command-r-plus-08-2024': { input: 2.5, output: 10 },
  'command-r-08-2024': { input: 0.15, output: 0.6 },
  'gemini-1.5-pro': { input: 1.25, output: 5 },
  'gemini-1.5-flash': { input: 0.075, output: 0.3 },
  'gemini-2.0-flash': { input: 0.1, output: 0.4 },
};

function calculateCost(model: string, inputTokens: number, outputTokens: number): number {
  const pricing = MODEL_PRICING[model] || { input: 1, output: 2 };
  return (inputTokens / 1_000_000) * pricing.input + (outputTokens / 1_000_000) * pricing.output;
}

export async function logLLMUsage(data: {
  userId: string;
  orgId?: string | null;
  callType: string;
  provider?: string | null;
  model?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  durationMs?: number;
  status?: string;
  errorMessage?: string | null;
  metadata?: Record<string, any> | null;
}) {
  const inputTokens = data.inputTokens || 0;
  const outputTokens = data.outputTokens || 0;
  const totalTokens = inputTokens + outputTokens;
  const costUsd = data.model ? calculateCost(data.model, inputTokens, outputTokens) : 0;

  try {
    await query(
      `INSERT INTO llm_usage_logs (user_id, org_id, call_type, provider, model, input_tokens, output_tokens, total_tokens, cost_usd, duration_ms, status, error_message, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        data.userId,
        data.orgId || null,
        data.callType,
        data.provider || null,
        data.model || null,
        inputTokens,
        outputTokens,
        totalTokens,
        costUsd,
        data.durationMs || null,
        data.status || 'success',
        data.errorMessage || null,
        data.metadata ? JSON.stringify(data.metadata) : null,
      ]
    );
  } catch (err) {
    console.error('[llm-usage] Failed to log usage:', err);
  }
}
