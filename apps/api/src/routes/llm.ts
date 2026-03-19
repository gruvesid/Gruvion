import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { query } from '../services/database';
import {
  createLLMConfig,
  getLLMConfigsByUser,
  getDefaultLLMConfig,
  updateLLMConfig,
  setDefaultLLMConfig,
  deleteLLMConfig,
} from '../services/llm';

const llm = new Hono();

// List user's LLM configs
llm.get('/api/llm/configs', authMiddleware, async (c) => {
  const user = c.get('user');
  const configs = await getLLMConfigsByUser(user.id);
  return c.json({
    configs: configs.map((cfg: any) => ({
      id: cfg.id,
      provider: cfg.provider,
      model: cfg.model,
      displayName: cfg.display_name,
      isDefault: cfg.is_default === 1 || cfg.is_default === true,
      createdAt: cfg.created_at,
    })),
  });
});

// Get default LLM config (used by AI service calls)
llm.get('/api/llm/default', authMiddleware, async (c) => {
  const user = c.get('user');
  const config = await getDefaultLLMConfig(user.id);
  if (!config) {
    return c.json({ config: null });
  }
  return c.json({
    config: {
      id: config.id,
      provider: config.provider,
      model: config.model,
      displayName: config.displayName,
    },
  });
});

// Add new LLM config
llm.post('/api/llm/configs', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const body = await c.req.json();
    const { provider, apiKey, model, displayName, isDefault } = body;

    if (!provider || !apiKey || !model) {
      return c.json({ error: 'provider, apiKey, and model are required' }, 400);
    }

    const validProviders = ['openai', 'anthropic', 'cohere', 'gemini'];
    if (!validProviders.includes(provider)) {
      return c.json({ error: `Invalid provider. Must be one of: ${validProviders.join(', ')}` }, 400);
    }

    const config = await createLLMConfig({
      userId: user.id,
      provider,
      apiKey,
      model,
      displayName,
      isDefault,
    });

    return c.json({
      config: {
        id: config.id,
        provider: config.provider,
        model: config.model,
        displayName: config.display_name,
        isDefault: config.is_default === 1 || config.is_default === true,
      },
    });
  } catch (error: any) {
    console.error('Create LLM config error:', error);
    return c.json({ error: error.message || 'Failed to create LLM config' }, 500);
  }
});

// Update LLM config
llm.put('/api/llm/configs/:id', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const id = c.req.param('id');
    const body = await c.req.json();
    const { provider, apiKey, model, displayName } = body;

    await updateLLMConfig(id, user.id, { provider, apiKey, model, displayName });
    return c.json({ message: 'Config updated' });
  } catch (error: any) {
    console.error('Update LLM config error:', error);
    return c.json({ error: error.message || 'Failed to update config' }, 500);
  }
});

// Set default LLM config
llm.post('/api/llm/configs/:id/default', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const id = c.req.param('id');

    await setDefaultLLMConfig(id, user.id);
    return c.json({ message: 'Default config updated' });
  } catch (error: any) {
    console.error('Set default LLM config error:', error);
    return c.json({ error: error.message || 'Failed to set default' }, 500);
  }
});

// Test API key (makes a lightweight call to validate the key)
llm.post('/api/llm/test', authMiddleware, async (c) => {
  try {
    const { provider, apiKey, model } = await c.req.json();

    if (!provider || !apiKey || !model) {
      return c.json({ success: false, error: 'provider, apiKey, and model are required' }, 400);
    }

    const PROVIDER_ENDPOINTS: Record<string, string> = {
      openai: 'https://api.openai.com/v1',
      anthropic: 'https://api.anthropic.com/v1',
      cohere: 'https://api.cohere.com/compatibility/v1',
      gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
    };

    const baseUrl = PROVIDER_ENDPOINTS[provider];
    if (!baseUrl) {
      return c.json({ success: false, error: 'Unknown provider' }, 400);
    }

    // Make a minimal chat completion request to verify the key + model work
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    };
    if (provider === 'anthropic') {
      headers['anthropic-version'] = '2023-06-01';
    }

    // o1/o3 reasoning models use max_completion_tokens; all others use max_tokens
    const isReasoningModel = /^(o1|o3)(-|$)/.test(model);
    const tokenParam = isReasoningModel ? { max_completion_tokens: 5 } : { max_tokens: 5 };

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Hi' }],
        ...tokenParam,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      let errMsg = `API returned ${res.status}`;
      try {
        const parsed = JSON.parse(body);
        errMsg = parsed.error?.message || parsed.message || errMsg;
      } catch { /* use default */ }
      return c.json({ success: false, error: errMsg });
    }

    return c.json({ success: true });
  } catch (error: any) {
    console.error('LLM test error:', error);
    return c.json({ success: false, error: error.message || 'Connection failed' });
  }
});

// Delete LLM config
llm.delete('/api/llm/configs/:id', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const id = c.req.param('id');

    await deleteLLMConfig(id, user.id);
    return c.json({ message: 'Config deleted' });
  } catch (error: any) {
    console.error('Delete LLM config error:', error);
    return c.json({ error: error.message || 'Failed to delete config' }, 500);
  }
});

// ─── Task Routing ─────────────────────────────────────────────────────────────
// Stored as JSON in system_settings key 'llm_task_routing_<userId>'

llm.get('/api/llm/routing', authMiddleware, async (c) => {
  const user = c.get('user');
  try {
    const res = await query(
      `SELECT value FROM system_settings WHERE key = ?`,
      [`llm_task_routing_${user.id}`]
    );
    const routing = res.rows[0] ? JSON.parse((res.rows[0] as any).value) : {};
    return c.json({ routing });
  } catch {
    return c.json({ routing: {} });
  }
});

llm.put('/api/llm/routing', authMiddleware, async (c) => {
  const user = c.get('user');
  const { routing } = await c.req.json();
  const key = `llm_task_routing_${user.id}`;
  const value = JSON.stringify(routing || {});
  await query(
    `INSERT INTO system_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value]
  ).catch(() => {});
  return c.json({ ok: true });
});

// ─── Fix Loop ─────────────────────────────────────────────────────────────────

llm.get('/api/llm/fix-loop', authMiddleware, async (c) => {
  const user = c.get('user');
  try {
    const res = await query(
      `SELECT value FROM system_settings WHERE key = ?`,
      [`llm_fix_loop_${user.id}`]
    );
    const fixLoop = res.rows[0] ? JSON.parse((res.rows[0] as any).value) : { maxRetries: 3, escalateAfter: 2, escalationConfigId: '' };
    return c.json({ fixLoop });
  } catch {
    return c.json({ fixLoop: { maxRetries: 3, escalateAfter: 2, escalationConfigId: '' } });
  }
});

llm.put('/api/llm/fix-loop', authMiddleware, async (c) => {
  const user = c.get('user');
  const { fixLoop } = await c.req.json();
  const key = `llm_fix_loop_${user.id}`;
  const value = JSON.stringify(fixLoop || {});
  await query(
    `INSERT INTO system_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value]
  ).catch(() => {});
  return c.json({ ok: true });
});

export default llm;
