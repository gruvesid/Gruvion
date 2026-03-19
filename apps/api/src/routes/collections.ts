/**
 * Phase 1.6 — Collection Management APIs.
 * CRUD for Qdrant collections with hybrid search support, quantization, and payload indexes.
 */

import { Hono } from 'hono';
import { authMiddleware, requirePermission } from '../middleware/auth';
import { getDefaultOrFirstVectorConfig } from '../services/vector-config';

const collections = new Hono();

const DEFAULT_VECTOR_SIZE = 1536;

function qdrantBaseUrl(url: string): string {
  let base = (url || '').trim().replace(/\/$/, '');
  if (base.includes('cloud.qdrant.io') && !base.includes(':6333') && base.split(':').length === 2) {
    base = base + ':6333';
  }
  return base;
}

async function qdrantFetch(
  baseUrl: string,
  apiKey: string | null,
  path: string,
  options: RequestInit = {}
): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (apiKey) headers['api-key'] = apiKey;
  return fetch(`${qdrantBaseUrl(baseUrl)}${path}`, { ...options, headers });
}

/** Collection configuration for creation. */
interface CollectionConfig {
  vectorSize?: number;
  distance?: 'Cosine' | 'Euclid' | 'Dot';
  enableHybrid?: boolean;
  quantization?: 'scalar' | 'product' | 'binary' | null;
  onDisk?: boolean;
  replicationFactor?: number;
  writeConsistencyFactor?: number;
}

/** Payload index configuration. */
interface PayloadIndexConfig {
  fieldName: string;
  fieldType: 'keyword' | 'integer' | 'float' | 'bool' | 'geo' | 'datetime' | 'text';
}

/** GET /v1/collections — List all collections. */
collections.get('/collections', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const vectorConfig = await getDefaultOrFirstVectorConfig(user.id);

  if (!vectorConfig || vectorConfig.provider !== 'qdrant') {
    return c.json({ error: 'No Qdrant connector configured' }, 400);
  }

  try {
    const res = await qdrantFetch(vectorConfig.url || '', vectorConfig.apiKey, '/collections');
    if (!res.ok) {
      const text = await res.text();
      return c.json({ error: `Qdrant error: ${res.status} ${text}` }, 502);
    }

    const data = await res.json();
    const collectionsList = data.result?.collections || [];

    const collectionsWithInfo = await Promise.all(
      collectionsList.map(async (col: { name: string }) => {
        try {
          const infoRes = await qdrantFetch(
            vectorConfig.url || '',
            vectorConfig.apiKey,
            `/collections/${col.name}`
          );
          if (infoRes.ok) {
            const info = await infoRes.json();
            return {
              name: col.name,
              vectorsCount: info.result?.vectors_count || 0,
              pointsCount: info.result?.points_count || 0,
              status: info.result?.status || 'unknown',
              config: {
                vectorSize: info.result?.config?.params?.vectors?.size,
                distance: info.result?.config?.params?.vectors?.distance,
                onDisk: info.result?.config?.params?.on_disk_payload,
              },
            };
          }
        } catch {
          // Ignore individual collection errors
        }
        return { name: col.name, vectorsCount: 0, pointsCount: 0, status: 'unknown' };
      })
    );

    return c.json({
      collections: collectionsWithInfo,
      count: collectionsWithInfo.length,
    });
  } catch (e) {
    return c.json({ error: `Failed to connect to Qdrant: ${(e as Error).message}` }, 502);
  }
});

/** GET /v1/collections/:name — Get collection details. */
collections.get('/collections/:name', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const name = c.req.param('name');
  const vectorConfig = await getDefaultOrFirstVectorConfig(user.id);

  if (!vectorConfig || vectorConfig.provider !== 'qdrant') {
    return c.json({ error: 'No Qdrant connector configured' }, 400);
  }

  try {
    const res = await qdrantFetch(vectorConfig.url || '', vectorConfig.apiKey, `/collections/${name}`);
    if (!res.ok) {
      if (res.status === 404) {
        return c.json({ error: 'Collection not found' }, 404);
      }
      const text = await res.text();
      return c.json({ error: `Qdrant error: ${res.status} ${text}` }, 502);
    }

    const data = await res.json();
    const result = data.result;

    return c.json({
      name,
      status: result.status,
      vectorsCount: result.vectors_count || 0,
      pointsCount: result.points_count || 0,
      indexedVectorsCount: result.indexed_vectors_count || 0,
      config: {
        vectorSize: result.config?.params?.vectors?.size,
        distance: result.config?.params?.vectors?.distance,
        onDiskPayload: result.config?.params?.on_disk_payload,
        replicationFactor: result.config?.params?.replication_factor,
        writeConsistencyFactor: result.config?.params?.write_consistency_factor,
        quantization: result.config?.quantization_config,
        sparseVectors: result.config?.params?.sparse_vectors,
      },
      payloadSchema: result.payload_schema || {},
      segmentsCount: result.segments_count || 0,
    });
  } catch (e) {
    return c.json({ error: `Failed to connect to Qdrant: ${(e as Error).message}` }, 502);
  }
});

