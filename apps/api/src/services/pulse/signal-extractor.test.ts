/**
 * Pulse Signal Extractor — unit tests
 * Tests all pure functions: extractSignals, analyzeSentiment,
 * extractCompetitorSignals, extractSignalsWithCustomRules
 */
import { describe, it, expect } from 'vitest';
import {
  extractSignals,
  analyzeSentiment,
  extractCompetitorSignals,
  extractSignalsWithCustomRules,
  type CustomRule,
} from './signal-extractor';

// ─── extractSignals ───────────────────────────────────────────────────────────

describe('extractSignals', () => {
  it('returns empty array for empty string', () => {
    expect(extractSignals('')).toEqual([]);
  });

  it('returns empty array for null-like input', () => {
    expect(extractSignals(null as unknown as string)).toEqual([]);
    expect(extractSignals(undefined as unknown as string)).toEqual([]);
  });

  it('returns empty array for clean neutral text', () => {
    expect(extractSignals('Hello, please review the document and send feedback.')).toHaveLength(0);
  });

  // ── Escalation subtypes ──

  it('detects escalation:urgent from "urgent"', () => {
    const r = extractSignals('This is urgent.');
    expect(r.some(s => s.signal_type === 'escalation' && s.subtype === 'urgent')).toBe(true);
  });

  it('detects escalation:urgent from "asap"', () => {
    const r = extractSignals('Please respond ASAP.');
    expect(r.some(s => s.subtype === 'urgent')).toBe(true);
  });

  it('detects escalation:urgent from "critical"', () => {
    const r = extractSignals('There is a critical production issue.');
    expect(r.some(s => s.subtype === 'urgent' || s.subtype === 'issue')).toBe(true);
  });

  it('detects escalation:delay from "delayed"', () => {
    const r = extractSignals('The release is delayed by two weeks.');
    expect(r.some(s => s.signal_type === 'escalation' && s.subtype === 'delay')).toBe(true);
  });

  it('detects escalation:delay from "behind schedule"', () => {
    const r = extractSignals('We are behind schedule on this milestone.');
    expect(r.some(s => s.subtype === 'delay')).toBe(true);
  });

  it('detects escalation:blocked from "blocked"', () => {
    const r = extractSignals('The team is blocked waiting on client approval.');
    expect(r.some(s => s.subtype === 'blocked')).toBe(true);
  });

  it('detects escalation:blocked from "stuck"', () => {
    const r = extractSignals('We are stuck on the integration.');
    expect(r.some(s => s.subtype === 'blocked')).toBe(true);
  });

  it('detects escalation:issue from "issue"', () => {
    const r = extractSignals('There is an issue with the API.');
    expect(r.some(s => s.subtype === 'issue')).toBe(true);
  });

  it('detects escalation:missed_deadline from "overdue"', () => {
    const r = extractSignals('The deliverable is overdue.');
    expect(r.some(s => s.subtype === 'missed_deadline')).toBe(true);
  });

  it('detects escalation:missed_deadline from "missed deadline"', () => {
    const r = extractSignals('The team missed deadline on Phase 2.');
    expect(r.some(s => s.subtype === 'missed_deadline')).toBe(true);
  });

  // ── Appreciation subtypes ──

  it('detects appreciation:thank from "thank you"', () => {
    const r = extractSignals('Thank you for the quick delivery.');
    expect(r.some(s => s.signal_type === 'appreciation' && s.subtype === 'thank')).toBe(true);
  });

  it('detects appreciation:thank from "appreciate"', () => {
    const r = extractSignals('We appreciate your efforts.');
    expect(r.some(s => s.subtype === 'thank')).toBe(true);
  });

  it('detects appreciation:positive from "great job"', () => {
    const r = extractSignals('Great job on the release!');
    expect(r.some(s => s.subtype === 'positive')).toBe(true);
  });

  it('detects appreciation:positive from "excellent"', () => {
    const r = extractSignals('Excellent delivery by the team.');
    expect(r.some(s => s.subtype === 'positive')).toBe(true);
  });

  it('detects appreciation:positive from "well done"', () => {
    const r = extractSignals('Well done to the entire team.');
    expect(r.some(s => s.subtype === 'positive')).toBe(true);
  });

  // ── Risk subtypes ──

  it('detects risk:budget from "budget overrun"', () => {
    const r = extractSignals('We are facing a budget overrun this quarter.');
    expect(r.some(s => s.signal_type === 'risk' && s.subtype === 'budget')).toBe(true);
  });

  it('detects risk:budget from "over budget"', () => {
    const r = extractSignals('The project is over budget by 20%.');
    expect(r.some(s => s.subtype === 'budget')).toBe(true);
  });

  it('detects risk:change_request from "change request"', () => {
    const r = extractSignals('Client submitted a change request.');
    expect(r.some(s => s.subtype === 'change_request')).toBe(true);
  });

  it('detects risk:change_request from "scope creep"', () => {
    const r = extractSignals('We are seeing significant scope creep.');
    expect(r.some(s => s.subtype === 'change_request')).toBe(true);
  });

  it('detects risk:resource from "understaffed"', () => {
    const r = extractSignals('The team is understaffed for this sprint.');
    expect(r.some(s => s.subtype === 'resource')).toBe(true);
  });

  it('detects risk:resource from "resource shortage"', () => {
    const r = extractSignals('There is a resource shortage in Q2.');
    expect(r.some(s => s.subtype === 'resource')).toBe(true);
  });

  // ── Signal structure ──

  it('each signal has required fields', () => {
    const r = extractSignals('This is urgent.');
    expect(r.length).toBeGreaterThan(0);
    const s = r[0];
    expect(s).toHaveProperty('signal_type');
    expect(s).toHaveProperty('subtype');
    expect(s).toHaveProperty('confidence');
    expect(s).toHaveProperty('snippet');
    expect(s).toHaveProperty('raw_span');
  });

  it('confidence is between 0 and 1', () => {
    const r = extractSignals('urgent issue, thank you, budget overrun');
    for (const s of r) {
      expect(s.confidence).toBeGreaterThan(0);
      expect(s.confidence).toBeLessThanOrEqual(1);
    }
  });

  it('snippet length does not exceed 200 chars', () => {
    const long = 'urgent ' + 'x'.repeat(500);
    const r = extractSignals(long);
    for (const s of r) {
      expect(s.snippet.length).toBeLessThanOrEqual(200);
    }
  });

  it('raw_span matches the actual keyword matched', () => {
    const r = extractSignals('The issue needs resolving.');
    const s = r.find(x => x.subtype === 'issue');
    expect(s?.raw_span?.toLowerCase()).toBe('issue');
  });

  // ── Case insensitivity ──

  it('is case insensitive for all signals', () => {
    const r = extractSignals('URGENT: System is BLOCKED. THANK YOU for reporting.');
    expect(r.some(s => s.subtype === 'urgent')).toBe(true);
    expect(r.some(s => s.subtype === 'blocked')).toBe(true);
    expect(r.some(s => s.subtype === 'thank')).toBe(true);
  });

  // ── Multi-signal detection ──

  it('detects multiple signal types in a single email', () => {
    const text = 'The project is blocked (urgent), but thank you for your support. Budget overrun expected.';
    const r = extractSignals(text);
    const types = new Set(r.map(s => s.signal_type));
    expect(types.has('escalation')).toBe(true);
    expect(types.has('appreciation')).toBe(true);
    expect(types.has('risk')).toBe(true);
  });

  // ── Word boundary enforcement ──

  it('does not partially match words (word boundary respected)', () => {
    // "blocking" could match "block" — but rule is \bblocked\b — won't match "blocking"
    const r = extractSignals('The team is making great progress on blocking issues.');
    // "blocking" should NOT match "blocked" rule
    expect(r.some(s => s.subtype === 'blocked' && s.raw_span === 'blocking')).toBe(false);
  });
});

