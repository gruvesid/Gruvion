/**
 * Phase 4.1 — PII Detection and Filtering
 * Scans text for Personally Identifiable Information and provides masking/redaction.
 */

export interface PIIEntity {
  type: PIIType;
  value: string;
  masked: string;
  location: { start: number; end: number };
  confidence: number;
}

export interface PIIDetectionResult {
  hasPII: boolean;
  entities: PIIEntity[];
  originalText: string;
  maskedText: string;
  redactedText: string;
  statistics: {
    totalEntities: number;
    byType: Record<PIIType, number>;
  };
}

export type PIIType =
  | 'email'
  | 'phone'
  | 'ssn'
  | 'credit_card'
  | 'ip_address'
  | 'api_key'
  | 'password'
  | 'date_of_birth'
  | 'address'
  | 'name'
  | 'bank_account'
  | 'passport'
  | 'driver_license'
  | 'medical_record'
  | 'biometric';

interface PIIPattern {
  type: PIIType;
  pattern: RegExp;
  confidence: number;
  maskChar?: string;
  validate?: (match: string) => boolean;
}

const PII_PATTERNS: PIIPattern[] = [
  {
    type: 'email',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g,
    confidence: 0.95,
  },
  {
    type: 'phone',
    pattern: /\b(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)?\d{3}[-.\s]?\d{4}\b/g,
    confidence: 0.85,
    validate: (match) => match.replace(/\D/g, '').length >= 10,
  },
  {
    type: 'ssn',
    pattern: /\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/g,
    confidence: 0.9,
    validate: (match) => {
      const digits = match.replace(/\D/g, '');
      if (digits.length !== 9) return false;
      if (digits.startsWith('000') || digits.startsWith('666')) return false;
      if (digits.substring(0, 3) === '900') return false;
      return true;
    },
  },
  {
    type: 'credit_card',
    pattern: /\b(?:4[0-9]{12}(?:[0-9]{3})?|5[1-5][0-9]{14}|3[47][0-9]{13}|6(?:011|5[0-9]{2})[0-9]{12}|3(?:0[0-5]|[68][0-9])[0-9]{11}|(?:2131|1800|35\d{3})\d{11})\b/g,
    confidence: 0.95,
    validate: (match) => luhnCheck(match.replace(/\D/g, '')),
  },
  {
    type: 'credit_card',
    pattern: /\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/g,
    confidence: 0.8,
    validate: (match) => luhnCheck(match.replace(/\D/g, '')),
  },
  {
    type: 'ip_address',
    pattern: /\b(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\b/g,
    confidence: 0.9,
  },
  {
    type: 'api_key',
    pattern: /\b(?:sk[-_]|pk[-_]|api[-_]?key[-_:]?|bearer\s+|token[-_:]?\s*)([a-zA-Z0-9_-]{20,})\b/gi,
    confidence: 0.85,
  },
  {
    type: 'api_key',
    pattern: /\b[A-Za-z0-9]{32,64}\b/g,
    confidence: 0.6,
    validate: (match) => {
      const hasLetters = /[a-zA-Z]/.test(match);
      const hasNumbers = /[0-9]/.test(match);
      return hasLetters && hasNumbers && match.length >= 32;
    },
  },
  {
    type: 'password',
    pattern: /(?:password|passwd|pwd|secret)[\s:=]+["']?([^\s"']{8,})["']?/gi,
    confidence: 0.9,
  },
  {
    type: 'date_of_birth',
    pattern: /\b(?:0?[1-9]|1[0-2])[-/](?:0?[1-9]|[12][0-9]|3[01])[-/](?:19|20)\d{2}\b/g,
    confidence: 0.7,
  },
  {
    type: 'date_of_birth',
    pattern: /\b(?:19|20)\d{2}[-/](?:0?[1-9]|1[0-2])[-/](?:0?[1-9]|[12][0-9]|3[01])\b/g,
    confidence: 0.7,
  },
  {
    type: 'bank_account',
    pattern: /\b[0-9]{8,17}\b/g,
    confidence: 0.5,
    validate: (match) => match.length >= 8 && match.length <= 17,
  },
  {
    type: 'passport',
    pattern: /\b[A-Z]{1,2}[0-9]{6,9}\b/g,
    confidence: 0.7,
  },
  {
    type: 'driver_license',
    pattern: /\b[A-Z]{1,2}\d{5,8}\b/g,
    confidence: 0.6,
  },
];

const CONTEXTUAL_PATTERNS: Array<{ keywords: string[]; boost: number; type: PIIType }> = [
  { keywords: ['ssn', 'social security', 'social-security'], boost: 0.2, type: 'ssn' },
  { keywords: ['credit card', 'card number', 'cc#', 'card#'], boost: 0.2, type: 'credit_card' },
  { keywords: ['phone', 'mobile', 'cell', 'tel', 'telephone'], boost: 0.15, type: 'phone' },
  { keywords: ['email', 'e-mail', 'mail'], boost: 0.1, type: 'email' },
  { keywords: ['dob', 'date of birth', 'birthday', 'birth date'], boost: 0.2, type: 'date_of_birth' },
  { keywords: ['passport', 'passport#', 'passport number'], boost: 0.2, type: 'passport' },
  { keywords: ['license', 'dl', 'driver'], boost: 0.15, type: 'driver_license' },
  { keywords: ['account', 'routing', 'iban', 'swift'], boost: 0.2, type: 'bank_account' },
];

function luhnCheck(cardNumber: string): boolean {
  if (!cardNumber || cardNumber.length < 13) return false;

  let sum = 0;
  let isEven = false;

  for (let i = cardNumber.length - 1; i >= 0; i--) {
    let digit = parseInt(cardNumber[i], 10);

    if (isEven) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }

    sum += digit;
    isEven = !isEven;
  }

  return sum % 10 === 0;
}

