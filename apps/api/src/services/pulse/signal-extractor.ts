/**
 * Pulse Signal Extractor — rule-based extraction of escalation, appreciation, risk.
 *
 * Architecture notes:
 * - Emails are split into sections (greeting / body / closing) before scanning.
 *   Appreciation signals found ONLY in the closing section are suppressed because
 *   "Thank you" / "Best regards" are social conventions, not genuine satisfaction signals.
 * - Co-occurrence rule: if an email contains escalation signals, its appreciation
 *   signals are marked `closing_only = true` and excluded from the health score.
 *   This prevents a single escalation email with a polite closing from appearing
 *   healthier than it is.
 */
export interface ExtractedSignal {
  signal_type: 'escalation' | 'appreciation' | 'risk';
  subtype: string;
  confidence: number;
  snippet: string;
  raw_span: string;
  /** true when appreciation was found only in the email closing — excluded from health score */
  closing_only?: boolean;
}

/**
 * Split an email body into three logical sections.
 * - greeting: first 1–2 non-blank lines (Hi, Dear, Hello…)
 * - body:     the substantive content
 * - closing:  last 3 non-blank lines (Thanks, Regards, Best…)
 */
export function parseEmailSections(text: string): { greeting: string; body: string; closing: string } {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length <= 3) return { greeting: '', body: text, closing: '' };

  // Greeting: first line if it matches a salutation pattern
  const greetingPat = /^(hi|hello|dear|hey|good morning|good afternoon|greetings)/i;
  const greetingLines = lines[0] && greetingPat.test(lines[0]) ? 1 : 0;

  // Closing: last 3 lines
  const closingLines = Math.min(3, lines.length - greetingLines - 1);
  const closingStart = lines.length - closingLines;

  return {
    greeting: lines.slice(0, greetingLines).join('\n'),
    body:     lines.slice(greetingLines, closingStart).join('\n'),
    closing:  lines.slice(closingStart).join('\n'),
  };
}

export interface SentimentResult {
  score: number;
  label: 'positive' | 'neutral' | 'negative';
}

const SIGNAL_RULES: Array<{
  signal_type: 'escalation' | 'appreciation' | 'risk';
  subtype: string;
  keywords: RegExp[];
  confidence: number;
}> = [
  { signal_type: 'escalation', subtype: 'urgent', keywords: [/\burgent\b/i, /\basap\b/i, /\bcritical\b/i, /\bimmediate\b/i, /\bpressing\b/i], confidence: 0.9 },
  { signal_type: 'escalation', subtype: 'delay', keywords: [/\bdelayed\b/i, /\bbehind schedule\b/i, /\bslipping\b/i, /\bdelay\b/i, /\blate\b/i], confidence: 0.85 },
  { signal_type: 'escalation', subtype: 'blocked', keywords: [/\bblocked\b/i, /\bdependency\b/i, /\bwaiting on\b/i, /\bstuck\b/i, /\bimpasse\b/i], confidence: 0.9 },
  { signal_type: 'escalation', subtype: 'issue', keywords: [/\bissue\b/i, /\bproblem\b/i, /\bconcern\b/i, /\bincident\b/i, /\boutage\b/i], confidence: 0.85 },
  { signal_type: 'escalation', subtype: 'missed_deadline', keywords: [/\bmissed deadline\b/i, /\boverdue\b/i, /\bdeadline passed\b/i, /\bfailed to deliver\b/i], confidence: 0.9 },
  { signal_type: 'appreciation', subtype: 'thank', keywords: [/\bthank you\b/i, /\bthanks\b/i, /\bappreciate\b/i, /\bgrateful\b/i, /\bthank\b/i], confidence: 0.95 },
  { signal_type: 'appreciation', subtype: 'positive', keywords: [/\bgreat job\b/i, /\bexcellent\b/i, /\bwell done\b/i, /\boutstanding\b/i, /\bfantastic\b/i, /\bgreat work\b/i, /\bgood work\b/i, /\bimpressive\b/i], confidence: 0.9 },
  { signal_type: 'appreciation', subtype: 'congratulations', keywords: [/\bcongratulations\b/i, /\bcongrats\b/i, /\bcongratulate\b/i, /\bkudos\b/i, /\bwell deserved\b/i, /\bpride\b/i], confidence: 0.95 },
  { signal_type: 'appreciation', subtype: 'milestone', keywords: [/\bmilestone\b/i, /\bsuccessful deployment\b/i, /\bsuccessful launch\b/i, /\bsuccessful delivery\b/i, /\bgo.?live\b/i, /\bsuccessfully deployed\b/i, /\bsuccessfully delivered\b/i], confidence: 0.9 },
  { signal_type: 'risk', subtype: 'budget', keywords: [/\bbudget overrun\b/i, /\bcost overrun\b/i, /\bover budget\b/i, /\bbudget concern\b/i], confidence: 0.9 },
  { signal_type: 'risk', subtype: 'change_request', keywords: [/\bchange request\b/i, /\bscope change\b/i, /\bscope creep\b/i, /\badditional scope\b/i], confidence: 0.85 },
  { signal_type: 'risk', subtype: 'resource', keywords: [/\bresource shortage\b/i, /\bstaffing\b/i, /\bunderstaffed\b/i, /\bcapacity issue\b/i], confidence: 0.85 },
];

const POSITIVE_WORDS = /\b(great|excellent|thanks|thank|appreciate|success|happy|good|positive|resolve|fixed|congratulations|congratulate|congrats|kudos|milestone|outstanding|fantastic|well.?done|great.?work)\b/gi;
const NEGATIVE_WORDS = /\b(bad|failed|urgent|critical|blocked|delayed|issue|problem|concern|worried|unhappy|disappoint)\b/gi;