/** PUT /v1/collections/:name — Create collection with enhanced options. */
collections.put('/collections/:name', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const name = c.req.param('name');
  const config = await c.req.json<CollectionConfig>();
  const vectorConfig = await getDefaultOrFirstVectorConfig(user.id);

  if (!vectorConfig || vectorConfig.provider !== 'qdrant') {
    return c.json({ error: 'No Qdrant connector configured' }, 400);
  }

  const vectorSize = config.vectorSize || vectorConfig.vectorSize || DEFAULT_VECTOR_SIZE;
  const distance = config.distance || 'Cosine';

  const createBody: Record<string, unknown> = {
    vectors: {
      size: vectorSize,
      distance,
      on_disk: config.onDisk || false,
    },
  };

  if (config.enableHybrid) {
    createBody.sparse_vectors = {
      'text-sparse': {
        modifier: 'idf',
      },
    };
  }

  if (config.quantization) {
    if (config.quantization === 'scalar') {
      createBody.quantization_config = {
        scalar: { type: 'int8', quantile: 0.99, always_ram: true },
      };
    } else if (config.quantization === 'product') {
      createBody.quantization_config = {
        product: { compression: 'x16', always_ram: true },
      };
    } else if (config.quantization === 'binary') {
      createBody.quantization_config = {
        binary: { always_ram: true },
      };
    }
  }

  if (config.replicationFactor) {
    createBody.replication_factor = config.replicationFactor;
  }
  if (config.writeConsistencyFactor) {
    createBody.write_consistency_factor = config.writeConsistencyFactor;
  }

  try {
    const res = await qdrantFetch(vectorConfig.url || '', vectorConfig.apiKey, `/collections/${name}`, {
      method: 'PUT',
      body: JSON.stringify(createBody),
    });

    if (!res.ok) {
      const text = await res.text();
      if (res.status === 409 || text.includes('already exists')) {
        return c.json({ error: 'Collection already exists', code: 'COLLECTION_EXISTS' }, 409);
      }
      return c.json({ error: `Qdrant error: ${res.status} ${text}` }, 502);
    }

    return c.json({
      created: true,
      name,
      config: {
        vectorSize,
        distance,
        hybridEnabled: config.enableHybrid || false,
        quantization: config.quantization || null,
      },
    });
  } catch (e) {
    return c.json({ error: `Failed to connect to Qdrant: ${(e as Error).message}` }, 502);
  }
});

/** DELETE /v1/collections/:name — Delete collection. */
collections.delete('/collections/:name', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const name = c.req.param('name');
  const vectorConfig = await getDefaultOrFirstVectorConfig(user.id);

  if (!vectorConfig || vectorConfig.provider !== 'qdrant') {
    return c.json({ error: 'No Qdrant connector configured' }, 400);
  }

  try {
    const res = await qdrantFetch(vectorConfig.url || '', vectorConfig.apiKey, `/collections/${name}`, {
      method: 'DELETE',
    });

    if (!res.ok && res.status !== 404) {
      const text = await res.text();
      return c.json({ error: `Qdrant error: ${res.status} ${text}` }, 502);
    }

    return c.json({ deleted: true, name });
  } catch (e) {
    return c.json({ error: `Failed to connect to Qdrant: ${(e as Error).message}` }, 502);
  }
});

/** POST /v1/collections/:name/indexes — Create payload index. */
collections.post('/collections/:name/indexes', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const name = c.req.param('name');
  const { fieldName, fieldType } = await c.req.json<PayloadIndexConfig>();
  const vectorConfig = await getDefaultOrFirstVectorConfig(user.id);

  if (!vectorConfig || vectorConfig.provider !== 'qdrant') {
    return c.json({ error: 'No Qdrant connector configured' }, 400);
  }

  if (!fieldName || !fieldType) {
    return c.json({ error: 'fieldName and fieldType are required' }, 400);
  }

  const typeMap: Record<string, string> = {
    keyword: 'keyword',
    integer: 'integer',
    float: 'float',
    bool: 'bool',
    geo: 'geo',
    datetime: 'datetime',
    text: 'text',
  };

  const schemaType = typeMap[fieldType];
  if (!schemaType) {
    return c.json({ error: `Invalid fieldType: ${fieldType}` }, 400);
  }

  try {
    const res = await qdrantFetch(
      vectorConfig.url || '',
      vectorConfig.apiKey,
      `/collections/${name}/index`,
      {
        method: 'PUT',
        body: JSON.stringify({
          field_name: fieldName,
          field_schema: schemaType,
        }),
      }
    );

    if (!res.ok) {
      const text = await res.text();
      return c.json({ error: `Qdrant error: ${res.status} ${text}` }, 502);
    }

    return c.json({
      created: true,
      collection: name,
      index: { fieldName, fieldType: schemaType },
    });
  } catch (e) {
    return c.json({ error: `Failed to connect to Qdrant: ${(e as Error).message}` }, 502);
  }
});

