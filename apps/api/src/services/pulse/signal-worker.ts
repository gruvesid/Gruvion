/**
 * Pulse Signal Extraction Worker — extract signals and sentiment per email.
 *
 * Pipeline (in order):
 *  1. Keyword rule matching (always runs) — fast, no cost
 *  2. LLM primary-intent classification (when user has LLM configured) — validates and
 *     overrides keyword results; understands context, negation, co-occurrence
 *  3. AI service fallback (when no keyword signals found and AI service is running)
 *
 * Key architectural decisions:
 *  - Appreciation signals suppressed when found only in email closing section
 *  - Escalation signals in same email override appreciation (co-occurrence rule)
 *  - Sentiment scored on body only, not closing pleasantries
 *  - LLM is asked for PRIMARY intent only — prevents appreciation/escalation collision
 */
import { query, transaction } from '../database';
import { extractSignals, extractSignalsWithCustomRules, analyzeSentiment, type CustomRule } from './signal-extractor';
import { getDefaultLLMConfig } from '../llm';
import { randomUUID } from 'crypto';

async function loadCustomRules(projectId: string): Promise<CustomRule[]> {
  try {
    const res = await query(
      `SELECT id, name, signal_type, keywords, regex, confidence FROM pulse_custom_rules WHERE project_id = ? AND active = 1`,
      [projectId]
    );
    return (res.rows as { id: string; name: string; signal_type: string; keywords: string; regex?: string; confidence?: number }[]).map((r) => ({
      id: r.id,
      name: r.name,
      signal_type: r.signal_type as CustomRule['signal_type'],
      keywords: (() => { try { return JSON.parse(r.keywords || '[]'); } catch { return []; } })(),
      regex: r.regex || undefined,
      confidence: r.confidence ?? 0.8,
    }));
  } catch {
    return [];
  }
}

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8001';

