/**
 * Feature flags for subscription tiers (API-side).
 * Matches web lib/features.ts defaults.
 */

const DEFAULT_FREE: Record<string, boolean> = {
  connect_org: true,
  code_converter: true,
  agent_chat: true,
  wisdom_ai: false,
  connect_llm: true,
  connect_vector: true,
  llm_usage: true,
  deployment_plans: false,
};

const DEFAULT_PAID: Record<string, boolean> = {
  connect_org: true,
  code_converter: true,
  agent_chat: true,
  wisdom_ai: true,
  connect_llm: true,
  connect_vector: true,
  llm_usage: true,
  deployment_plans: true,
};

export function hasFeature(
  plan: string,
  features: string | null | undefined,
  feature: string
): boolean {
  let overrides: Record<string, boolean> = {};
  try {
    if (features) overrides = JSON.parse(features);
  } catch {}
  if (typeof overrides[feature] === 'boolean') {
    return overrides[feature];
  }
  const p = (plan || 'free').toLowerCase();
  if (p === 'free') {
    return DEFAULT_FREE[feature] ?? false;
  }
  return DEFAULT_PAID[feature] ?? true;
}