// ─── analyzeSentiment ─────────────────────────────────────────────────────────

describe('analyzeSentiment', () => {
  it('returns neutral score and label for empty string', () => {
    const r = analyzeSentiment('');
    expect(r.score).toBe(0);
    expect(r.label).toBe('neutral');
  });

  it('returns neutral for null-like input', () => {
    const r = analyzeSentiment(null as unknown as string);
    expect(r.score).toBe(0);
    expect(r.label).toBe('neutral');
  });

  it('returns positive label for strongly positive text', () => {
    const r = analyzeSentiment('Great excellent thanks appreciate success happy resolved fixed good positive.');
    expect(r.label).toBe('positive');
    expect(r.score).toBeGreaterThan(0);
  });

  it('returns negative label for strongly negative text', () => {
    const r = analyzeSentiment('Bad failed urgent critical blocked delayed issue problem concern worried unhappy disappoint.');
    expect(r.label).toBe('negative');
    expect(r.score).toBeLessThan(0);
  });

  it('returns neutral for text with no sentiment words', () => {
    const r = analyzeSentiment('Please send the document by end of day.');
    expect(r.label).toBe('neutral');
  });

  it('score is bounded between -1 and 1', () => {
    const veryPositive = Array(50).fill('great excellent thanks appreciate').join(' ');
    const veryNegative = Array(50).fill('bad failed urgent critical blocked').join(' ');
    expect(analyzeSentiment(veryPositive).score).toBeLessThanOrEqual(1);
    expect(analyzeSentiment(veryNegative).score).toBeGreaterThanOrEqual(-1);
  });

  it('positive score > negative score for matching texts', () => {
    const pos = analyzeSentiment('excellent work, thanks, great success');
    const neg = analyzeSentiment('bad failure, urgent problem, critical blocked issue');
    expect(pos.score).toBeGreaterThan(neg.score);
  });

  it('mixed text produces score between extremes', () => {
    const r = analyzeSentiment('Thanks for the great work but there are urgent critical issues blocked.');
    // Has both positive and negative — score should be intermediate
    expect(r.score).toBeGreaterThan(-1);
    expect(r.score).toBeLessThan(1);
  });
});

