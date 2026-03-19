import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { getVectorDbStatus } from '../services/ai';

const vectorDb = new Hono();

/** GET /api/vector-db/status — Vector database status for Settings and dashboards (backend, reachable, collections). */
vectorDb.get('/api/vector-db/status', authMiddleware, async (c) => {
  try {
    const status = await getVectorDbStatus();
    return c.json(status);
  } catch (e: any) {
    return c.json(
      {
        backend: 'qdrant',
        reachable: false,
        collections: [],
        qdrantUrl: null,
        dashboardUrl: null,
        aiServiceReachable: false,
        error: e?.message || 'Failed to get vector DB status',
      },
      200
    );
  }
});

export default vectorDb;
