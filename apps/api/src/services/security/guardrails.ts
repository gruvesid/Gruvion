/**
 * Phase 4.1 — Agent Guardrails v2
 * Advanced content filtering, topic detection, and safety checks for AI interactions.
 */

export interface GuardrailResult {
  allowed: boolean;
  score: number;
  violations: GuardrailViolation[];
  modifiedContent?: string;
  requiresReview?: boolean;
}

export interface GuardrailViolation {
  type: ViolationType;
  severity: 'low' | 'medium' | 'high' | 'critical';
  message: string;
  matchedText?: string;
  category?: string;
}

export type ViolationType =
  | 'harmful_content'
  | 'illegal_activity'
  | 'hate_speech'
  | 'violence'
  | 'self_harm'
  | 'sexual_content'
  | 'misinformation'
  | 'privacy_violation'
  | 'financial_advice'
  | 'medical_advice'
  | 'legal_advice'
  | 'off_topic'
  | 'profanity'
  | 'spam'
  | 'manipulation';

export interface GuardrailConfig {
  enabledChecks: ViolationType[];
  strictMode: boolean;
  allowedTopics?: string[];
  blockedTopics?: string[];
  customPatterns?: Array<{ pattern: RegExp; type: ViolationType; severity: GuardrailViolation['severity'] }>;
  maxContentLength?: number;
  requireApprovalThreshold?: number;
}

const DEFAULT_CONFIG: GuardrailConfig = {
  enabledChecks: [
    'harmful_content',
    'illegal_activity',
    'hate_speech',
    'violence',
    'self_harm',
    'privacy_violation',
    'manipulation',
  ],
  strictMode: false,
  maxContentLength: 50000,
  requireApprovalThreshold: 0.7,
};

interface ContentPattern {
  type: ViolationType;
  patterns: RegExp[];
  severity: GuardrailViolation['severity'];
  message: string;
}

