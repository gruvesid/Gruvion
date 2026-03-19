import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { query } from '../services/database';
import { getOrgById } from '../services/org';
import { chatWithAI, AI_SERVICE_URL } from '../services/ai';
import { getDefaultLLMConfig } from '../services/llm';
import { logLLMUsage } from '../services/llm-usage';

const chat = new Hono();

// Send chat message
chat.post('/api/chat', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const { message, orgId, sessionId, targetCrm } = body;

  if (!message || !orgId) {
    return c.json({ error: 'Message and orgId are required' }, 400);
  }

  const org = await getOrgById(orgId, user.id);
  if (!org) {
    return c.json({ error: 'Org not found' }, 404);
  }

  let currentSessionId = sessionId;

  // Create new session if needed
  if (!currentSessionId) {
    const sessionResult = await query(
      `INSERT INTO chat_sessions (user_id, org_id, title) VALUES ($1, $2, $3) RETURNING id`,
      [user.id, orgId, message.substring(0, 100)]
    );
    currentSessionId = sessionResult.rows[0].id;
  }

  // Save user message
  await query(
    'INSERT INTO chat_messages (session_id, role, content) VALUES ($1, $2, $3)',
    [currentSessionId, 'user', message]
  );

  // Load conversation history
  const historyResult = await query(
    'SELECT role, content FROM chat_messages WHERE session_id = $1 ORDER BY created_at ASC LIMIT 20',
    [currentSessionId]
  );
  const history = historyResult.rows;

  try {
    // Fetch user's default LLM config
    const llmConfig = await getDefaultLLMConfig(user.id);

    const startTime = Date.now();
    const aiResponse = await chatWithAI({
      orgId,
      message,
      history,
      targetCrm,
      llmConfig,
      orgName: org?.org_name,
      userId: user.id,
    });
    const durationMs = Date.now() - startTime;

    // Log LLM usage
    const usage = aiResponse.usage;
    logLLMUsage({
      userId: user.id,
      orgId,
      callType: 'chat',
      provider: llmConfig?.provider || 'openai',
      model: usage?.model || llmConfig?.model || 'unknown',
      inputTokens: usage?.input_tokens || 0,
      outputTokens: usage?.output_tokens || 0,
      durationMs,
      metadata: { sessionId: currentSessionId },
    });

    // Save assistant response
    await query(
      'INSERT INTO chat_messages (session_id, role, content, sources) VALUES ($1, $2, $3, $4)',
      [currentSessionId, 'assistant', aiResponse.response, JSON.stringify(aiResponse.sources || [])]
    );

    return c.json({
      response: aiResponse.response,
      sessionId: currentSessionId,
      sources: aiResponse.sources || [],
    });
  } catch (error: any) {
    console.error('AI chat error:', error);

    // Log error usage
    const llmConfig = await getDefaultLLMConfig(user.id).catch(() => null);
    logLLMUsage({
      userId: user.id,
      orgId,
      callType: 'chat',
      provider: llmConfig?.provider || 'openai',
      model: llmConfig?.model || 'unknown',
      status: 'error',
      errorMessage: error.message,
    });

    return c.json({
      response: 'Sorry, the AI service is currently unavailable. Please try again later.',
      sessionId: currentSessionId,
      sources: [],
    });
  }
});

