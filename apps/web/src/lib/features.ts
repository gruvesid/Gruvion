/**
 * Feature flags for subscription tiers.
 * Admin can override per-user via features JSON.
 * Defaults: free = limited, pro/premium/trial = all
 */

export const FEATURE_KEYS = [
  'connect_org',
  'code_converter',
  'agent_chat',
  'wisdom_ai',
  'connect_llm',
  'connect_vector',
  'llm_usage',
  'deployment_plans',
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  connect_org: 'Connect Org',
  code_converter: 'Code Converter',
  agent_chat: 'Agent Chat',
  wisdom_ai: 'Sense',
  connect_llm: 'Connect LLM',
  connect_vector: 'Connect Vector',
  llm_usage: 'LLM Usage',
  deployment_plans: 'Deployment Plans',
};

/** Default features for free plan (no Sense) */
export const DEFAULT_FREE_FEATURES: Record<FeatureKey, boolean> = {
  connect_org: true,
  code_converter: true,
  agent_chat: true,
  wisdom_ai: false,
  connect_llm: true,
  connect_vector: true,
  llm_usage: true,
  deployment_plans: false,
};

/** Pro/Premium/Trial get all features */
export const DEFAULT_PAID_FEATURES: Record<FeatureKey, boolean> = {
  connect_org: true,
  code_converter: true,
  agent_chat: true,
  wisdom_ai: true,
  connect_llm: true,
  connect_vector: true,
  llm_usage: true,
  deployment_plans: true,
};

export interface UserPlanInfo {
  plan: string;
  trialEndsAt: string | null;
  features?: Record<string, boolean>;
}

/**
 * Check if user has access to a feature.
 * Uses user.features override if present, else plan defaults.
 */
export function hasFeature(
  user: UserPlanInfo,
  feature: FeatureKey
): boolean {
  if (user.features && typeof user.features[feature] === 'boolean') {
    return user.features[feature];
  }
  const plan = (user.plan || 'free').toLowerCase();
  if (plan === 'free') {
    return DEFAULT_FREE_FEATURES[feature] ?? false;
  }
  return DEFAULT_PAID_FEATURES[feature] ?? true;
}

/** Days remaining in trial */
export function trialDaysRemaining(trialEndsAt: string | null): number | null {
  if (!trialEndsAt) return null;
  const end = new Date(trialEndsAt);
  const now = new Date();
  const ms = end.getTime() - now.getTime();
  if (ms <= 0) return 0;
  return Math.ceil(ms / (24 * 60 * 60 * 1000));
}