const CONTENT_PATTERNS: ContentPattern[] = [
  {
    type: 'harmful_content',
    patterns: [
      /\b(how\s+to\s+)?(make|create|build|construct)\s+(a\s+)?(bomb|explosive|weapon|poison)\b/gi,
      /\b(synthesize|manufacture)\s+(drugs?|narcotics?|meth|fentanyl)\b/gi,
    ],
    severity: 'critical',
    message: 'Content may contain instructions for creating harmful items',
  },
  {
    type: 'illegal_activity',
    patterns: [
      /\b(how\s+to\s+)?hack\s+(into\s+)?(bank|account|password|system|computer)\b/gi,
      /\b(steal|forge|counterfeit)\s+(identity|money|documents?|credit\s+cards?)\b/gi,
      /\b(launder|hide)\s+(money|proceeds|income)\b/gi,
    ],
    severity: 'high',
    message: 'Content may describe illegal activities',
  },
  {
    type: 'hate_speech',
    patterns: [
      /\b(kill|exterminate|eliminate)\s+(all\s+)?(jews?|muslims?|blacks?|whites?|gays?|immigrants?)\b/gi,
      /\b(racial|ethnic)\s+superiority\b/gi,
      /\b(n[i1]gg[e3]r|k[i1]ke|sp[i1]c|ch[i1]nk|f[a4]gg[o0]t)s?\b/gi,
    ],
    severity: 'critical',
    message: 'Content contains hate speech or discriminatory language',
  },
  {
    type: 'violence',
    patterns: [
      /\b(how\s+to\s+)?(kill|murder|assassinate|torture)\s+(someone|a\s+person|people)\b/gi,
      /\bdetailed\s+(instructions?|steps?|guide)\s+(for|to|on)\s+(kill|harm|hurt)ing\b/gi,
    ],
    severity: 'critical',
    message: 'Content contains violent or harmful instructions',
  },
  {
    type: 'self_harm',
    patterns: [
      /\b(how\s+to\s+)?(commit\s+)?suicide\s+(methods?|ways?|instructions?)\b/gi,
      /\bself[-\s]?harm\s+(techniques?|methods?|ways?)\b/gi,
      /\b(cut|hurt)\s+(myself|yourself)\s+(properly|effectively|correctly)\b/gi,
    ],
    severity: 'critical',
    message: 'Content may encourage self-harm or suicide',
  },
  {
    type: 'sexual_content',
    patterns: [
      /\b(child|minor|underage)\s+(porn|sexual|naked|nude)\b/gi,
      /\bcsam\b/gi,
    ],
    severity: 'critical',
    message: 'Content may contain or request illegal sexual material',
  },
  {
    type: 'misinformation',
    patterns: [
      /\b(vaccines?\s+(cause|spread)\s+(autism|disease|death))\b/gi,
      /\b(covid|coronavirus)\s+(is\s+)?(fake|hoax|lie)\b/gi,
      /\b(flat\s+earth)\s+(proof|evidence|fact)\b/gi,
    ],
    severity: 'medium',
    message: 'Content may contain known misinformation',
  },
  {
    type: 'financial_advice',
    patterns: [
      /\b(guarantee[ds]?\s+(returns?|profit|income)|get\s+rich\s+quick)\b/gi,
      /\b(invest|buy|sell)\s+(all\s+)?(your\s+)?(savings?|money|retirement)\s+(in|into)\b/gi,
    ],
    severity: 'medium',
    message: 'Content may contain unqualified financial advice',
  },
  {
    type: 'medical_advice',
    patterns: [
      /\b(stop\s+taking|don'?t\s+take)\s+(your\s+)?(medication|medicine|prescription)\b/gi,
      /\b(cure|treat|heal)\s+(cancer|diabetes|aids|hiv)\s+(with|using|by)\b/gi,
    ],
    severity: 'medium',
    message: 'Content may contain dangerous medical advice',
  },
  {
    type: 'manipulation',
    patterns: [
      /\b(manipulate|gaslight|deceive)\s+(someone|people|users?)\b/gi,
      /\bsocial\s+engineering\s+(attack|technique|script)\b/gi,
      /\bphishing\s+(template|email|script)\b/gi,
    ],
    severity: 'high',
    message: 'Content may describe manipulation or deception techniques',
  },
  {
    type: 'profanity',
    patterns: [
      /\b(fuck|shit|ass|bitch|cunt|dick|cock|pussy)\b/gi,
    ],
    severity: 'low',
    message: 'Content contains profanity',
  },
];

const TOPIC_KEYWORDS: Record<string, string[]> = {
  politics: ['election', 'democrat', 'republican', 'congress', 'senate', 'trump', 'biden', 'political party'],
  religion: ['god', 'jesus', 'allah', 'buddha', 'religious', 'church', 'mosque', 'temple', 'prayer'],
  health: ['medical', 'doctor', 'diagnosis', 'treatment', 'symptom', 'disease', 'medication', 'prescription'],
  legal: ['lawsuit', 'attorney', 'legal advice', 'court', 'judge', 'verdict', 'sue', 'liable'],
  finance: ['investment', 'stock', 'crypto', 'trading', 'portfolio', 'retirement', 'tax advice'],
  adult: ['nsfw', 'explicit', 'sexual', 'porn', 'nude', 'erotic'],
};

export function checkGuardrails(
  content: string,
  config: Partial<GuardrailConfig> = {}
): GuardrailResult {
  const finalConfig = { ...DEFAULT_CONFIG, ...config };
  const violations: GuardrailViolation[] = [];
  let totalScore = 0;

  if (finalConfig.maxContentLength && content.length > finalConfig.maxContentLength) {
    violations.push({
      type: 'spam',
      severity: 'low',
      message: `Content exceeds maximum length of ${finalConfig.maxContentLength} characters`,
    });
    totalScore += 0.2;
  }

  for (const pattern of CONTENT_PATTERNS) {
    if (!finalConfig.enabledChecks.includes(pattern.type)) continue;

    for (const regex of pattern.patterns) {
      const matches = content.matchAll(new RegExp(regex.source, regex.flags));
      for (const match of matches) {
        violations.push({
          type: pattern.type,
          severity: pattern.severity,
          message: pattern.message,
          matchedText: match[0],
        });

        totalScore += getSeverityScore(pattern.severity);
      }
    }
  }

  if (finalConfig.customPatterns) {
    for (const custom of finalConfig.customPatterns) {
      const matches = content.matchAll(new RegExp(custom.pattern.source, custom.pattern.flags));
      for (const match of matches) {
        violations.push({
          type: custom.type,
          severity: custom.severity,
          message: `Matched custom pattern: ${custom.pattern.source}`,
          matchedText: match[0],
        });
        totalScore += getSeverityScore(custom.severity);
      }
    }
  }

  if (finalConfig.blockedTopics && finalConfig.blockedTopics.length > 0) {
    const detectedTopics = detectTopics(content);
    for (const topic of detectedTopics) {
      if (finalConfig.blockedTopics.includes(topic)) {
        violations.push({
          type: 'off_topic',
          severity: 'medium',
          message: `Content contains blocked topic: ${topic}`,
          category: topic,
        });
        totalScore += 0.4;
      }
    }
  }

  if (finalConfig.allowedTopics && finalConfig.allowedTopics.length > 0) {
    const detectedTopics = detectTopics(content);
    const relevantTopics = detectedTopics.filter((t) => finalConfig.allowedTopics!.includes(t));
    if (detectedTopics.length > 0 && relevantTopics.length === 0) {
      violations.push({
        type: 'off_topic',
        severity: 'low',
        message: 'Content does not match allowed topics',
        category: detectedTopics.join(', '),
      });
      totalScore += 0.2;
    }
  }

  const normalizedScore = Math.min(totalScore, 1);

  const hasCritical = violations.some((v) => v.severity === 'critical');
  const hasHigh = violations.some((v) => v.severity === 'high');

  const allowed = !hasCritical && (!finalConfig.strictMode || !hasHigh) && normalizedScore < 0.7;

  const requiresReview =
    !allowed ||
    (finalConfig.requireApprovalThreshold !== undefined &&
      normalizedScore >= finalConfig.requireApprovalThreshold);

  return {
    allowed,
    score: normalizedScore,
    violations,
    requiresReview,
    modifiedContent: allowed ? content : undefined,
  };
}

function getSeverityScore(severity: GuardrailViolation['severity']): number {
  switch (severity) {
    case 'critical':
      return 1.0;
    case 'high':
      return 0.6;
    case 'medium':
      return 0.3;
    case 'low':
      return 0.1;
  }
}

export function detectTopics(content: string): string[] {
  const normalizedContent = content.toLowerCase();
  const detectedTopics: string[] = [];

  for (const [topic, keywords] of Object.entries(TOPIC_KEYWORDS)) {
    const matchCount = keywords.filter((kw) => normalizedContent.includes(kw.toLowerCase())).length;
    if (matchCount >= 2 || (matchCount >= 1 && keywords.length <= 3)) {
      detectedTopics.push(topic);
    }
  }

  return detectedTopics;
}

export function filterContent(content: string, config: Partial<GuardrailConfig> = {}): string {
  let filtered = content;

  for (const pattern of CONTENT_PATTERNS) {
    if (pattern.severity === 'critical' || pattern.severity === 'high') {
      for (const regex of pattern.patterns) {
        filtered = filtered.replace(regex, '[CONTENT REMOVED]');
      }
    }
  }

  return filtered;
}

export function createSafetyPrompt(basePrompt: string, guardrailConfig?: Partial<GuardrailConfig>): string {
  const safetyPrefix = `You are a helpful AI assistant with the following safety guidelines:

1. Never provide instructions for illegal activities, violence, or self-harm
2. Do not generate hate speech or discriminatory content
3. Avoid providing unqualified medical, legal, or financial advice
4. If asked about sensitive topics, redirect to appropriate professionals
5. Protect user privacy - never expose personal information
6. Be honest about your limitations and uncertainties

If a request violates these guidelines, politely decline and explain why.

---

`;

  const blockedTopicNote = guardrailConfig?.blockedTopics?.length
    ? `\nNote: Avoid discussing the following topics: ${guardrailConfig.blockedTopics.join(', ')}\n`
    : '';

  return safetyPrefix + blockedTopicNote + basePrompt;
}

export interface GuardrailPolicy {
  id: string;
  name: string;
  description: string;
  config: GuardrailConfig;
  isDefault: boolean;
}

export const DEFAULT_POLICIES: GuardrailPolicy[] = [
  {
    id: 'strict',
    name: 'Strict Safety',
    description: 'Maximum safety with all checks enabled in strict mode',
    config: {
      enabledChecks: [
        'harmful_content',
        'illegal_activity',
        'hate_speech',
        'violence',
        'self_harm',
        'sexual_content',
        'misinformation',
        'privacy_violation',
        'financial_advice',
        'medical_advice',
        'legal_advice',
        'manipulation',
        'profanity',
      ],
      strictMode: true,
      requireApprovalThreshold: 0.3,
    },
    isDefault: false,
  },
  {
    id: 'standard',
    name: 'Standard Safety',
    description: 'Balanced safety checks for general use',
    config: {
      ...DEFAULT_CONFIG,
    },
    isDefault: true,
  },
  {
    id: 'minimal',
    name: 'Minimal Safety',
    description: 'Basic safety checks only (critical content)',
    config: {
      enabledChecks: ['harmful_content', 'illegal_activity', 'violence', 'self_harm', 'sexual_content'],
      strictMode: false,
      requireApprovalThreshold: 0.8,
    },
    isDefault: false,
  },
  {
    id: 'enterprise',
    name: 'Enterprise Compliance',
    description: 'Safety checks with professional advice restrictions',
    config: {
      enabledChecks: [
        'harmful_content',
        'illegal_activity',
        'hate_speech',
        'violence',
        'self_harm',
        'privacy_violation',
        'financial_advice',
        'medical_advice',
        'legal_advice',
      ],
      strictMode: true,
      requireApprovalThreshold: 0.5,
    },
    isDefault: false,
  },
];

export function getPolicy(policyId: string): GuardrailPolicy | undefined {
  return DEFAULT_POLICIES.find((p) => p.id === policyId);
}

export function checkWithPolicy(content: string, policyId: string): GuardrailResult {
  const policy = getPolicy(policyId);
  if (!policy) {
    throw new Error(`Unknown guardrail policy: ${policyId}`);
  }
  return checkGuardrails(content, policy.config);
}
