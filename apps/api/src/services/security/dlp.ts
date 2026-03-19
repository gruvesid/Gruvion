/**
 * Phase 4.1 — Data Loss Prevention (DLP) Service
 * Content classification, sensitivity detection, and data protection policies.
 */

import { detectPII, PIIType, PIIDetectionResult } from './pii-detection';

export type SensitivityLevel = 'public' | 'internal' | 'confidential' | 'restricted';

export type DataCategory =
  | 'pii'
  | 'pci'
  | 'phi'
  | 'financial'
  | 'legal'
  | 'intellectual_property'
  | 'credentials'
  | 'internal_communications'
  | 'customer_data'
  | 'employee_data'
  | 'strategic'
  | 'general';

export interface ClassificationResult {
  sensitivityLevel: SensitivityLevel;
  categories: DataCategory[];
  confidence: number;
  detectedElements: DetectedElement[];
  recommendations: string[];
  requiresEncryption: boolean;
  retentionPolicy?: string;
}

export interface DetectedElement {
  type: string;
  category: DataCategory;
  sensitivity: SensitivityLevel;
  location: { start: number; end: number };
  value?: string;
  confidence: number;
}

export interface DLPPolicy {
  id: string;
  name: string;
  description: string;
  rules: DLPRule[];
  actions: DLPAction[];
  enabled: boolean;
  priority: number;
}

export interface DLPRule {
  id: string;
  type: 'pattern' | 'keyword' | 'category' | 'sensitivity';
  condition: {
    pattern?: RegExp;
    keywords?: string[];
    categories?: DataCategory[];
    minSensitivity?: SensitivityLevel;
  };
  weight: number;
}

export interface DLPAction {
  type: 'block' | 'warn' | 'log' | 'encrypt' | 'redact' | 'notify' | 'quarantine';
  config?: Record<string, unknown>;
}

export interface DLPScanResult {
  allowed: boolean;
  classification: ClassificationResult;
  triggeredPolicies: Array<{ policy: DLPPolicy; matchedRules: string[] }>;
  actions: DLPAction[];
  scanId: string;
  timestamp: string;
}