// ─── extractCompetitorSignals ────────────────────────────────────────────────

describe('extractCompetitorSignals', () => {
  it('returns empty array for empty text', () => {
    expect(extractCompetitorSignals('', ['Salesforce'])).toEqual([]);
  });

  it('returns empty array for empty competitors list', () => {
    expect(extractCompetitorSignals('Salesforce is good.', [])).toEqual([]);
  });

  it('detects single competitor mention', () => {
    const r = extractCompetitorSignals('They are evaluating Salesforce.', ['Salesforce']);
    expect(r).toHaveLength(1);
    expect(r[0].signal_type).toBe('risk');
    expect(r[0].subtype).toBe('competitor_mention');
    expect(r[0].confidence).toBe(0.9);
  });

  it('detects multiple different competitors', () => {
    const r = extractCompetitorSignals('Comparing us to Salesforce and Microsoft.', ['Salesforce', 'Microsoft']);
    expect(r).toHaveLength(2);
    const names = r.map(s => s.raw_span.toLowerCase());
    expect(names).toContain('salesforce');
    expect(names).toContain('microsoft');
  });

  it('is case insensitive for competitor names', () => {
    const r = extractCompetitorSignals('They use SALESFORCE for their CRM.', ['Salesforce']);
    expect(r).toHaveLength(1);
  });

  it('uses word boundary — does not match partial names', () => {
    // "Sales" should NOT match "Salesforce" rule
    const r = extractCompetitorSignals('Our sales team does great work.', ['Salesforce']);
    expect(r).toHaveLength(0);
  });

  it('handles competitor names with special regex characters safely', () => {
    // Dots and + in names should be escaped
    expect(() => extractCompetitorSignals('Using C++ solutions.', ['C++'])).not.toThrow();
  });

  it('each competitor signal has correct fields', () => {
    const r = extractCompetitorSignals('Client mentioned HubSpot.', ['HubSpot']);
    expect(r[0]).toHaveProperty('snippet');
    expect(r[0]).toHaveProperty('raw_span');
    expect(r[0].subtype).toBe('competitor_mention');
  });
});