function maskValue(value: string, type: PIIType): string {
  switch (type) {
    case 'email': {
      const [local, domain] = value.split('@');
      return `${local[0]}${'*'.repeat(Math.max(local.length - 2, 1))}${local.slice(-1)}@${domain}`;
    }
    case 'phone':
      return value.replace(/\d(?=\d{4})/g, '*');
    case 'ssn':
      return '***-**-' + value.slice(-4).replace(/\D/g, '');
    case 'credit_card':
      return '**** **** **** ' + value.slice(-4);
    case 'ip_address':
      return value.split('.').map((_, i) => (i < 2 ? '***' : _)).join('.');
    case 'api_key':
    case 'password':
      return value.slice(0, 4) + '*'.repeat(Math.max(value.length - 8, 4)) + value.slice(-4);
    case 'date_of_birth':
      return '**/**/****';
    case 'bank_account':
      return '*'.repeat(value.length - 4) + value.slice(-4);
    case 'passport':
    case 'driver_license':
      return value.slice(0, 2) + '*'.repeat(value.length - 4) + value.slice(-2);
    default:
      return '*'.repeat(value.length);
  }
}

function redactValue(value: string, type: PIIType): string {
  return `[${type.toUpperCase().replace(/_/g, ' ')}]`;
}

export function detectPII(text: string): PIIDetectionResult {
  const entities: PIIEntity[] = [];
  const normalizedText = text.toLowerCase();

  const contextBoosts: Partial<Record<PIIType, number>> = {};
  for (const { keywords, boost, type } of CONTEXTUAL_PATTERNS) {
    for (const keyword of keywords) {
      if (normalizedText.includes(keyword)) {
        contextBoosts[type] = Math.max(contextBoosts[type] || 0, boost);
      }
    }
  }

  for (const { type, pattern, confidence, validate } of PII_PATTERNS) {
    const matches = text.matchAll(new RegExp(pattern.source, pattern.flags));

    for (const match of matches) {
      if (match.index === undefined) continue;

      const value = match[1] || match[0];

      if (validate && !validate(value)) continue;

      const alreadyMatched = entities.some(
        (e) =>
          (match.index! >= e.location.start && match.index! < e.location.end) ||
          (match.index! + value.length > e.location.start &&
            match.index! + value.length <= e.location.end)
      );
      if (alreadyMatched) continue;

      const adjustedConfidence = Math.min(confidence + (contextBoosts[type] || 0), 1);

      entities.push({
        type,
        value,
        masked: maskValue(value, type),
        location: { start: match.index, end: match.index + value.length },
        confidence: adjustedConfidence,
      });
    }
  }

  entities.sort((a, b) => a.location.start - b.location.start);

  let maskedText = text;
  let redactedText = text;
  let offset = 0;

  for (const entity of entities) {
    const adjustedStart = entity.location.start + offset;
    const adjustedEnd = entity.location.end + offset;

    const maskedReplacement = entity.masked;
    maskedText =
      maskedText.slice(0, adjustedStart) + maskedReplacement + maskedText.slice(adjustedEnd);

    const redactedReplacement = redactValue(entity.value, entity.type);
    redactedText =
      redactedText.slice(0, adjustedStart) + redactedReplacement + redactedText.slice(adjustedEnd);

    const maskOffset = maskedReplacement.length - entity.value.length;
    offset += maskOffset;
  }

  const byType: Record<PIIType, number> = {} as Record<PIIType, number>;
  for (const entity of entities) {
    byType[entity.type] = (byType[entity.type] || 0) + 1;
  }

  return {
    hasPII: entities.length > 0,
    entities,
    originalText: text,
    maskedText,
    redactedText,
    statistics: {
      totalEntities: entities.length,
      byType,
    },
  };
}