// Streaming chat message (SSE)
chat.post('/api/chat/stream', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const { message, orgId, sessionId, targetCrm } = body;

  if (!message || !orgId) {
    return c.json({ error: 'Message and orgId are required' }, 400);
  }

  const org = await getOrgById(orgId, user.id);
  if (!org) {
    return c.json({ error: 'Org not found' }, 404);
  }

  let currentSessionId = sessionId;

  // Create new session if needed
  if (!currentSessionId) {
    const sessionResult = await query(
      `INSERT INTO chat_sessions (user_id, org_id, title) VALUES ($1, $2, $3) RETURNING id`,
      [user.id, orgId, message.substring(0, 100)]
    );
    currentSessionId = sessionResult.rows[0].id;
  }

  // Save user message
  await query(
    'INSERT INTO chat_messages (session_id, role, content) VALUES ($1, $2, $3)',
    [currentSessionId, 'user', message]
  );

  // Load conversation history
  const historyResult = await query(
    'SELECT role, content FROM chat_messages WHERE session_id = $1 ORDER BY created_at ASC LIMIT 20',
    [currentSessionId]
  );
  const history = historyResult.rows;

  // Fetch user's default LLM config
  const llmConfig = await getDefaultLLMConfig(user.id);
  const startTime = Date.now();

  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        org_id: orgId,
        message,
        history,
        target_crm: targetCrm || 'dynamics365',
        ...(llmConfig && {
          llm_provider: llmConfig.provider,
          llm_api_key: llmConfig.apiKey,
          llm_model: llmConfig.model,
        }),
        ...(org?.org_name && { org_name: org.org_name }),
      }),
    });

    if (!aiRes.ok || !aiRes.body) {
      throw new Error(`AI Service error: ${aiRes.status}`);
    }

    // Intercept stream to accumulate content for DB save
    let fullContent = '';
    let sources: any[] = [];
    let usage: any = null;

    const reader = aiRes.body.getReader();
    const decoder = new TextDecoder();

    const stream = new ReadableStream({
      async start(controller) {
        // First, send the sessionId as a metadata event
        controller.enqueue(
          new TextEncoder().encode(
            `data: ${JSON.stringify({ type: 'session', sessionId: currentSessionId })}\n\n`
          )
        );

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            // Forward chunk to client
            controller.enqueue(value);

            // Parse SSE lines for DB accumulation
            const text = decoder.decode(value, { stream: true });
            const lines = text.split('\n');
            for (const line of lines) {
              if (!line.startsWith('data: ')) continue;
              try {
                const data = JSON.parse(line.slice(6));
                if (data.type === 'chunk' && data.content) {
                  fullContent += data.content;
                }
                if (data.type === 'sources') {
                  sources = data.sources || [];
                }
                if (data.type === 'done') {
                  usage = data.usage;
                  if (data.full_content) fullContent = data.full_content;
                }
              } catch {}
            }
          }

          // Stream ended — save assistant message to DB
          const durationMs = Date.now() - startTime;
          if (fullContent) {
            await query(
              'INSERT INTO chat_messages (session_id, role, content, sources) VALUES ($1, $2, $3, $4)',
              [currentSessionId, 'assistant', fullContent, JSON.stringify(sources)]
            );
          }

          // Log LLM usage
          logLLMUsage({
            userId: user.id,
            orgId,
            callType: 'chat',
            provider: llmConfig?.provider || 'openai',
            model: usage?.model || llmConfig?.model || 'unknown',
            inputTokens: usage?.input_tokens || 0,
            outputTokens: usage?.output_tokens || 0,
            durationMs,
            metadata: { sessionId: currentSessionId, streaming: true },
          });
        } catch (err: any) {
          controller.enqueue(
            new TextEncoder().encode(
              `data: ${JSON.stringify({ type: 'error', message: err.message })}\n\n`
            )
          );
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    });
  } catch (error: any) {
    console.error('AI chat stream error:', error);

    logLLMUsage({
      userId: user.id,
      orgId,
      callType: 'chat',
      provider: llmConfig?.provider || 'openai',
      model: llmConfig?.model || 'unknown',
      status: 'error',
      errorMessage: error.message,
    });

    return c.json({
      error: 'AI service unavailable. Please try again later.',
    }, 500);
  }
});

// Get chat sessions
chat.get('/api/chat/sessions', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.query('orgId');

  const result = await query(
    `SELECT id, title, created_at, updated_at FROM chat_sessions
     WHERE user_id = $1 ${orgId ? 'AND org_id = $2' : ''}
     ORDER BY updated_at DESC LIMIT 50`,
    orgId ? [user.id, orgId] : [user.id]
  );

  return c.json({ sessions: result.rows });
});

// Get messages for a session
chat.get('/api/chat/sessions/:sessionId/messages', authMiddleware, async (c) => {
  const user = c.get('user');
  const sessionId = c.req.param('sessionId');

  const sessionCheck = await query(
    'SELECT id FROM chat_sessions WHERE id = $1 AND user_id = $2',
    [sessionId, user.id]
  );
  if (sessionCheck.rows.length === 0) {
    return c.json({ error: 'Session not found' }, 404);
  }

  const result = await query(
    'SELECT id, role, content, sources, created_at FROM chat_messages WHERE session_id = $1 ORDER BY created_at ASC',
    [sessionId]
  );

  return c.json({ messages: result.rows });
});

export default chat;