const CATEGORY_PATTERNS: Record<DataCategory, RegExp[]> = {
  pii: [
    /\b\d{3}-\d{2}-\d{4}\b/g, // SSN
    /\b[A-Z]{1,2}\d{6,9}\b/gi, // Passport
    /\bDL[:\s]?\d{7,}\b/gi, // Driver's license
  ],
  pci: [
    /\b(?:4[0-9]{12}(?:[0-9]{3})?|5[1-5][0-9]{14}|3[47][0-9]{13}|6(?:011|5[0-9]{2})[0-9]{12})\b/g, // Credit cards
    /\bcvv[:\s]?\d{3,4}\b/gi,
    /\bcard\s*(?:number|#)[:\s]?\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/gi,
  ],
  phi: [
    /\b(?:patient|medical|diagnosis|prescription|treatment|symptoms?|health\s*record)\b/gi,
    /\bICD-?\d{1,2}(?:\.[A-Z\d]+)?\b/gi, // Medical codes
    /\bHIPAA\b/gi,
    /\b(?:blood\s*type|allergies|medication)\s*[:=]/gi,
  ],
  financial: [
    /\b(?:account|routing)\s*(?:number|#)[:\s]?\d{8,17}\b/gi,
    /\bIBAN[:\s]?[A-Z]{2}\d{2}[A-Z0-9]{4,}\b/gi,
    /\bSWIFT[:\s]?[A-Z]{6}[A-Z0-9]{2,5}\b/gi,
    /\b(?:salary|compensation|revenue|profit|loss)\s*[:=\$]\s*[\d,.]+/gi,
    /\btax\s*(?:id|number|return)\b/gi,
  ],
  legal: [
    /\b(?:confidential|privileged|attorney[- ]client)\b/gi,
    /\b(?:settlement|lawsuit|litigation|subpoena|deposition)\b/gi,
    /\bnda|non[- ]?disclosure/gi,
    /\b(?:under\s+)?seal\b/gi,
  ],
  intellectual_property: [
    /\b(?:patent|trademark|copyright|trade\s*secret)\s*(?:#|number)?[:\s]?\w+/gi,
    /\b(?:proprietary|confidential\s+information)\b/gi,
    /\b(?:source\s*code|algorithm|formula)\b/gi,
  ],
  credentials: [
    /\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|bearer)\s*[=:]\s*['"]?[\w\-./+=]+['"]?/gi,
    /\b(?:password|passwd|pwd)\s*[=:]\s*['"]?[^\s'"]+['"]?/gi,
    /\bsk[_-](?:live|test)[_-][a-zA-Z0-9]{20,}/g, // Stripe keys
    /\bghp_[a-zA-Z0-9]{36}/g, // GitHub PAT
    /\bAKIA[0-9A-Z]{16}/g, // AWS access key
  ],
  internal_communications: [
    /\b(?:internal\s+only|not\s+for\s+distribution|do\s+not\s+share)\b/gi,
    /\b(?:board\s+meeting|executive\s+summary|strategic\s+plan)\b/gi,
  ],
  customer_data: [
    /\bcustomer\s*(?:id|number|account)[:\s]?\w+/gi,
    /\b(?:subscriber|client|user)\s+(?:data|information|records?)\b/gi,
  ],
  employee_data: [
    /\bemployee\s*(?:id|number|ssn)[:\s]?\w+/gi,
    /\b(?:performance\s+review|hr\s+record|personnel\s+file)\b/gi,
    /\b(?:termination|disciplinary|compensation\s+details)\b/gi,
  ],
  strategic: [
    /\b(?:merger|acquisition|m&a|due\s+diligence)\b/gi,
    /\b(?:roadmap|strategy|competitive\s+analysis)\b/gi,
    /\b(?:market\s+share|revenue\s+target|growth\s+plan)\b/gi,
  ],
  general: [],
};

const SENSITIVITY_KEYWORDS: Record<SensitivityLevel, string[]> = {
  restricted: [
    'top secret', 'restricted', 'classified', 'eyes only',
    'board confidential', 'executive only', 'legal hold',
  ],
  confidential: [
    'confidential', 'private', 'sensitive', 'not for distribution',
    'internal use only', 'proprietary', 'trade secret',
  ],
  internal: [
    'internal', 'staff only', 'employees only', 'company confidential',
  ],
  public: [],
};

const CATEGORY_SENSITIVITY: Record<DataCategory, SensitivityLevel> = {
  pii: 'confidential',
  pci: 'restricted',
  phi: 'restricted',
  financial: 'confidential',
  legal: 'confidential',
  intellectual_property: 'confidential',
  credentials: 'restricted',
  internal_communications: 'internal',
  customer_data: 'confidential',
  employee_data: 'confidential',
  strategic: 'confidential',
  general: 'public',
};

const DEFAULT_POLICIES: DLPPolicy[] = [
  {
    id: 'pci-protection',
    name: 'PCI Data Protection',
    description: 'Block or redact payment card information',
    enabled: true,
    priority: 1,
    rules: [
      { id: 'pci-1', type: 'category', condition: { categories: ['pci'] }, weight: 1 },
    ],
    actions: [{ type: 'block' }, { type: 'log' }, { type: 'notify' }],
  },
  {
    id: 'phi-protection',
    name: 'PHI Protection',
    description: 'Protect health information per HIPAA',
    enabled: true,
    priority: 2,
    rules: [
      { id: 'phi-1', type: 'category', condition: { categories: ['phi'] }, weight: 1 },
    ],
    actions: [{ type: 'warn' }, { type: 'log' }],
  },
  {
    id: 'credentials-protection',
    name: 'Credentials Protection',
    description: 'Prevent credential leakage',
    enabled: true,
    priority: 1,
    rules: [
      { id: 'cred-1', type: 'category', condition: { categories: ['credentials'] }, weight: 1 },
    ],
    actions: [{ type: 'block' }, { type: 'redact' }, { type: 'log' }],
  },
  {
    id: 'restricted-content',
    name: 'Restricted Content',
    description: 'Flag restricted sensitivity content',
    enabled: true,
    priority: 3,
    rules: [
      { id: 'rest-1', type: 'sensitivity', condition: { minSensitivity: 'restricted' }, weight: 1 },
    ],
    actions: [{ type: 'quarantine' }, { type: 'notify' }],
  },
];

export class DLPService {
  private policies: DLPPolicy[] = [...DEFAULT_POLICIES];

  classifyContent(content: string): ClassificationResult {
    const detectedElements: DetectedElement[] = [];
    const categories = new Set<DataCategory>();
    let maxSensitivity: SensitivityLevel = 'public';

    const piiResult = detectPII(content);
    for (const entity of piiResult.entities) {
      const category = this.piiTypeToCategory(entity.type);
      categories.add(category);
      detectedElements.push({
        type: entity.type,
        category,
        sensitivity: CATEGORY_SENSITIVITY[category],
        location: { start: entity.start, end: entity.end },
        value: entity.masked,
        confidence: entity.confidence,
      });

      const catSensitivity = CATEGORY_SENSITIVITY[category];
      if (this.compareSensitivity(catSensitivity, maxSensitivity) > 0) {
        maxSensitivity = catSensitivity;
      }
    }

    for (const [category, patterns] of Object.entries(CATEGORY_PATTERNS)) {
      if (category === 'pii') continue;

      for (const pattern of patterns) {
        const regex = new RegExp(pattern.source, pattern.flags);
        let match;
        while ((match = regex.exec(content)) !== null) {
          categories.add(category as DataCategory);
          detectedElements.push({
            type: 'pattern_match',
            category: category as DataCategory,
            sensitivity: CATEGORY_SENSITIVITY[category as DataCategory],
            location: { start: match.index, end: match.index + match[0].length },
            confidence: 0.85,
          });

          const catSensitivity = CATEGORY_SENSITIVITY[category as DataCategory];
          if (this.compareSensitivity(catSensitivity, maxSensitivity) > 0) {
            maxSensitivity = catSensitivity;
          }
        }
      }
    }

    for (const [level, keywords] of Object.entries(SENSITIVITY_KEYWORDS)) {
      for (const keyword of keywords) {
        const regex = new RegExp(`\\b${keyword.replace(/\s+/g, '\\s+')}\\b`, 'gi');
        if (regex.test(content)) {
          if (this.compareSensitivity(level as SensitivityLevel, maxSensitivity) > 0) {
            maxSensitivity = level as SensitivityLevel;
          }
        }
      }
    }

    const confidence = detectedElements.length > 0
      ? detectedElements.reduce((sum, e) => sum + e.confidence, 0) / detectedElements.length
      : 0.5;

    const recommendations = this.generateRecommendations(maxSensitivity, Array.from(categories));

    return {
      sensitivityLevel: maxSensitivity,
      categories: Array.from(categories),
      confidence,
      detectedElements,
      recommendations,
      requiresEncryption: maxSensitivity === 'restricted' || maxSensitivity === 'confidential',
      retentionPolicy: this.getRetentionPolicy(maxSensitivity),
    };
  }

  scanContent(content: string, customPolicies?: DLPPolicy[]): DLPScanResult {
    const classification = this.classifyContent(content);
    const policies = customPolicies || this.policies;
    const triggeredPolicies: Array<{ policy: DLPPolicy; matchedRules: string[] }> = [];
    const allActions: DLPAction[] = [];

    for (const policy of policies.filter((p) => p.enabled).sort((a, b) => a.priority - b.priority)) {
      const matchedRules: string[] = [];

      for (const rule of policy.rules) {
        let matched = false;

        switch (rule.type) {
          case 'category':
            if (rule.condition.categories?.some((c) => classification.categories.includes(c))) {
              matched = true;
            }
            break;
          case 'sensitivity':
            if (rule.condition.minSensitivity &&
                this.compareSensitivity(classification.sensitivityLevel, rule.condition.minSensitivity) >= 0) {
              matched = true;
            }
            break;
          case 'keyword':
            if (rule.condition.keywords?.some((k) =>
              new RegExp(`\\b${k}\\b`, 'gi').test(content))) {
              matched = true;
            }
            break;
          case 'pattern':
            if (rule.condition.pattern?.test(content)) {
              matched = true;
            }
            break;
        }

        if (matched) {
          matchedRules.push(rule.id);
        }
      }

      if (matchedRules.length > 0) {
        triggeredPolicies.push({ policy, matchedRules });
        allActions.push(...policy.actions);
      }
    }

    const uniqueActions = allActions.filter((action, index, self) =>
      index === self.findIndex((a) => a.type === action.type)
    );

    const blocked = uniqueActions.some((a) => a.type === 'block');

    return {
      allowed: !blocked,
      classification,
      triggeredPolicies,
      actions: uniqueActions,
      scanId: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
    };
  }

  addPolicy(policy: DLPPolicy): void {
    const existingIndex = this.policies.findIndex((p) => p.id === policy.id);
    if (existingIndex >= 0) {
      this.policies[existingIndex] = policy;
    } else {
      this.policies.push(policy);
    }
  }

  removePolicy(policyId: string): boolean {
    const index = this.policies.findIndex((p) => p.id === policyId);
    if (index >= 0) {
      this.policies.splice(index, 1);
      return true;
    }
    return false;
  }

  getPolicies(): DLPPolicy[] {
    return [...this.policies];
  }

  redactSensitiveContent(content: string, categories?: DataCategory[]): string {
    let result = content;
    const classification = this.classifyContent(content);

    const elementsToRedact = categories
      ? classification.detectedElements.filter((e) => categories.includes(e.category))
      : classification.detectedElements;

    const sortedElements = [...elementsToRedact].sort((a, b) => b.location.start - a.location.start);

    for (const element of sortedElements) {
      const replacement = `[${element.category.toUpperCase()} REDACTED]`;
      result = result.slice(0, element.location.start) + replacement + result.slice(element.location.end);
    }

    return result;
  }

  private piiTypeToCategory(piiType: PIIType): DataCategory {
    const mapping: Partial<Record<PIIType, DataCategory>> = {
      ssn: 'pii',
      credit_card: 'pci',
      api_key: 'credentials',
      password: 'credentials',
      email: 'pii',
      phone: 'pii',
      ip_address: 'pii',
    };
    return mapping[piiType] || 'pii';
  }

  private compareSensitivity(a: SensitivityLevel, b: SensitivityLevel): number {
    const order: SensitivityLevel[] = ['public', 'internal', 'confidential', 'restricted'];
    return order.indexOf(a) - order.indexOf(b);
  }

  private generateRecommendations(sensitivity: SensitivityLevel, categories: DataCategory[]): string[] {
    const recommendations: string[] = [];

    if (sensitivity === 'restricted') {
      recommendations.push('Apply encryption at rest and in transit');
      recommendations.push('Restrict access to authorized personnel only');
      recommendations.push('Enable audit logging for all access');
    } else if (sensitivity === 'confidential') {
      recommendations.push('Store in encrypted storage');
      recommendations.push('Limit sharing to need-to-know basis');
    }

    if (categories.includes('pci')) {
      recommendations.push('Ensure PCI-DSS compliance');
      recommendations.push('Tokenize payment data where possible');
    }

    if (categories.includes('phi')) {
      recommendations.push('Ensure HIPAA compliance');
      recommendations.push('Apply minimum necessary standard');
    }

    if (categories.includes('credentials')) {
      recommendations.push('Rotate credentials immediately');
      recommendations.push('Use secrets management system');
    }

    return recommendations;
  }

  private getRetentionPolicy(sensitivity: SensitivityLevel): string {
    const policies: Record<SensitivityLevel, string> = {
      public: '7 years',
      internal: '5 years',
      confidential: '3 years with review',
      restricted: '1 year with mandatory review',
    };
    return policies[sensitivity];
  }
}

export const dlpService = new DLPService();

export function classifyContent(content: string): ClassificationResult {
  return dlpService.classifyContent(content);
}

export function scanForDLP(content: string): DLPScanResult {
  return dlpService.scanContent(content);
}

export function redactContent(content: string, categories?: DataCategory[]): string {
  return dlpService.redactSensitiveContent(content, categories);
}