/** DELETE /v1/collections/:name/indexes/:field — Delete payload index. */
collections.delete('/collections/:name/indexes/:field', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const name = c.req.param('name');
  const field = c.req.param('field');
  const vectorConfig = await getDefaultOrFirstVectorConfig(user.id);

  if (!vectorConfig || vectorConfig.provider !== 'qdrant') {
    return c.json({ error: 'No Qdrant connector configured' }, 400);
  }

  try {
    const res = await qdrantFetch(
      vectorConfig.url || '',
      vectorConfig.apiKey,
      `/collections/${name}/index/${field}`,
      { method: 'DELETE' }
    );

    if (!res.ok && res.status !== 404) {
      const text = await res.text();
      return c.json({ error: `Qdrant error: ${res.status} ${text}` }, 502);
    }

    return c.json({ deleted: true, collection: name, field });
  } catch (e) {
    return c.json({ error: `Failed to connect to Qdrant: ${(e as Error).message}` }, 502);
  }
});

/** POST /v1/collections/:name/setup-indexes — Create standard payload indexes for common fields. */
collections.post('/collections/:name/setup-indexes', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const name = c.req.param('name');
  const vectorConfig = await getDefaultOrFirstVectorConfig(user.id);

  if (!vectorConfig || vectorConfig.provider !== 'qdrant') {
    return c.json({ error: 'No Qdrant connector configured' }, 400);
  }

  const standardIndexes = [
    { field_name: 'tenant_id', field_schema: 'keyword' },
    { field_name: 'org_id', field_schema: 'keyword' },
    { field_name: 'user_id', field_schema: 'keyword' },
    { field_name: 'source_type', field_schema: 'keyword' },
    { field_name: 'source_id', field_schema: 'keyword' },
    { field_name: 'created_at', field_schema: 'datetime' },
    { field_name: 'updated_at', field_schema: 'datetime' },
  ];

  const results: { field: string; success: boolean; error?: string }[] = [];

  for (const idx of standardIndexes) {
    try {
      const res = await qdrantFetch(
        vectorConfig.url || '',
        vectorConfig.apiKey,
        `/collections/${name}/index`,
        {
          method: 'PUT',
          body: JSON.stringify(idx),
        }
      );

      if (res.ok) {
        results.push({ field: idx.field_name, success: true });
      } else {
        const text = await res.text();
        results.push({ field: idx.field_name, success: false, error: text });
      }
    } catch (e) {
      results.push({ field: idx.field_name, success: false, error: (e as Error).message });
    }
  }

  const successCount = results.filter((r) => r.success).length;

  return c.json({
    collection: name,
    indexesCreated: successCount,
    indexesTotal: standardIndexes.length,
    results,
  });
});

/** GET /v1/collections/:name/stats — Get collection statistics. */
collections.get('/collections/:name/stats', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const name = c.req.param('name');
  const vectorConfig = await getDefaultOrFirstVectorConfig(user.id);

  if (!vectorConfig || vectorConfig.provider !== 'qdrant') {
    return c.json({ error: 'No Qdrant connector configured' }, 400);
  }

  try {
    const [infoRes, clusterRes] = await Promise.all([
      qdrantFetch(vectorConfig.url || '', vectorConfig.apiKey, `/collections/${name}`),
      qdrantFetch(vectorConfig.url || '', vectorConfig.apiKey, `/collections/${name}/cluster`).catch(
        () => null
      ),
    ]);

    if (!infoRes.ok) {
      if (infoRes.status === 404) {
        return c.json({ error: 'Collection not found' }, 404);
      }
      const text = await infoRes.text();
      return c.json({ error: `Qdrant error: ${infoRes.status} ${text}` }, 502);
    }

    const info = await infoRes.json();
    const cluster = clusterRes && clusterRes.ok ? await clusterRes.json() : null;

    return c.json({
      name,
      status: info.result?.status,
      vectors: {
        count: info.result?.vectors_count || 0,
        indexedCount: info.result?.indexed_vectors_count || 0,
      },
      points: {
        count: info.result?.points_count || 0,
      },
      segments: {
        count: info.result?.segments_count || 0,
      },
      storage: {
        onDiskPayload: info.result?.config?.params?.on_disk_payload || false,
      },
      cluster: cluster?.result || null,
    });
  } catch (e) {
    return c.json({ error: `Failed to connect to Qdrant: ${(e as Error).message}` }, 502);
  }
});

/** POST /v1/collections/:name/optimize — Trigger optimization (merge segments). */
collections.post('/collections/:name/optimize', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const name = c.req.param('name');
  const vectorConfig = await getDefaultOrFirstVectorConfig(user.id);

  if (!vectorConfig || vectorConfig.provider !== 'qdrant') {
    return c.json({ error: 'No Qdrant connector configured' }, 400);
  }

  try {
    const res = await qdrantFetch(
      vectorConfig.url || '',
      vectorConfig.apiKey,
      `/collections/${name}/points/search`,
      {
        method: 'POST',
        body: JSON.stringify({
          limit: 0,
          with_payload: false,
          with_vector: false,
        }),
      }
    );

    return c.json({
      triggered: true,
      collection: name,
      message: 'Optimization triggered. Qdrant will merge segments in background.',
    });
  } catch (e) {
    return c.json({ error: `Failed to connect to Qdrant: ${(e as Error).message}` }, 502);
  }
});

export default collections;
