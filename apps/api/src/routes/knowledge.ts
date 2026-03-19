/**
 * Phase 2.3 — Knowledge Base API: collections and articles CRUD.
 * Phase 3.3 — Proxy for cross-app knowledge search (AI service).
 */

import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { requirePermission } from '../services/rbac';
import { AI_SERVICE_URL } from '../services/ai';
import {
  listCollections,
  getCollectionById,
  createCollection,
  updateCollection,
  deleteCollection,
  listArticles,
  getArticleById,
  createArticle,
  updateArticle,
  deleteArticle,
  listGoLinks,
  getGoLinkBySlug,
  createGoLink,
  updateGoLink,
  deleteGoLink,
  resolveGoLink,
} from '../services/knowledge';

const knowledge = new Hono();

// ─── Cross-app knowledge search (Phase 3.3 — proxy to AI service) ───

knowledge.post('/knowledge/search', authMiddleware, requirePermission('datasources:read'), async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const orgId = body.org_id ?? c.req.header('X-Org-Id');
  if (!orgId || typeof orgId !== 'string') {
    return c.json({ error: 'org_id is required (body or X-Org-Id)' }, 400);
  }
  try {
    const res = await fetch(`${AI_SERVICE_URL.replace(/\/$/, '')}/v1/knowledge/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: body.query ?? '',
        org_id: orgId,
        caller_app: body.caller_app ?? 'orbit',
        namespaces: body.namespaces ?? [],
        limit: typeof body.limit === 'number' ? Math.min(50, body.limit) : 10,
        filter_payload: body.filter_payload ?? {},
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return c.json(data.error ? { error: data.error } : data, res.status);
    return c.json(data);
  } catch (e: unknown) {
    return c.json({ error: (e as Error).message || 'Knowledge search failed' }, 500);
  }
});

// ─── Collections ───

knowledge.get('/knowledge/collections', authMiddleware, requirePermission('datasources:read'), async (c) => {
  const user = c.get('user');
  const collections = await listCollections(user.id);
  return c.json({
    collections: collections.map((col) => ({
      id: col.id,
      name: col.name,
      slug: col.slug,
      description: col.description,
      createdAt: col.created_at,
      updatedAt: col.updated_at,
    })),
  });
});

knowledge.get('/knowledge/collections/:id', authMiddleware, requirePermission('datasources:read'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const col = await getCollectionById(id, user.id);
  if (!col) return c.json({ error: 'Collection not found' }, 404);
  return c.json({
    id: col.id,
    name: col.name,
    slug: col.slug,
    description: col.description,
    createdAt: col.created_at,
    updatedAt: col.updated_at,
  });
});

knowledge.post('/knowledge/collections', authMiddleware, requirePermission('datasources:write'), async (c) => {
  try {
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const { name, slug, description } = body;
    if (!name || typeof name !== 'string' || !name.trim()) {
      return c.json({ error: 'name is required' }, 400);
    }
    const collection = await createCollection(user.id, {
      name: name.trim(),
      slug: typeof slug === 'string' ? slug.trim() : undefined,
      description: typeof description === 'string' ? description.trim() : undefined,
    });
    return c.json({
      collection: {
        id: collection.id,
        name: collection.name,
        slug: collection.slug,
        description: collection.description,
        createdAt: collection.created_at,
        updatedAt: collection.updated_at,
      },
    });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to create collection' }, 500);
  }
});

knowledge.patch('/knowledge/collections/:id', authMiddleware, requirePermission('datasources:write'), async (c) => {
  try {
    const user = c.get('user');
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => ({}));
    const { name, slug, description } = body;
    const collection = await updateCollection(id, user.id, {
      name: typeof name === 'string' ? name.trim() : undefined,
      slug: typeof slug === 'string' ? slug.trim() : undefined,
      description: typeof description === 'string' ? description.trim() : undefined,
    });
    if (!collection) return c.json({ error: 'Collection not found' }, 404);
    return c.json({
      collection: {
        id: collection.id,
        name: collection.name,
        slug: collection.slug,
        description: collection.description,
        updatedAt: collection.updated_at,
      },
    });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to update collection' }, 500);
  }
});

knowledge.delete('/knowledge/collections/:id', authMiddleware, requirePermission('datasources:write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const deleted = await deleteCollection(id, user.id);
  if (!deleted) return c.json({ error: 'Collection not found' }, 404);
  return c.json({ message: 'Collection deleted' });
});

// ─── Articles ───

knowledge.get('/knowledge/articles', authMiddleware, requirePermission('datasources:read'), async (c) => {
  const user = c.get('user');
  const collectionId = c.req.query('collectionId');
  const status = c.req.query('status');
  const limit = c.req.query('limit');
  const offset = c.req.query('offset');
  const articles = await listArticles(user.id, {
    collectionId: collectionId || undefined,
    status: status || undefined,
    limit: limit ? parseInt(limit, 10) : undefined,
    offset: offset ? parseInt(offset, 10) : undefined,
  });
  return c.json({
    articles: articles.map((a) => ({
      id: a.id,
      collectionId: a.collection_id,
      title: a.title,
      slug: a.slug,
      content: a.content,
      contentMd: a.content_md,
      tags: parseTags(a.tags),
      status: a.status,
      vectorIndexed: a.vector_indexed === 1,
      createdAt: a.created_at,
      updatedAt: a.updated_at,
    })),
  });
});

knowledge.get('/knowledge/articles/:id', authMiddleware, requirePermission('datasources:read'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const article = await getArticleById(id, user.id);
  if (!article) return c.json({ error: 'Article not found' }, 404);
  return c.json({
    id: article.id,
    collectionId: article.collection_id,
    title: article.title,
    slug: article.slug,
    content: article.content,
    contentMd: article.content_md,
    tags: parseTags(article.tags),
    status: article.status,
    vectorIndexed: article.vector_indexed === 1,
    createdAt: article.created_at,
    updatedAt: article.updated_at,
  });
});

knowledge.post('/knowledge/articles', authMiddleware, requirePermission('datasources:write'), async (c) => {
  try {
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const { collectionId, title, slug, content, contentMd, tags, status } = body;
    if (!title || typeof title !== 'string' || !title.trim()) {
      return c.json({ error: 'title is required' }, 400);
    }
    const article = await createArticle(user.id, {
      collection_id: collectionId ?? null,
      title: title.trim(),
      slug: typeof slug === 'string' ? slug.trim() : undefined,
      content: typeof content === 'string' ? content : '',
      content_md: typeof contentMd === 'string' ? contentMd : undefined,
      tags: Array.isArray(tags) ? tags : undefined,
      status: status === 'published' ? 'published' : undefined,
    });
    return c.json({
      article: toArticleResponse(article),
    });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to create article' }, 500);
  }
});

knowledge.patch('/knowledge/articles/:id', authMiddleware, requirePermission('datasources:write'), async (c) => {
  try {
    const user = c.get('user');
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => ({}));
    const { collectionId, title, slug, content, contentMd, tags, status } = body;
    const article = await updateArticle(id, user.id, {
      collection_id: collectionId !== undefined ? collectionId : undefined,
      title: typeof title === 'string' ? title.trim() : undefined,
      slug: typeof slug === 'string' ? slug.trim() : undefined,
      content: typeof content === 'string' ? content : undefined,
      content_md: typeof contentMd === 'string' ? contentMd : undefined,
      tags: Array.isArray(tags) ? tags : undefined,
      status: status === 'published' ? 'published' : status === 'draft' ? 'draft' : undefined,
    });
    if (!article) return c.json({ error: 'Article not found' }, 404);
    return c.json({ article: toArticleResponse(article) });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to update article' }, 500);
  }
});

knowledge.delete('/knowledge/articles/:id', authMiddleware, requirePermission('datasources:write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const deleted = await deleteArticle(id, user.id);
  if (!deleted) return c.json({ error: 'Article not found' }, 404);
  return c.json({ message: 'Article deleted' });
});

function parseTags(tags: string): string[] {
  if (!tags) return [];
  try {
    const parsed = JSON.parse(tags);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function toArticleResponse(a: { id: string; collection_id: string | null; title: string; slug: string; content: string; content_md: string | null; tags: string; status: string; vector_indexed: number; created_at: string; updated_at: string }) {
  return {
    id: a.id,
    collectionId: a.collection_id,
    title: a.title,
    slug: a.slug,
    content: a.content,
    contentMd: a.content_md,
    tags: parseTags(a.tags),
    status: a.status,
    vectorIndexed: a.vector_indexed === 1,
    createdAt: a.created_at,
    updatedAt: a.updated_at,
  };
}

// ─── Go Links ───

knowledge.get('/knowledge/go-links', authMiddleware, requirePermission('datasources:read'), async (c) => {
  const user = c.get('user');
  const links = await listGoLinks(user.id);
  return c.json({
    goLinks: links.map((link: any) => ({
      id: link.id,
      slug: link.slug,
      articleId: link.article_id,
      articleTitle: link.article_title,
      targetUrl: link.target_url,
      description: link.description,
      clickCount: link.click_count,
      createdAt: link.created_at,
      updatedAt: link.updated_at,
    })),
  });
});

knowledge.post('/knowledge/go-links', authMiddleware, requirePermission('datasources:write'), async (c) => {
  try {
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const { slug, articleId, targetUrl, description } = body;
    if (!slug || typeof slug !== 'string' || !slug.trim()) {
      return c.json({ error: 'slug is required' }, 400);
    }
    const link = await createGoLink(user.id, {
      slug: slug.trim(),
      articleId: articleId || undefined,
      targetUrl: targetUrl || undefined,
      description: description || undefined,
    });
    return c.json({
      goLink: {
        id: link.id,
        slug: link.slug,
        articleId: link.article_id,
        targetUrl: link.target_url,
        description: link.description,
        clickCount: link.click_count,
        createdAt: link.created_at,
      },
    });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to create go link' }, 400);
  }
});

knowledge.patch('/knowledge/go-links/:id', authMiddleware, requirePermission('datasources:write'), async (c) => {
  try {
    const user = c.get('user');
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => ({}));
    const { slug, articleId, targetUrl, description } = body;
    const link = await updateGoLink(id, user.id, {
      slug: slug || undefined,
      articleId: articleId !== undefined ? articleId : undefined,
      targetUrl: targetUrl !== undefined ? targetUrl : undefined,
      description: description !== undefined ? description : undefined,
    });
    if (!link) return c.json({ error: 'Go link not found' }, 404);
    return c.json({
      goLink: {
        id: link.id,
        slug: link.slug,
        articleId: link.article_id,
        targetUrl: link.target_url,
        description: link.description,
        clickCount: link.click_count,
        updatedAt: link.updated_at,
      },
    });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to update go link' }, 400);
  }
});

knowledge.delete('/knowledge/go-links/:id', authMiddleware, requirePermission('datasources:write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const deleted = await deleteGoLink(id, user.id);
  if (!deleted) return c.json({ error: 'Go link not found' }, 404);
  return c.json({ message: 'Go link deleted' });
});

// ─── Go Link Redirect (Public) ───
// This route should be mounted at /go/:slug in the main app

knowledge.get('/go/:slug', async (c) => {
  const slug = c.req.param('slug');
  const resolved = await resolveGoLink(slug);
  if (!resolved) {
    return c.json({ error: 'Go link not found' }, 404);
  }
  if (resolved.type === 'url') {
    return c.redirect(resolved.target, 302);
  }
  return c.redirect(resolved.target, 302);
});

export default knowledge;
