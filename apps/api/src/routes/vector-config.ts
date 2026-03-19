import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import {
  createVectorConfig,
  getVectorConfigsByUser,
  getDefaultVectorConfig,
  getVectorConfigByIdWithKey,
  updateVectorConfig,
  setDefaultVectorConfig,
  deleteVectorConfig,
} from '../services/vector-config';
import { testVectorConnection } from '../services/ai';

const vectorConfig = new Hono();

vectorConfig.get('/api/vector/configs', authMiddleware, async (c) => {
  const user = c.get('user');
  const configs = await getVectorConfigsByUser(user.id);
  return c.json({
    configs: configs.map((cfg: any) => ({
      id: cfg.id,
      provider: cfg.provider,
      url: cfg.url,
      displayName: cfg.display_name,
      embeddingModel: cfg.embedding_model ?? null,
      vectorSize: cfg.vector_size ?? null,
      isDefault: cfg.is_default === 1 || cfg.is_default === true,
      createdAt: cfg.created_at,
    })),
  });
});

vectorConfig.get('/api/vector/default', authMiddleware, async (c) => {
  const user = c.get('user');
  const config = await getDefaultVectorConfig(user.id);
  if (!config) {
    return c.json({ config: null });
  }
  return c.json({
    config: {
      id: config.id,
      provider: config.provider,
      url: config.url,
      displayName: config.displayName,
      embeddingModel: config.embeddingModel ?? null,
      vectorSize: config.vectorSize ?? null,
    },
  });
});

vectorConfig.post('/api/vector/configs', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const body = await c.req.json();
    const { provider, apiKey, url, displayName, embeddingModel, vectorSize, isDefault } = body;

    if (!provider) {
      return c.json({ error: 'provider is required' }, 400);
    }
    // Pinecone always requires API key; Qdrant only requires it for Cloud (not needed for local/self-hosted)
    if (provider === 'pinecone' && !apiKey) {
      return c.json({ error: 'Pinecone requires an API key' }, 400);
    }

    const validProviders = ['pinecone', 'qdrant'];
    if (!validProviders.includes(provider)) {
      return c.json({ error: `Invalid provider. Must be one of: ${validProviders.join(', ')}` }, 400);
    }

    if (provider === 'qdrant' && !url?.trim()) {
      return c.json({ error: 'Qdrant requires a URL (e.g. http://localhost:6333 or https://xxx.qdrant.io)' }, 400);
    }
    if (provider === 'pinecone' && !url?.trim()) {
      return c.json({ error: 'Pinecone requires the index host URL from your Pinecone console (e.g. xxx.svc.region.pinecone.io)' }, 400);
    }

    const config = await createVectorConfig({
      userId: user.id,
      provider,
      apiKey: (apiKey || '').trim(),
      url: url?.trim() || undefined,
      displayName: displayName?.trim(),
      embeddingModel: embeddingModel?.trim() || null,
      vectorSize: vectorSize != null ? Number(vectorSize) : null,
      isDefault,
    });

    return c.json({
      config: {
        id: config.id,
        provider: config.provider,
        url: config.url,
        displayName: config.display_name,
        embeddingModel: (config as any).embedding_model ?? null,
        vectorSize: (config as any).vector_size ?? null,
        isDefault: config.is_default === 1 || config.is_default === true,
      },
    });
  } catch (error: any) {
    console.error('Create vector config error:', error);
    return c.json({ error: error.message || 'Failed to create vector config' }, 500);
  }
});

vectorConfig.put('/api/vector/configs/:id', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const id = c.req.param('id');
    const body = await c.req.json();
    const { provider, apiKey, url, displayName, embeddingModel, vectorSize } = body;

    await updateVectorConfig(id, user.id, {
      provider,
      apiKey,
      url,
      displayName,
      embeddingModel: embeddingModel !== undefined ? (embeddingModel?.trim() || null) : undefined,
      vectorSize: vectorSize !== undefined ? (vectorSize != null ? Number(vectorSize) : null) : undefined,
    });
    return c.json({ message: 'Config updated' });
  } catch (error: any) {
    console.error('Update vector config error:', error);
    return c.json({ error: error.message || 'Failed to update config' }, 500);
  }
});

vectorConfig.post('/api/vector/configs/:id/default', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const id = c.req.param('id');

    await setDefaultVectorConfig(id, user.id);
    return c.json({ message: 'Default config updated' });
  } catch (error: any) {
    console.error('Set default vector config error:', error);
    return c.json({ error: error.message || 'Failed to set default' }, 500);
  }
});

vectorConfig.delete('/api/vector/configs/:id', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const id = c.req.param('id');

    await deleteVectorConfig(id, user.id);
    return c.json({ message: 'Config deleted' });
  } catch (error: any) {
    console.error('Delete vector config error:', error);
    return c.json({ error: error.message || 'Failed to delete config' }, 500);
  }
});

// Test connection with form data (before saving)
vectorConfig.post('/api/vector/test', authMiddleware, async (c) => {
  try {
    const body = await c.req.json();
    const { provider, apiKey, url } = body;

    if (!provider) {
      return c.json({ success: false, error: 'provider is required' }, 400);
    }
    if (provider === 'pinecone' && !apiKey) {
      return c.json({ success: false, error: 'Pinecone requires an API key' }, 400);
    }
    const validProviders = ['pinecone', 'qdrant'];
    if (!validProviders.includes(provider)) {
      return c.json({ success: false, error: `Invalid provider. Must be one of: ${validProviders.join(', ')}` }, 400);
    }
    if (provider === 'qdrant' && !url?.trim()) {
      return c.json({ success: false, error: 'Qdrant requires a URL (e.g. http://localhost:6333)' }, 400);
    }
    if (provider === 'pinecone' && !url?.trim()) {
      return c.json({ success: false, error: 'Pinecone requires the index host URL' }, 400);
    }

    const result = await testVectorConnection({
      provider,
      apiKey: (apiKey || '').trim(),
      url: url?.trim() || undefined,
    });

    if (result.success) {
      return c.json({
        success: true,
        message: `Connected. ${(result.collections?.length ?? 0)} collection(s) or namespace(s) found.`,
        collections: result.collections,
      });
    }
    return c.json({ success: false, error: result.error || 'Connection failed' }, 400);
  } catch (error: any) {
    console.error('Vector test error:', error);
    return c.json({ success: false, error: error.message || 'Test failed' }, 500);
  }
});

// Test saved config by id
vectorConfig.post('/api/vector/configs/:id/test', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const id = c.req.param('id');

    const config = await getVectorConfigByIdWithKey(id, user.id);
    if (!config) {
      return c.json({ success: false, error: 'Config not found' }, 404);
    }

    const result = await testVectorConnection({
      provider: config.provider,
      apiKey: config.apiKey,
      url: config.url ?? undefined,
    });

    if (result.success) {
      return c.json({
        success: true,
        message: `Connected. ${(result.collections?.length ?? 0)} collection(s) or namespace(s) found.`,
        collections: result.collections,
      });
    }
    return c.json({ success: false, error: result.error || 'Connection failed' }, 400);
  } catch (error: any) {
    console.error('Vector config test error:', error);
    return c.json({ success: false, error: error.message || 'Test failed' }, 500);
  }
});

export default vectorConfig;
