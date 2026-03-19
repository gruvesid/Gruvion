/**
 * Phase 5.2 — Agent Templates.
 * Pre-built agents ready to deploy with one click.
 */
import { Hono } from 'hono';
import { randomUUID } from 'crypto';
import { authMiddleware } from '../middleware/auth';
import { query } from '../services/database';

const agentTemplates = new Hono();

/** Template definitions — Gruveon-verified, enterprise-grade. */
export interface AgentTemplate {
  id: string;
  name: string;
  description: string;
  category: 'support' | 'sales' | 'analytics' | 'productivity' | 'compliance';
  instructions: string;
  tools: string[];
  requiredConnectors: ('jira' | 'github' | 'salesforce' | 'slack' | 'email')[];
  verified: boolean;
  author: string;
  version: string;
}

const TEMPLATES: AgentTemplate[] = [
  {
    id: 'tpl-customer-support',
    name: 'Customer Support Bot',
    description: 'Answers customer questions from indexed documentation and CRM data. Can send follow-up emails.',
    category: 'support',
    instructions: `You are a helpful customer support agent. Your role is to assist customers by:
1. Searching the knowledge base for relevant documentation
2. Providing clear, concise answers
3. Escalating complex issues when needed
4. Following up via email if the customer requests

Always be polite, professional, and empathetic. If you don't know an answer, admit it and offer to escalate.`,
    tools: ['search', 'ask', 'email'],
    requiredConnectors: [],
    verified: true,
    author: 'Gruveon',
    version: '1.0.0',
  },
  {
    id: 'tpl-sales-intelligence',
    name: 'Sales Intelligence Agent',
    description: 'Researches prospects from web and CRM. Enriches leads with company info, news, and social profiles.',
    category: 'sales',
    instructions: `You are a sales intelligence assistant. Your role is to help sales teams by:
1. Researching prospects and companies using web search
2. Pulling relevant data from Salesforce CRM
3. Summarizing key insights about leads
4. Identifying potential opportunities and risks

Provide actionable insights that help close deals. Focus on company news, funding, leadership changes, and competitive positioning.`,
    tools: ['search', 'http_request', 'salesforce'],
    requiredConnectors: ['salesforce'],
    verified: true,
    author: 'Gruveon',
    version: '1.0.0',
  },
  {
    id: 'tpl-data-analyst',
    name: 'Data Analyst',
    description: 'Queries databases and generates insights. Can create charts and summaries from SQL results.',
    category: 'analytics',
    instructions: `You are a data analyst assistant. Your role is to:
1. Translate natural language questions into SQL queries
2. Execute queries against connected databases
3. Analyze results and provide insights
4. Generate visualizations when helpful

Always validate your SQL before execution. Explain your analysis in plain language that non-technical users can understand.`,
    tools: ['sql_query', 'chart', 'ask'],
    requiredConnectors: [],
    verified: true,
    author: 'Gruveon',
    version: '1.0.0',
  },
  {
    id: 'tpl-meeting-summarizer',
    name: 'Meeting Summarizer',
    description: 'Summarizes meeting transcripts and automatically creates action items in Jira.',
    category: 'productivity',
    instructions: `You are a meeting assistant. Your role is to:
1. Summarize meeting transcripts into key points
2. Extract action items with owners and due dates
3. Create Jira tickets for follow-up tasks
4. Identify decisions made and next steps

Format summaries clearly with sections for: Attendees, Key Discussion Points, Decisions Made, Action Items.`,
    tools: ['ask', 'jira.create_issue'],
    requiredConnectors: ['jira'],
    verified: true,
    author: 'Gruveon',
    version: '1.0.0',
  },
  {
    id: 'tpl-compliance-checker',
    name: 'Compliance Checker',
    description: 'Reviews documents for policy violations and notifies teams via Slack.',
    category: 'compliance',
    instructions: `You are a compliance review assistant. Your role is to:
1. Review documents against company policies
2. Identify potential compliance violations
3. Flag issues with severity levels (low, medium, high, critical)
4. Notify relevant teams via Slack when issues are found

Be thorough but avoid false positives. Provide specific citations to policy sections when flagging issues.`,
    tools: ['search', 'ask', 'slack.notify'],
    requiredConnectors: ['slack'],
    verified: true,
    author: 'Gruveon',
    version: '1.0.0',
  },
  {
    id: 'tpl-code-reviewer',
    name: 'Code Reviewer',
    description: 'Reviews pull requests for code quality, security issues, and best practices.',
    category: 'productivity',
    instructions: `You are a code review assistant. Your role is to:
1. Review code changes for quality and maintainability
2. Identify security vulnerabilities and anti-patterns
3. Suggest improvements aligned with best practices
4. Comment on GitHub PRs with actionable feedback

Focus on: security, performance, readability, and adherence to coding standards. Be constructive, not critical.`,
    tools: ['search', 'github.pr_comment'],
    requiredConnectors: ['github'],
    verified: true,
    author: 'Gruveon',
    version: '1.0.0',
  },
];

/** GET /v1/agent-templates — List all available templates. */
agentTemplates.get('/agent-templates', authMiddleware, async (c) => {
  const category = c.req.query('category') as AgentTemplate['category'] | undefined;
  let templates = TEMPLATES;
  if (category) {
    templates = templates.filter((t) => t.category === category);
  }
  return c.json({
    templates: templates.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      category: t.category,
      tools: t.tools,
      requiredConnectors: t.requiredConnectors,
      verified: t.verified,
      author: t.author,
      version: t.version,
    })),
  });
});

/** GET /v1/agent-templates/:id — Get template details. */
agentTemplates.get('/agent-templates/:id', authMiddleware, async (c) => {
  const id = c.req.param('id');
  const template = TEMPLATES.find((t) => t.id === id);
  if (!template) return c.json({ error: 'Template not found' }, 404);
  return c.json({ template });
});

/** POST /v1/agent-templates/:id/deploy — Create an agent from template. */
agentTemplates.post('/agent-templates/:id/deploy', authMiddleware, async (c) => {
  const user = c.get('user');
  const templateId = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const customName = body.name?.trim();
  const customInstructions = body.instructions?.trim();
  const sourceIds = Array.isArray(body.source_ids) ? body.source_ids : [];
  const salesforceOrgId = body.salesforce_org_id?.trim() || null;

  const template = TEMPLATES.find((t) => t.id === templateId);
  if (!template) return c.json({ error: 'Template not found' }, 404);

  const agentId = randomUUID();
  const name = customName || template.name;
  const instructions = customInstructions || template.instructions;
  const toolsJson = JSON.stringify(template.tools);
  const sourceIdsJson = JSON.stringify(sourceIds);

  await query(
    `INSERT INTO orbit_agents (id, user_id, name, description, instructions, tools, source_ids, salesforce_org_id, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
    [agentId, user.id, name, template.description, instructions, toolsJson, sourceIdsJson, salesforceOrgId]
  );

  const result = await query('SELECT * FROM orbit_agents WHERE id = ?', [agentId]);
  return c.json(
    {
      agent: result.rows[0],
      template: {
        id: template.id,
        name: template.name,
      },
    },
    201
  );
});

export default agentTemplates;
