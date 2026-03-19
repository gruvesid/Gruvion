/**
 * Use LLM to interpret Wisdom AI queries in context.
 * Returns which object to show, chart type, optional groupBy for aggregation, and usage for logging.
 */
import { getDefaultLLMConfig } from './llm';

const PROVIDER_BASE_URLS: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  cohere: 'https://api.cohere.com/compatibility/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
};

export interface WisdomInterpretResult {
  objectApiName: string | null;
  chartType: 'table' | 'bar' | 'pie' | 'line' | 'donut' | 'area';
  answer: string;
  groupByField?: string | null;
  /** When user says "who have account", "with account", "that have X" — filter to records where this field is not empty */
  filterNonEmptyField?: string | null;
}

export interface SyncedObjectInfo {
  apiName: string;
  label: string;
  recordCount: number;
}

export interface WisdomLLMUsage {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
}

export interface InterpretWisdomResponse {
  result: WisdomInterpretResult;
  usage: WisdomLLMUsage;
}

export async function interpretWisdomQuery(
  userId: string,
  syncedObjects: SyncedObjectInfo[],
  message: string,
  history: { role: 'user' | 'assistant'; content: string }[],
  relationships?: { fromObject: string; fromField: string; toObject: string }[]
): Promise<InterpretWisdomResponse | null> {
  const config = await getDefaultLLMConfig(userId);
  if (!config?.apiKey) return null;

  const baseUrl = PROVIDER_BASE_URLS[config.provider?.toLowerCase()] || PROVIDER_BASE_URLS.openai;
  const url = `${baseUrl}/chat/completions`;

  const objectList = syncedObjects
    .map((o) => `- ${o.apiName} (label: "${o.label}", ${o.recordCount} records)`)
    .join('\n');

  const relList = (relationships || []).length > 0
    ? '\nRelationships (for "X per Y" or "group by Y" use the child object and groupByField):\n' +
      (relationships || [])
        .map((r) => `- ${r.fromObject}.${r.fromField} → ${r.toObject} (use ${r.fromObject} with groupByField "${r.fromField}_Name" or "${r.fromField}" for "per ${r.toObject}")`)
        .join('\n')
    : '';

  const systemPrompt = `You are an analytics assistant for Salesforce data. Understand natural language and map it to data precisely.

Synced objects:
${objectList}
${relList}

Rules – respond with JSON only (no markdown):
1) objectApiName: Exact apiName from the list. "Contacts" / "contact records" → Contact. "Accounts" → Account. "Opportunities" → Opportunity.
2) chartType: "table" | "bar" | "pie" | "line" | "donut" | "area". Use "bar", "pie", "line", "donut", or "area" when they ask for that chart type or for counts/summaries.
3) groupByField: When they ask "group by X", "X per Y", "contacts per account", set the field that holds the group (e.g. Account_Name or AccountId for Contact). Omit otherwise.
4) filterNonEmptyField: When they ask for records "who have account", "with account", "that have an account", "linked to account", "associated with account", "contacts that have account" — set this to the relationship field so we show ONLY records that have that link (e.g. "AccountId" or "Account_Name" for Contact). Omit to show all records.
5) answer: One short, clear sentence describing what you're showing (in plain language).

Examples:
- "Show me contact record who have account" → objectApiName: "Contact", chartType: "table", filterNonEmptyField: "AccountId", answer: "Contacts that are linked to an account."
- "contacts related account group by account" → objectApiName: "Contact", chartType: "bar", groupByField: "Account_Name", answer: "Contacts grouped by account (bar chart)."
- "list all accounts" → objectApiName: "Account", chartType: "table", answer: "All accounts."

Respond with ONLY a single JSON object (no markdown, no extra text):
{"objectApiName":"Contact","chartType":"table","filterNonEmptyField":"AccountId","answer":"Contacts linked to an account."}
If unclear: {"objectApiName":null,"chartType":"table","answer":"Try: 'Show me Account', 'Contacts who have account', or 'Contacts per account'."}`;

  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-10).map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    })),
    { role: 'user', content: message },
  ];

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.apiKey}`,
  };
  if (config.provider?.toLowerCase() === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
  }

  const start = Date.now();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model,
        messages,
        ...(/^(o1|o3)(-|$)/.test(config.model ?? '') ? { max_completion_tokens: 350 } : { max_tokens: 350, temperature: 0.2 }),
      }),
    });

    const durationMs = Date.now() - start;

    if (!res.ok) {
      const err = await res.text();
      console.warn('[wisdom-llm] LLM request failed:', res.status, err.slice(0, 200));
      return null;
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) return null;

    const usage = data.usage;
    const inputTokens = usage?.prompt_tokens || usage?.input_tokens || 0;
    const outputTokens = usage?.completion_tokens || usage?.output_tokens || 0;

    const jsonStr = content.replace(/^```json?\s*|\s*```$/g, '').trim();
    const parsed = JSON.parse(jsonStr) as {
      objectApiName?: string | null;
      chartType?: string;
      answer?: string;
      groupByField?: string | null;
      filterNonEmptyField?: string | null;
    };

    const chartType = ['table', 'bar', 'pie', 'line', 'donut', 'area'].includes(parsed.chartType) ? parsed.chartType : 'table';
    const objectApiName = parsed.objectApiName && syncedObjects.some((o) => o.apiName === parsed.objectApiName)
      ? parsed.objectApiName
      : null;

    return {
      result: {
        objectApiName,
        chartType: chartType as 'table' | 'bar' | 'pie' | 'line' | 'donut' | 'area',
        answer: typeof parsed.answer === 'string' ? parsed.answer : 'Here is the data.',
        groupByField: parsed.groupByField && typeof parsed.groupByField === 'string' ? parsed.groupByField : null,
        filterNonEmptyField: parsed.filterNonEmptyField && typeof parsed.filterNonEmptyField === 'string' ? parsed.filterNonEmptyField : null,
      },
      usage: {
        provider: config.provider || 'openai',
        model: config.model,
        inputTokens,
        outputTokens,
        durationMs,
      },
    };
  } catch (e) {
    console.warn('[wisdom-llm] Parse or network error:', e);
    return null;
  }
}
