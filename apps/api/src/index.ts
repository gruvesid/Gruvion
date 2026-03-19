import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import 'dotenv/config';

import { initDb } from './services/database';
import { resolveGoLink } from './services/knowledge';
import health from './routes/health';
import auth from './routes/auth';
import orgs from './routes/orgs';
import chat from './routes/chat';
import admin from './routes/admin';
import salesforce from './routes/salesforce';
import dynamics from './routes/dynamics';
import zoho from './routes/zoho';
import deploymentPlans from './routes/deployment-plans';
import llm from './routes/llm';
import vectorConfig from './routes/vector-config';
import llmUsage from './routes/llm-usage';
import wisdom from './routes/wisdom';
import vectorDb from './routes/vector-db';
import orbit, { startOrbitScheduler, startOrbitWorkflowScheduler } from './routes/orbit';
import { startOrbitIndexingWorker } from './services/orbit-indexing-queue';
import { rateLimit } from './middleware/rateLimit';
import connectors from './routes/connectors';
import { migrateLegacyConfigsToConnectors } from './services/connectors';
import audit from './routes/audit';
import scheduler from './routes/scheduler';
import { startCronRunner } from './services/scheduler';
import apiKeys from './routes/api-keys';
import organizations from './routes/organizations';
import knowledge from './routes/knowledge';
import agentsPlatform from './routes/agents-platform';
import memory from './routes/memory';
import sso from './routes/sso';
import vault from './routes/vault';
import metrics from './routes/metrics';
import external from './routes/external';
import docs from './routes/docs';
import agentTemplates from './routes/agent-templates';
import build from './routes/build';
import mcp from './routes/mcp';
import modelHub from './routes/model-hub';
import security from './routes/security';
import collections from './routes/collections';
import documentPermissions from './routes/document-permissions';
import { initDocumentPermissionsTables } from './services/document-permissions';
import scaling from './routes/scaling';
import analytics from './routes/analytics';
import workflowsEngine from './routes/workflows';
import webhooks from './routes/webhooks';
import enterpriseGraph from './routes/enterprise-graph';
import pulse from './routes/pulse';
import { startPulseIngestWorker, startPulseSignalWorker, startPulseHealthWorker, startPulseSummaryWorker } from './services/pulse/queue';
import fabric from './routes/fabric';
import fieldMapping from './routes/field-mapping';
import codeConverter from './routes/code-converter';
import rulebook from './routes/rulebook';
import { startPulseSummaryScheduler } from './services/pulse/summary-scheduler';
import { startPulseIngestScheduler } from './services/pulse/ingest-scheduler';
import { startPulseSlaWorker } from './services/pulse/sla-worker';
import { startPulseDigestScheduler } from './services/pulse/digest-scheduler';
import { refreshAllOrgTokens } from './services/salesforce';

const app = new Hono();

// Middleware
app.use('*', logger());
app.use('/api/public/*', cors({ origin: '*', credentials: false }));
app.use(
  '*',
  cors({
    origin: process.env.APP_URL || 'http://localhost:3001',
    credentials: true,
  })
);
app.use('*', rateLimit(500, 60000));

// Routes
app.route('/', health);
app.route('/', auth);
app.route('/', orgs);
app.route('/', chat);
app.route('/', admin);
app.route('/', salesforce);
app.route('/', dynamics);
app.route('/', zoho);
app.route('/', deploymentPlans);
app.route('/', llm);
app.route('/', vectorConfig);
app.route('/', llmUsage);
app.route('/', wisdom);
app.route('/', vectorDb);
app.route('/v1', connectors);
app.route('/v1', audit);
app.route('/v1', scheduler);
app.route('/v1', apiKeys);
app.route('/v1', organizations);
app.route('/v1', knowledge);
app.route('/v1', agentsPlatform);
app.route('/v1', memory);
app.route('/v1', sso);
app.route('/v1', vault);
app.route('/v1', metrics);
app.route('/v1/external', external);
app.route('/v1', agentTemplates);
app.route('/v1', build);
app.route('/v1', mcp);
app.route('/v1', modelHub);
app.route('/v1', security);
app.route('/v1', collections);
app.route('/v1', documentPermissions);
app.route('/v1', scaling);
app.route('/v1', analytics);
app.route('/v1', workflowsEngine);
app.route('/v1', webhooks);
app.route('/v1', enterpriseGraph);
app.route('/', orbit);
app.route('/', pulse);
app.route('/', docs);
app.route('/', fabric);
app.route('/', fieldMapping);
app.route('/', rulebook);
app.route('/', codeConverter);

// Go Links short URL redirect (public, e.g., /go/benefits)
app.get('/go/:slug', async (c) => {
  const slug = c.req.param('slug');
  const resolved = await resolveGoLink(slug);
  if (!resolved) {
    return c.json({ error: 'Go link not found' }, 404);
  }
  return c.redirect(resolved.target, 302);
});

// Root
app.get('/', (c) => {
  return c.json({
    name: 'SF2D365 Migration API',
    version: '0.1.0',
  });
});

const port = parseInt(process.env.PORT || '4001', 10);

initDb();
initDocumentPermissionsTables();
migrateLegacyConfigsToConnectors().catch((e) => console.warn('[migration]', (e as Error).message));
startOrbitScheduler();
startOrbitWorkflowScheduler();
startCronRunner();
startOrbitIndexingWorker().catch(() => {});
startPulseIngestWorker().catch(() => {});
startPulseSignalWorker().catch(() => {});
startPulseHealthWorker().catch(() => {});
startPulseSummaryWorker().catch(() => {});
startPulseSummaryScheduler();
startPulseIngestScheduler();
startPulseSlaWorker();
startPulseDigestScheduler();

// Proactively refresh all Salesforce org tokens every 45 minutes.
// This keeps access_tokens fresh and prevents refresh_tokens from
// expiring due to inactivity (SF default: 30-day inactivity limit).
const SF_REFRESH_INTERVAL_MS = 45 * 60 * 1000; // 45 minutes
refreshAllOrgTokens().catch(() => {}); // run once at startup
setInterval(() => refreshAllOrgTokens().catch(() => {}), SF_REFRESH_INTERVAL_MS);

console.log(`API Gateway starting on port ${port}`);

const server = serve({
  fetch: app.fetch,
  port,
});

// Graceful shutdown for tsx watch restarts (prevents EADDRINUSE)
const shutdown = () => {
  server.close();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export default app;