export function extractSignals(text: string): ExtractedSignal[] {
  if (!text || typeof text !== 'string') return [];
  const signals: ExtractedSignal[] = [];
  const seen = new Set<string>();

  const { body, closing } = parseEmailSections(text);

  const scanSection = (sectionText: string, isClosing: boolean) => {
    for (const rule of SIGNAL_RULES) {
      // In closing section, only scan for escalation/risk — NOT appreciation.
      // "Thank you" / "Thanks" in a closing line is a social convention, not a signal.
      if (isClosing && rule.signal_type === 'appreciation') continue;

      for (const kw of rule.keywords) {
        const matches = sectionText.matchAll(new RegExp(kw.source, 'gi'));
        for (const m of matches) {
          const raw = m[0] || '';
          const start = Math.max(0, (m.index || 0) - 30);
          const end = Math.min(sectionText.length, (m.index || 0) + raw.length + 50);
          const snippet = '...' + sectionText.slice(start, end).trim() + '...';
          const key = `${rule.signal_type}:${rule.subtype}:${snippet.slice(0, 60)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          signals.push({
            signal_type: rule.signal_type,
            subtype: rule.subtype,
            confidence: rule.confidence,
            snippet: snippet.slice(0, 200),
            raw_span: raw,
          });
        }
      }
    }
  };

  // Scan body first (full weight), then closing (escalation/risk only)
  scanSection(body || text, false);
  scanSection(closing, true);

  // Co-occurrence rule: if any escalation exists, mark all appreciation as closing_only.
  // An email that escalates and ends with "Thanks" should NOT count as positive appreciation
  // — it would falsely reduce the health risk score.
  const hasEscalation = signals.some((s) => s.signal_type === 'escalation');
  if (hasEscalation) {
    for (const s of signals) {
      if (s.signal_type === 'appreciation') s.closing_only = true;
    }
  }

  return signals;
}

export interface CustomRule {
  id: string;
  name: string;
  signal_type: 'escalation' | 'appreciation' | 'risk';
  keywords: string[]; // plain keywords (case-insensitive)
  regex?: string;     // optional regex pattern
  confidence?: number;
}

/** Check text for competitor names configured in project config. */
export function extractCompetitorSignals(text: string, competitorNames: string[]): ExtractedSignal[] {
  if (!text || !competitorNames.length) return [];
  const signals: ExtractedSignal[] = [];
  const seen = new Set<string>();
  for (const name of competitorNames) {
    const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!escaped) continue;
    const pat = new RegExp(`\\b${escaped}\\b`, 'gi');
    const matches = text.matchAll(pat);
    for (const m of matches) {
      const raw = m[0] || '';
      const start = Math.max(0, (m.index || 0) - 30);
      const end = Math.min(text.length, (m.index || 0) + raw.length + 50);
      const snippet = '...' + text.slice(start, end).trim() + '...';
      const key = `risk:competitor_mention:${name.toLowerCase()}:${snippet.slice(0, 60)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      signals.push({
        signal_type: 'risk',
        subtype: 'competitor_mention',
        confidence: 0.9,
        snippet: snippet.slice(0, 200),
        raw_span: raw,
      });
    }
  }
  return signals;
}

/** Run extraction using both built-in rules AND user-defined custom rules. */
export function extractSignalsWithCustomRules(text: string, customRules: CustomRule[], competitorNames?: string[]): ExtractedSignal[] {
  const signals = extractSignals(text);
  if (!text) return signals;
  if (competitorNames?.length) {
    signals.push(...extractCompetitorSignals(text, competitorNames));
  }
  if (!customRules.length) return signals;

  const seen = new Set(signals.map((s) => `${s.signal_type}:${s.subtype}:${s.snippet.slice(0, 60)}`));

  for (const rule of customRules) {
    const patterns: RegExp[] = rule.keywords.map((kw) => new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'));
    if (rule.regex) {
      try { patterns.push(new RegExp(rule.regex, 'gi')); } catch { /* invalid regex — skip */ }
    }
    for (const pat of patterns) {
      const matches = text.matchAll(new RegExp(pat.source, 'gi'));
      for (const m of matches) {
        const raw = m[0] || '';
        const start = Math.max(0, (m.index || 0) - 30);
        const end = Math.min(text.length, (m.index || 0) + raw.length + 50);
        const snippet = '...' + text.slice(start, end).trim() + '...';
        const key = `${rule.signal_type}:${rule.name}:${snippet.slice(0, 60)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        signals.push({
          signal_type: rule.signal_type,
          subtype: rule.name,
          confidence: rule.confidence ?? 0.8,
          snippet: snippet.slice(0, 200),
          raw_span: raw,
        });
      }
    }
  }
  return signals;
}

export function analyzeSentiment(text: string): SentimentResult {
  if (!text || typeof text !== 'string') {
    return { score: 0, label: 'neutral' };
  }
  // Score only the substantive body — the closing section ("Thanks, Best regards")
  // contains polite conventions that would artificially inflate positive scores.
  const { body } = parseEmailSections(text);
  const scoreText = body || text;

  const pos = scoreText.match(POSITIVE_WORDS)?.length ?? 0;
  const neg = scoreText.match(NEGATIVE_WORDS)?.length ?? 0;
  const total = pos + neg || 1;
  let score = (pos - neg) / Math.max(5, total) * 0.5;
  score = Math.max(-1, Math.min(1, score));
  const label: SentimentResult['label'] = score > 0.15 ? 'positive' : score < -0.15 ? 'negative' : 'neutral';
  return { score, label };
}