async function extractSignalsViaAI(text: string): Promise<{ signal_type: string; subtype: string; confidence: number; snippet: string; raw_span: string }[]> {
  try {
    const res = await fetch(`${AI_SERVICE_URL}/pulse/extract-signals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, use_llm: true }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { signals?: { signal_type: string; subtype: string; confidence: number; snippet: string; raw_span: string }[] };
    return Array.isArray(data.signals) ? data.signals : [];
  } catch {
    return [];
  }
}

/**
 * Ask the LLM for the PRIMARY intent of an email.
 * Returns a classification that overrides or validates keyword results.
 *
 * Why: "Thank you for escalating this critical blocker" should classify as
 * escalation, not appreciation — keywords can't tell the difference.
 */
async function classifyIntentWithLLM(
  subject: string,
  body: string,
  userId: string
): Promise<{
  primary_intent: 'escalation' | 'appreciation' | 'risk' | 'neutral';
  confidence: number;
  suppress_appreciation: boolean;
  reason: string;
  detected_signals?: { signal_type: 'escalation' | 'appreciation' | 'risk'; subtype: string; confidence: number; raw_span: string }[];
} | null> {
  try {
    const llmConfig = await getDefaultLLMConfig(userId).catch(() => null);
    if (!llmConfig) return null;

    const prompt = `You are a B2B project communication analyst. Analyze this email and return a full signal classification.

Subject: ${subject}
Body: ${body.slice(0, 1500)}

Reply with ONLY valid JSON (no markdown, no explanation):
{
  "primary_intent": "escalation" | "appreciation" | "risk" | "neutral",
  "confidence": 0.0-1.0,
  "suppress_appreciation": true/false,
  "reason": "one sentence explaining the primary intent",
  "detected_signals": [
    { "signal_type": "escalation" | "appreciation" | "risk", "subtype": string, "confidence": 0.0-1.0, "raw_span": "exact quote from email (max 80 chars)" }
  ]
}

Rules:
- primary_intent = the dominant message of the email (ignoring polite closing lines like "Thanks, Regards")
- suppress_appreciation = true if email body is escalation/complaint/risk but has a polite "thank you" closing
- detected_signals = ALL meaningful signals in the email body (not closing pleasantries)
- Subtypes for escalation: urgent | blocked | delay | issue | missed_deadline
- Subtypes for appreciation: thank | positive | congratulations | milestone
- Subtypes for risk: budget | change_request | resource
- Examples:
  "Critical blocker on Kia project, we are delayed" → escalation/delay + escalation/blocked
  "Congratulations on the successful deployment! Great work team!" → appreciation/congratulations + appreciation/milestone
  "Thank you for the excellent delivery on the KIA account" → appreciation/thank + appreciation/positive
  "Just a quick update, things are on track" → neutral, no signals
  "CI/CD pipeline features" (marketing email) → neutral, no signals`;

    const isReasoning = /^(o1|o3)(-|$)/.test(llmConfig.model ?? '');
    const body_payload: Record<string, unknown> = {
      model: llmConfig.model,
      messages: [{ role: 'user', content: prompt }],
      ...(isReasoning ? { max_completion_tokens: 200 } : { max_tokens: 200, temperature: 0 }),
    };

    const apiUrl = llmConfig.provider === 'anthropic'
      ? 'https://api.anthropic.com/v1/messages'
      : 'https://api.openai.com/v1/chat/completions';

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (llmConfig.provider === 'anthropic') {
      headers['x-api-key'] = llmConfig.apiKey;
      headers['anthropic-version'] = '2023-06-01';
      body_payload['system'] = 'Reply with ONLY valid JSON.';
      body_payload['messages'] = [{ role: 'user', content: prompt }];
      body_payload['max_tokens'] = 200;
      delete body_payload['max_completion_tokens'];
    } else {
      headers['Authorization'] = `Bearer ${llmConfig.apiKey}`;
    }

    // Retry up to 3 times on 429 rate limit with exponential backoff
    let res: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await fetch(apiUrl, { method: 'POST', headers, body: JSON.stringify(body_payload) });
      if (res.status !== 429) break;
      await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, attempt))); // 1s, 2s, 4s
    }
    if (!res || !res.ok) return null;
    const data = await res.json() as Record<string, unknown>;

    let text = '';
    if (llmConfig.provider === 'anthropic') {
      text = ((data.content as { type: string; text: string }[])?.[0]?.text) ?? '';
    } else {
      text = ((data.choices as { message: { content: string } }[])?.[0]?.message?.content) ?? '';
    }

    // Extract JSON from response
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]) as {
      primary_intent: string;
      confidence: number;
      suppress_appreciation: boolean;
      reason: string;
      detected_signals?: { signal_type: string; subtype: string; confidence: number; raw_span: string }[];
    };
    const validIntents = ['escalation', 'appreciation', 'risk', 'neutral'];
    if (!validIntents.includes(parsed.primary_intent)) return null;

    const validSignalTypes = ['escalation', 'appreciation', 'risk'];
    const detectedSignals = Array.isArray(parsed.detected_signals)
      ? parsed.detected_signals
          .filter((s) => validSignalTypes.includes(s.signal_type))
          .map((s) => ({
            signal_type: s.signal_type as 'escalation' | 'appreciation' | 'risk',
            subtype: String(s.subtype || 'llm_detected'),
            confidence: Math.min(1, Math.max(0, Number(s.confidence) || 0.8)),
            raw_span: String(s.raw_span || '').slice(0, 200),
          }))
      : undefined;

    return {
      primary_intent: parsed.primary_intent as 'escalation' | 'appreciation' | 'risk' | 'neutral',
      confidence: Math.min(1, Math.max(0, Number(parsed.confidence) || 0.8)),
      suppress_appreciation: !!parsed.suppress_appreciation,
      reason: String(parsed.reason || ''),
      detected_signals: detectedSignals,
    };
  } catch {
    return null;
  }
}

export interface SignalPayload {
  emailId: string;
  userId: string;
  projectId: string;
}

export async function runSignalExtraction(payload: SignalPayload): Promise<void> {
  const { emailId, userId, projectId } = payload;
  const emailRes = await query(
    'SELECT id, subject, body_plain, thread_id, received_at FROM pulse_emails WHERE id = ? AND project_id = ?',
    [emailId, projectId]
  );
  const row = emailRes.rows[0] as { id: string; subject?: string; body_plain?: string; thread_id?: string | null; received_at?: string } | undefined;
  if (!row) {
    throw new Error(`Email not found: ${emailId}`);
  }
  const text = [row.subject || '', row.body_plain || ''].join('\n').trim();
  if (!text) return;

  const customRules = await loadCustomRules(projectId);
  // Load competitor names from project config
  let competitorNames: string[] = [];
  try {
    const projRow = await query('SELECT config FROM pulse_projects WHERE id = ?', [projectId]);
    const cfg = (projRow.rows[0] as { config?: string } | undefined)?.config;
    const parsed = cfg ? JSON.parse(cfg) : {};
    if (Array.isArray(parsed.competitor_names)) competitorNames = parsed.competitor_names;
  } catch { /* ignore */ }
  let signals = extractSignalsWithCustomRules(text, customRules, competitorNames);
  if (signals.length === 0) {
    const aiSignals = await extractSignalsViaAI(text);
    if (aiSignals.length > 0) {
      signals = aiSignals.map((s) => ({
        signal_type: s.signal_type as 'escalation' | 'appreciation' | 'risk',
        subtype: s.subtype,
        confidence: s.confidence,
        snippet: s.snippet,
        raw_span: s.raw_span,
      }));
    }
  }

  // LLM primary-intent classification — runs when user has an LLM configured.
  // The LLM has final authority over keyword matches:
  //   - LLM=neutral/appreciation → suppress keyword-detected escalation/risk (false positives)
  //   - LLM=escalation/risk → suppress keyword-detected appreciation (false positives)
  //   - LLM=escalation but keywords missed → add an llm_detected signal
  const llmIntent = await classifyIntentWithLLM(row.subject || '', row.body_plain || '', userId);
  if (llmIntent) {
    if (llmIntent.primary_intent === 'neutral' || llmIntent.primary_intent === 'appreciation') {
      // LLM says this is NOT an escalation/risk — keyword matches are false positives
      // (e.g. "issue" in a marketing email, "blocked" in a changelog)
      if (llmIntent.confidence >= 0.7) {
        for (const s of signals) {
          if (s.signal_type === 'escalation' || s.signal_type === 'risk') {
            s.closing_only = true; // suppressed — keyword matched but context is benign
          }
        }
      }
    }
    if (llmIntent.suppress_appreciation || llmIntent.primary_intent === 'escalation' || llmIntent.primary_intent === 'risk') {
      // LLM says primary intent is negative — suppress polite-closing appreciation signals
      for (const s of signals) {
        if (s.signal_type === 'appreciation') s.closing_only = true;
      }
    }
    // Use LLM detected_signals to fill in what keywords missed.
    // This covers: appreciation emails with no keywords (e.g. "congratulations"),
    // risk signals keywords don't cover, and escalation fallback.
    if (llmIntent.detected_signals && llmIntent.detected_signals.length > 0 && llmIntent.confidence >= 0.7) {
      for (const llmSig of llmIntent.detected_signals) {
        // Skip if a non-suppressed keyword signal of the same type+subtype already exists
        const alreadyExists = signals.some(
          (s) => s.signal_type === llmSig.signal_type && s.subtype === llmSig.subtype && !s.closing_only
        );
        if (!alreadyExists) {
          signals.push({
            signal_type: llmSig.signal_type,
            subtype: llmSig.subtype,
            confidence: llmSig.confidence,
            snippet: llmIntent.reason,
            raw_span: llmSig.raw_span,
          });
        }
      }
    } else if (llmIntent.primary_intent === 'escalation' && !signals.some((s) => s.signal_type === 'escalation' && !s.closing_only) && llmIntent.confidence >= 0.75) {
      // Fallback: no detected_signals returned but LLM says escalation — add generic signal
      signals.push({
        signal_type: 'escalation',
        subtype: 'llm_detected',
        confidence: llmIntent.confidence,
        snippet: llmIntent.reason,
        raw_span: '',
      });
    }
  }

  const sentiment = analyzeSentiment(text);

  // Compute velocity_delta: change from previous email in same thread
  let velocityDelta: number | null = null;
  if (row?.thread_id && row?.received_at) {
    const prevRes = await query(
      `SELECT s.score FROM pulse_sentiments s
       JOIN pulse_emails e ON s.email_id = e.id
       WHERE e.project_id = ? AND e.thread_id = ? AND e.received_at < ?
       ORDER BY e.received_at DESC LIMIT 1`,
      [projectId, row.thread_id, row.received_at]
    );
    const prevRow = prevRes.rows[0] as { score: number } | undefined;
    if (prevRow != null) {
      velocityDelta = sentiment.score - prevRow.score;
    }
  }

  // Wrap all inserts in a single transaction to prevent partial writes under concurrent workers
  await transaction(async ({ query: tq }) => {
    for (const s of signals) {
      const id = randomUUID();
      await tq(
        `INSERT OR IGNORE INTO pulse_signals (id, user_id, project_id, email_id, signal_type, subtype, confidence, snippet, raw_span, closing_only)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, userId, projectId, emailId, s.signal_type, s.subtype, s.confidence, s.snippet, s.raw_span, s.closing_only ? 1 : 0]
      );
    }
    const sentId = randomUUID();
    await tq(
      `INSERT OR IGNORE INTO pulse_sentiments (id, user_id, project_id, email_id, score, label, velocity_delta)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [sentId, userId, projectId, emailId, sentiment.score, sentiment.label, velocityDelta]
    );
    // Persist LLM classification result so UI can display it per-email
    if (llmIntent) {
      await tq(
        `UPDATE pulse_emails SET llm_intent = ?, llm_reason = ?, llm_confidence = ? WHERE id = ?`,
        [llmIntent.primary_intent, llmIntent.reason, llmIntent.confidence, emailId]
      );
    }
  });
}