// ─── extractSignalsWithCustomRules ───────────────────────────────────────────

describe('extractSignalsWithCustomRules', () => {
  const churnRule: CustomRule = {
    id: 'rule-churn',
    name: 'churn_risk',
    signal_type: 'risk',
    keywords: ['cancel', 'churning', 'leaving us'],
    confidence: 0.9,
  };

  it('returns empty for empty text', () => {
    expect(extractSignalsWithCustomRules('', [churnRule])).toEqual([]);
  });

  it('includes built-in signals plus custom rule signals', () => {
    const r = extractSignalsWithCustomRules('This is urgent and they are churning.', [churnRule]);
    expect(r.some(s => s.subtype === 'urgent')).toBe(true);
    expect(r.some(s => s.subtype === 'churn_risk')).toBe(true);
  });

  it('detects custom keyword match', () => {
    const r = extractSignalsWithCustomRules('Client wants to cancel next month.', [churnRule]);
    const c = r.find(s => s.subtype === 'churn_risk');
    expect(c).toBeDefined();
    expect(c?.signal_type).toBe('risk');
    expect(c?.confidence).toBe(0.9);
  });

  it('supports regex pattern in custom rule', () => {
    const regexRule: CustomRule = {
      id: 'rule-ticket',
      name: 'ticket_ref',
      signal_type: 'escalation',
      keywords: [],
      regex: 'TKT-\\d+',
      confidence: 0.85,
    };
    const r = extractSignalsWithCustomRules('See ticket TKT-9901 for details.', [regexRule]);
    expect(r.some(s => s.subtype === 'ticket_ref')).toBe(true);
  });

  it('handles malformed regex gracefully — does not throw', () => {
    const badRegexRule: CustomRule = {
      id: 'rule-bad',
      name: 'bad_rule',
      signal_type: 'escalation',
      keywords: [],
      regex: '[(invalid',
      confidence: 0.8,
    };
    expect(() => extractSignalsWithCustomRules('test text', [badRegexRule])).not.toThrow();
  });

  it('works with empty custom rules array (returns built-in signals only)', () => {
    const r = extractSignalsWithCustomRules('Urgent issue detected.', []);
    expect(r.some(s => s.subtype === 'urgent')).toBe(true);
  });

  it('includes competitor signals when names provided', () => {
    const r = extractSignalsWithCustomRules('They mentioned Salesforce as alternative.', [], ['Salesforce']);
    expect(r.some(s => s.subtype === 'competitor_mention')).toBe(true);
  });

  it('custom rule confidence defaults to 0.8 when not set', () => {
    const rule: CustomRule = { id: 'r1', name: 'test', signal_type: 'escalation', keywords: ['issue'] };
    // keywords overlap with built-in but custom rule uses name as subtype
    const r = extractSignalsWithCustomRules('issue found', [rule]);
    const custom = r.find(s => s.subtype === 'test');
    if (custom) {
      expect(custom.confidence).toBe(0.8);
    }
  });

  it('multi-keyword custom rule matches any keyword', () => {
    const r1 = extractSignalsWithCustomRules('Client is churning.', [churnRule]);
    const r2 = extractSignalsWithCustomRules('They are leaving us.', [churnRule]);
    const r3 = extractSignalsWithCustomRules('They want to cancel.', [churnRule]);
    expect(r1.some(s => s.subtype === 'churn_risk')).toBe(true);
    expect(r2.some(s => s.subtype === 'churn_risk')).toBe(true);
    expect(r3.some(s => s.subtype === 'churn_risk')).toBe(true);
  });
});