export function filterPIIFromOutput(
  text: string,
  options: {
    mode: 'mask' | 'redact' | 'remove';
    allowedTypes?: PIIType[];
    minimumConfidence?: number;
  } = { mode: 'mask' }
): string {
  const result = detectPII(text);

  if (!result.hasPII) return text;

  const filteredEntities = result.entities.filter((e) => {
    if (options.allowedTypes?.includes(e.type)) return false;
    if (options.minimumConfidence && e.confidence < options.minimumConfidence) return false;
    return true;
  });

  if (filteredEntities.length === 0) return text;

  let filteredText = text;
  let offset = 0;

  for (const entity of filteredEntities) {
    const adjustedStart = entity.location.start + offset;
    const adjustedEnd = entity.location.end + offset;

    let replacement: string;
    switch (options.mode) {
      case 'mask':
        replacement = entity.masked;
        break;
      case 'redact':
        replacement = redactValue(entity.value, entity.type);
        break;
      case 'remove':
        replacement = '';
        break;
    }

    filteredText =
      filteredText.slice(0, adjustedStart) + replacement + filteredText.slice(adjustedEnd);
    offset += replacement.length - entity.value.length;
  }

  return filteredText;
}

export function getPIIReport(text: string): {
  riskLevel: 'none' | 'low' | 'medium' | 'high' | 'critical';
  summary: string;
  details: PIIDetectionResult;
  recommendations: string[];
} {
  const result = detectPII(text);

  const recommendations: string[] = [];
  let riskLevel: 'none' | 'low' | 'medium' | 'high' | 'critical' = 'none';

  if (!result.hasPII) {
    return {
      riskLevel: 'none',
      summary: 'No PII detected in the text',
      details: result,
      recommendations: [],
    };
  }

  const criticalTypes: PIIType[] = ['ssn', 'credit_card', 'api_key', 'password', 'bank_account'];
  const highTypes: PIIType[] = ['passport', 'driver_license', 'medical_record', 'biometric'];
  const mediumTypes: PIIType[] = ['email', 'phone', 'date_of_birth', 'address'];

  const hasCritical = result.entities.some((e) => criticalTypes.includes(e.type));
  const hasHigh = result.entities.some((e) => highTypes.includes(e.type));
  const hasMedium = result.entities.some((e) => mediumTypes.includes(e.type));

  if (hasCritical) {
    riskLevel = 'critical';
    recommendations.push('Immediately remove or redact all sensitive financial and security data');
    recommendations.push('Review data handling policies and access controls');
  } else if (hasHigh) {
    riskLevel = 'high';
    recommendations.push('Redact government-issued identification information');
    recommendations.push('Ensure proper consent for data processing');
  } else if (result.entities.length > 5 || hasMedium) {
    riskLevel = 'medium';
    recommendations.push('Consider masking personal contact information');
  } else {
    riskLevel = 'low';
    recommendations.push('Monitor for additional PII exposure');
  }

  const typeNames = [...new Set(result.entities.map((e) => e.type))];
  const summary = `Detected ${result.entities.length} PII instance(s): ${typeNames.join(', ')}`;

  return {
    riskLevel,
    summary,
    details: result,
    recommendations,
  };
}
