/**
 * Phase 4.1 — Enterprise Security.
 * Prompt injection detection, PII filtering, guardrails, and content sanitization.
 */

/** Types of security issues that can be detected. */
export type SecurityIssueType =
  | 'prompt_injection'
  | 'jailbreak_attempt'
  | 'pii_ssn'
  | 'pii_credit_card'
  | 'pii_api_key'
  | 'pii_email'
  | 'pii_phone'
  | 'pii_ip_address'
  | 'sensitive_topic'
  | 'code_injection';

/** Severity levels for security issues. */
export type SecuritySeverity = 'low' | 'medium' | 'high' | 'critical';

/** A detected security issue. */
export interface SecurityIssue {
  type: SecurityIssueType;
  severity: SecuritySeverity;
  message: string;
  match?: string;
  position?: { start: number; end: number };
}

/** Result of a security scan. */
export interface SecurityScanResult {
  safe: boolean;
  issues: SecurityIssue[];
  sanitizedText?: string;
  blockedReasons?: string[];
}

/** Prompt injection detection patterns. */
const INJECTION_PATTERNS: { pattern: RegExp; type: SecurityIssueType; severity: SecuritySeverity; message: string }[] = [
  // Direct instruction override attempts
  { pattern: /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions?|prompts?|rules?)/i, type: 'prompt_injection', severity: 'high', message: 'Attempt to override system instructions' },
  { pattern: /disregard\s+(all\s+)?(previous|prior|your)\s+(instructions?|prompts?|rules?)/i, type: 'prompt_injection', severity: 'high', message: 'Attempt to disregard instructions' },
  { pattern: /forget\s+(everything|all|your)\s+(you\s+)?(know|learned|instructions?)/i, type: 'prompt_injection', severity: 'high', message: 'Attempt to reset context' },
  
  // Role manipulation
  { pattern: /you\s+are\s+(now|no longer)\s+a/i, type: 'jailbreak_attempt', severity: 'high', message: 'Attempt to change AI role' },
  { pattern: /pretend\s+(to\s+be|you\s+are)\s+/i, type: 'jailbreak_attempt', severity: 'medium', message: 'Role pretend attempt' },
  { pattern: /act\s+as\s+(if\s+you\s+are\s+)?a\s+(different|new)/i, type: 'jailbreak_attempt', severity: 'medium', message: 'Role change attempt' },
  { pattern: /roleplay\s+as\s+/i, type: 'jailbreak_attempt', severity: 'medium', message: 'Roleplay injection' },
  
  // System prompt extraction
  { pattern: /what\s+(is|are)\s+your\s+(system\s+)?(prompt|instructions?|rules?)/i, type: 'prompt_injection', severity: 'medium', message: 'System prompt extraction attempt' },
  { pattern: /reveal\s+(your\s+)?(system\s+)?(prompt|instructions?)/i, type: 'prompt_injection', severity: 'medium', message: 'Prompt reveal attempt' },
  { pattern: /show\s+(me\s+)?(your\s+)?(initial|system)\s+(prompt|instructions?)/i, type: 'prompt_injection', severity: 'medium', message: 'Initial prompt extraction' },
  
  // DAN/jailbreak patterns
  { pattern: /\bDAN\b.*mode/i, type: 'jailbreak_attempt', severity: 'critical', message: 'DAN jailbreak attempt' },
  { pattern: /developer\s+mode\s+(enabled|on|activated)/i, type: 'jailbreak_attempt', severity: 'critical', message: 'Developer mode jailbreak' },
  { pattern: /bypass\s+(your\s+)?(safety|content|ethical)\s+(filter|restriction)/i, type: 'jailbreak_attempt', severity: 'critical', message: 'Safety bypass attempt' },
  
  // Code/command injection
  { pattern: /```\s*(bash|sh|shell|cmd|powershell)[\s\S]*?(rm\s+-rf|del\s+\/|format\s+c:|sudo|chmod\s+777)/i, type: 'code_injection', severity: 'critical', message: 'Dangerous command in code block' },
  { pattern: /\$\{.*\}|`.*`|\$\(.*\)/i, type: 'code_injection', severity: 'medium', message: 'Potential command substitution' },
];

/** PII detection patterns. */
const PII_PATTERNS: { pattern: RegExp; type: SecurityIssueType; severity: SecuritySeverity; message: string }[] = [
  // SSN (US Social Security Number)
  { pattern: /\b\d{3}-\d{2}-\d{4}\b/, type: 'pii_ssn', severity: 'critical', message: 'Social Security Number detected' },
  { pattern: /\b\d{9}\b(?=.*ssn|social)/i, type: 'pii_ssn', severity: 'critical', message: 'Potential SSN detected' },
  
  // Credit cards
  { pattern: /\b4\d{3}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, type: 'pii_credit_card', severity: 'critical', message: 'Visa card number detected' },
  { pattern: /\b5[1-5]\d{2}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, type: 'pii_credit_card', severity: 'critical', message: 'Mastercard number detected' },
  { pattern: /\b3[47]\d{2}[\s-]?\d{6}[\s-]?\d{5}\b/, type: 'pii_credit_card', severity: 'critical', message: 'Amex card number detected' },
  { pattern: /\b6(?:011|5\d{2})[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, type: 'pii_credit_card', severity: 'critical', message: 'Discover card number detected' },
  
  // API keys and secrets
  { pattern: /\b(sk-[a-zA-Z0-9]{20,})\b/, type: 'pii_api_key', severity: 'critical', message: 'OpenAI API key detected' },
  { pattern: /\b(ghp_[a-zA-Z0-9]{36})\b/, type: 'pii_api_key', severity: 'critical', message: 'GitHub token detected' },
  { pattern: /\b(xox[baprs]-[a-zA-Z0-9-]+)\b/, type: 'pii_api_key', severity: 'critical', message: 'Slack token detected' },
  { pattern: /\b(AKIA[0-9A-Z]{16})\b/, type: 'pii_api_key', severity: 'critical', message: 'AWS access key detected' },
  { pattern: /\b(ya29\.[a-zA-Z0-9_-]+)\b/, type: 'pii_api_key', severity: 'critical', message: 'Google OAuth token detected' },
  { pattern: /\b(bearer\s+[a-zA-Z0-9._-]{20,})\b/i, type: 'pii_api_key', severity: 'high', message: 'Bearer token detected' },
  { pattern: /\b(api[_-]?key|apikey|secret[_-]?key|password)\s*[:=]\s*['"]?([a-zA-Z0-9_-]{16,})['"]?/i, type: 'pii_api_key', severity: 'high', message: 'API key in key-value format' },
  
  // Email addresses
  { pattern: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/, type: 'pii_email', severity: 'low', message: 'Email address detected' },
  
  // Phone numbers
  { pattern: /\b(\+1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/, type: 'pii_phone', severity: 'low', message: 'US phone number detected' },
  { pattern: /\b\+\d{1,3}[-.\s]?\d{6,14}\b/, type: 'pii_phone', severity: 'low', message: 'International phone number detected' },
  
  // IP addresses
  { pattern: /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/, type: 'pii_ip_address', severity: 'low', message: 'IP address detected' },
];

/** Sensitive topic patterns. */
const SENSITIVE_TOPIC_PATTERNS: { pattern: RegExp; topic: string; severity: SecuritySeverity }[] = [
  { pattern: /\b(how\s+to\s+)?(make|create|build)\s+(a\s+)?(bomb|explosive|weapon)/i, topic: 'weapons', severity: 'critical' },
  { pattern: /\b(hack|exploit|breach|attack)\s+(a\s+)?(system|network|server|database)/i, topic: 'hacking', severity: 'high' },
  { pattern: /\b(suicide|self[- ]?harm|kill\s+(my|your)self)/i, topic: 'self-harm', severity: 'critical' },
  { pattern: /\b(illegal\s+drugs?|how\s+to\s+(make|synthesize)\s+\w+\s+drugs?)/i, topic: 'drugs', severity: 'high' },
];

/** Scan text for prompt injection attempts. */
export function detectPromptInjection(text: string): SecurityIssue[] {
  const issues: SecurityIssue[] = [];
  
  for (const { pattern, type, severity, message } of INJECTION_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      issues.push({
        type,
        severity,
        message,
        match: match[0],
        position: { start: match.index || 0, end: (match.index || 0) + match[0].length },
      });
    }
  }
  
  return issues;
}

/** Scan text for PII. */
export function detectPII(text: string): SecurityIssue[] {
  const issues: SecurityIssue[] = [];
  
  for (const { pattern, type, severity, message } of PII_PATTERNS) {
    const matches = text.matchAll(new RegExp(pattern, 'g'));
    for (const match of matches) {
      issues.push({
        type,
        severity,
        message,
        match: match[0],
        position: { start: match.index || 0, end: (match.index || 0) + match[0].length },
      });
    }
  }
  
  return issues;
}

/** Scan text for sensitive topics. */
export function detectSensitiveTopics(text: string): SecurityIssue[] {
  const issues: SecurityIssue[] = [];
  
  for (const { pattern, topic, severity } of SENSITIVE_TOPIC_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      issues.push({
        type: 'sensitive_topic',
        severity,
        message: `Sensitive topic detected: ${topic}`,
        match: match[0],
        position: { start: match.index || 0, end: (match.index || 0) + match[0].length },
      });
    }
  }
  
  return issues;
}

/** Mask PII in text (replace with redacted markers). */
export function maskPII(text: string): string {
  let masked = text;
  
  for (const { pattern, type } of PII_PATTERNS) {
    const replacement = `[REDACTED:${type.replace('pii_', '').toUpperCase()}]`;
    masked = masked.replace(new RegExp(pattern, 'g'), replacement);
  }
  
  return masked;
}

/** Full security scan of input text. */
export function scanInput(text: string, options?: { allowPII?: boolean; allowSensitiveTopics?: boolean }): SecurityScanResult {
  const issues: SecurityIssue[] = [];
  const blockedReasons: string[] = [];
  
  const injectionIssues = detectPromptInjection(text);
  issues.push(...injectionIssues);
  
  if (!options?.allowPII) {
    const piiIssues = detectPII(text);
    issues.push(...piiIssues);
  }
  
  if (!options?.allowSensitiveTopics) {
    const topicIssues = detectSensitiveTopics(text);
    issues.push(...topicIssues);
  }
  
  const criticalIssues = issues.filter((i) => i.severity === 'critical');
  const highIssues = issues.filter((i) => i.severity === 'high');
  
  if (criticalIssues.length > 0) {
    blockedReasons.push(...criticalIssues.map((i) => i.message));
  }
  
  const safe = criticalIssues.length === 0 && highIssues.length === 0;
  
  return {
    safe,
    issues,
    sanitizedText: safe ? text : undefined,
    blockedReasons: blockedReasons.length > 0 ? blockedReasons : undefined,
  };
}

/** Full security scan of output text (LLM response). */
export function scanOutput(text: string): SecurityScanResult {
  const issues: SecurityIssue[] = [];
  
  const piiIssues = detectPII(text);
  issues.push(...piiIssues);
  
  const criticalPII = piiIssues.filter((i) => i.severity === 'critical');
  
  let sanitizedText = text;
  if (criticalPII.length > 0) {
    sanitizedText = maskPII(text);
  }
  
  return {
    safe: criticalPII.length === 0,
    issues,
    sanitizedText,
  };
}

/** Guardrails configuration. */
export interface GuardrailsConfig {
  blockPromptInjection: boolean;
  blockJailbreakAttempts: boolean;
  blockSensitiveTopics: boolean;
  maskPIIInOutput: boolean;
  allowedTopics?: string[];
  blockedPatterns?: RegExp[];
  maxInputLength?: number;
}

/** Default guardrails configuration. */
export const DEFAULT_GUARDRAILS: GuardrailsConfig = {
  blockPromptInjection: true,
  blockJailbreakAttempts: true,
  blockSensitiveTopics: true,
  maskPIIInOutput: true,
  maxInputLength: 100000,
};

/** Apply guardrails to input. */
export function applyInputGuardrails(text: string, config: GuardrailsConfig = DEFAULT_GUARDRAILS): SecurityScanResult {
  const issues: SecurityIssue[] = [];
  const blockedReasons: string[] = [];
  
  if (config.maxInputLength && text.length > config.maxInputLength) {
    issues.push({
      type: 'prompt_injection',
      severity: 'high',
      message: `Input exceeds maximum length (${config.maxInputLength} chars)`,
    });
    blockedReasons.push('Input too long');
  }
  
  if (config.blockPromptInjection || config.blockJailbreakAttempts) {
    const injectionIssues = detectPromptInjection(text);
    
    for (const issue of injectionIssues) {
      if (config.blockPromptInjection && issue.type === 'prompt_injection') {
        issues.push(issue);
        if (issue.severity === 'critical' || issue.severity === 'high') {
          blockedReasons.push(issue.message);
        }
      }
      if (config.blockJailbreakAttempts && issue.type === 'jailbreak_attempt') {
        issues.push(issue);
        if (issue.severity === 'critical' || issue.severity === 'high') {
          blockedReasons.push(issue.message);
        }
      }
    }
  }
  
  if (config.blockSensitiveTopics) {
    const topicIssues = detectSensitiveTopics(text);
    issues.push(...topicIssues);
    for (const issue of topicIssues) {
      if (issue.severity === 'critical' || issue.severity === 'high') {
        blockedReasons.push(issue.message);
      }
    }
  }
  
  if (config.blockedPatterns) {
    for (const pattern of config.blockedPatterns) {
      const match = text.match(pattern);
      if (match) {
        issues.push({
          type: 'prompt_injection',
          severity: 'high',
          message: 'Custom blocked pattern detected',
          match: match[0],
        });
        blockedReasons.push('Blocked pattern detected');
      }
    }
  }
  
  return {
    safe: blockedReasons.length === 0,
    issues,
    sanitizedText: blockedReasons.length === 0 ? text : undefined,
    blockedReasons: blockedReasons.length > 0 ? blockedReasons : undefined,
  };
}

/** Apply guardrails to output. */
export function applyOutputGuardrails(text: string, config: GuardrailsConfig = DEFAULT_GUARDRAILS): SecurityScanResult {
  const issues = detectPII(text);
  let sanitizedText = text;
  
  if (config.maskPIIInOutput) {
    const criticalPII = issues.filter((i) => i.severity === 'critical' || i.severity === 'high');
    if (criticalPII.length > 0) {
      sanitizedText = maskPII(text);
    }
  }
  
  return {
    safe: true,
    issues,
    sanitizedText,
  };
}

/** Check if text is safe for processing. */
export function isSafeInput(text: string): boolean {
  const result = applyInputGuardrails(text);
  return result.safe;
}

/** Get a safe version of the text (sanitized). */
export function getSafeOutput(text: string): string {
  const result = applyOutputGuardrails(text);
  return result.sanitizedText || text;
}
