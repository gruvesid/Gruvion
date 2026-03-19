/**
 * Phase 2.3 — Knowledge Base: collections and articles (markdown).
 * Articles can be optionally indexed to vector DB via knowledge-index service.
 */

import { query } from './database';

function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'article';
}

// ─── Collections ───

export interface KnowledgeCollection {
  id: string;
  user_id: string;
  name: string;
  slug: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export async function listCollections(userId: string): Promise<KnowledgeCollection[]> {
  const { rows } = await query(
    'SELECT id, user_id, name, slug, description, created_at, updated_at FROM knowledge_collections WHERE user_id = ? ORDER BY name',
    [userId]
  );
  return rows as KnowledgeCollection[];
}

export async function getCollectionById(id: string, userId: string): Promise<KnowledgeCollection | null> {
  const { rows } = await query(
    'SELECT id, user_id, name, slug, description, created_at, updated_at FROM knowledge_collections WHERE id = ? AND user_id = ?',
    [id, userId]
  );
  const row = rows[0] as KnowledgeCollection | undefined;
  return row ?? null;
}

export async function createCollection(
  userId: string,
  data: { name: string; slug?: string; description?: string }
): Promise<KnowledgeCollection> {
  const slug = data.slug?.trim() || slugify(data.name);
  const { rows } = await query(
    `INSERT INTO knowledge_collections (user_id, name, slug, description) VALUES (?, ?, ?, ?)
     RETURNING id, user_id, name, slug, description, created_at, updated_at`,
    [userId, data.name.trim(), slug, data.description?.trim() || null]
  );
  const row = (rows as any[])[0];
  if (!row) throw new Error('Failed to create collection');
  return row as KnowledgeCollection;
}

export async function updateCollection(
  id: string,
  userId: string,
  data: { name?: string; slug?: string; description?: string }
): Promise<KnowledgeCollection | null> {
  const existing = await getCollectionById(id, userId);
  if (!existing) return null;
  const name = data.name !== undefined ? data.name.trim() : existing.name;
  const slug = data.slug !== undefined ? data.slug.trim() : existing.slug;
  const description = data.description !== undefined ? data.description.trim() : existing.description;
  await query(
    'UPDATE knowledge_collections SET name = ?, slug = ?, description = ?, updated_at = datetime(\'now\') WHERE id = ? AND user_id = ?',
    [name, slug, description ?? null, id, userId]
  );
  return getCollectionById(id, userId);
}

export async function deleteCollection(id: string, userId: string): Promise<boolean> {
  const { rowCount } = await query('DELETE FROM knowledge_collections WHERE id = ? AND user_id = ?', [id, userId]);
  return rowCount > 0;
}

// ─── Articles ───

export interface KnowledgeArticle {
  id: string;
  user_id: string;
  collection_id: string | null;
  title: string;
  slug: string;
  content: string;
  content_md: string | null;
  tags: string;
  status: string;
  vector_indexed: number;
  created_at: string;
  updated_at: string;
}

export async function listArticles(
  userId: string,
  opts: { collectionId?: string; status?: string; limit?: number; offset?: number } = {}
): Promise<KnowledgeArticle[]> {
  let sql = 'SELECT * FROM knowledge_articles WHERE user_id = ?';
  const params: unknown[] = [userId];
  if (opts.collectionId) {
    sql += ' AND collection_id = ?';
    params.push(opts.collectionId);
  }
  if (opts.status) {
    sql += ' AND status = ?';
    params.push(opts.status);
  }
  sql += ' ORDER BY updated_at DESC';
  const limit = Math.min(100, opts.limit ?? 50);
  const offset = opts.offset ?? 0;
  sql += ` LIMIT ? OFFSET ?`;
  params.push(limit, offset);
  const { rows } = await query(sql, params);
  return rows as KnowledgeArticle[];
}

export async function getArticleById(id: string, userId: string): Promise<KnowledgeArticle | null> {
  const { rows } = await query('SELECT * FROM knowledge_articles WHERE id = ? AND user_id = ?', [id, userId]);
  const row = rows[0] as KnowledgeArticle | undefined;
  return row ?? null;
}

export async function createArticle(
  userId: string,
  data: {
    collection_id?: string | null;
    title: string;
    slug?: string;
    content?: string;
    content_md?: string;
    tags?: string[];
    status?: string;
  }
): Promise<KnowledgeArticle> {
  const slug = data.slug?.trim() || slugify(data.title);
  const content = data.content ?? '';
  const contentMd = data.content_md ?? null;
  const tagsJson = JSON.stringify(Array.isArray(data.tags) ? data.tags : []);
  const status = data.status === 'published' ? 'published' : 'draft';
  if (data.collection_id) {
    const col = await getCollectionById(data.collection_id, userId);
    if (!col) throw new Error('Collection not found');
  }
  const { rows } = await query(
    `INSERT INTO knowledge_articles (user_id, collection_id, title, slug, content, content_md, tags, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING *`,
    [userId, data.collection_id ?? null, data.title.trim(), slug, content, contentMd, tagsJson, status]
  );
  const row = (rows as any[])[0];
  if (!row) throw new Error('Failed to create article');
  return row as KnowledgeArticle;
}

export async function updateArticle(
  id: string,
  userId: string,
  data: {
    collection_id?: string | null;
    title?: string;
    slug?: string;
    content?: string;
    content_md?: string;
    tags?: string[];
    status?: string;
  }
): Promise<KnowledgeArticle | null> {
  const existing = await getArticleById(id, userId);
  if (!existing) return null;
  if (data.collection_id !== undefined && data.collection_id) {
    const col = await getCollectionById(data.collection_id, userId);
    if (!col) throw new Error('Collection not found');
  }
  const title = data.title !== undefined ? data.title.trim() : existing.title;
  const slug = data.slug !== undefined ? data.slug.trim() : slugify(title);
  const content = data.content !== undefined ? data.content : existing.content;
  const contentMd = data.content_md !== undefined ? data.content_md : existing.content_md;
  const tags = data.tags !== undefined ? JSON.stringify(data.tags) : existing.tags;
  const status = data.status === 'published' ? 'published' : data.status === 'draft' ? 'draft' : existing.status;
  const collectionId = data.collection_id !== undefined ? data.collection_id : existing.collection_id;
  await query(
    `UPDATE knowledge_articles SET collection_id = ?, title = ?, slug = ?, content = ?, content_md = ?, tags = ?, status = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
    [collectionId, title, slug, content, contentMd, tags, status, id, userId]
  );
  return getArticleById(id, userId);
}

export async function deleteArticle(id: string, userId: string): Promise<boolean> {
  const { rowCount } = await query('DELETE FROM knowledge_articles WHERE id = ? AND user_id = ?', [id, userId]);
  return rowCount > 0;
}

/** Mark article as vector-indexed (called by indexer). */
export async function setArticleVectorIndexed(id: string, userId: string, indexed: boolean): Promise<void> {
  await query(
    'UPDATE knowledge_articles SET vector_indexed = ?, updated_at = datetime(\'now\') WHERE id = ? AND user_id = ?',
    [indexed ? 1 : 0, id, userId]
  );
}

// ─── Go Links ───

export interface GoLink {
  id: string;
  user_id: string;
  slug: string;
  article_id: string | null;
  target_url: string | null;
  description: string | null;
  click_count: number;
  created_at: string;
  updated_at: string;
}

export async function listGoLinks(userId: string): Promise<GoLink[]> {
  const { rows } = await query(
    `SELECT gl.*, ka.title as article_title 
     FROM knowledge_go_links gl 
     LEFT JOIN knowledge_articles ka ON gl.article_id = ka.id 
     WHERE gl.user_id = ? 
     ORDER BY gl.slug`,
    [userId]
  );
  return rows as GoLink[];
}

export async function getGoLinkBySlug(slug: string): Promise<(GoLink & { article_title?: string }) | null> {
  const { rows } = await query(
    `SELECT gl.*, ka.title as article_title 
     FROM knowledge_go_links gl 
     LEFT JOIN knowledge_articles ka ON gl.article_id = ka.id 
     WHERE gl.slug = ?`,
    [slug.toLowerCase()]
  );
  const row = rows[0] as (GoLink & { article_title?: string }) | undefined;
  return row ?? null;
}

export async function getGoLinkById(id: string, userId: string): Promise<GoLink | null> {
  const { rows } = await query(
    'SELECT * FROM knowledge_go_links WHERE id = ? AND user_id = ?',
    [id, userId]
  );
  const row = rows[0] as GoLink | undefined;
  return row ?? null;
}

export async function createGoLink(
  userId: string,
  data: { slug: string; articleId?: string; targetUrl?: string; description?: string }
): Promise<GoLink> {
  const slug = data.slug.toLowerCase().trim().replace(/[^a-z0-9-_]/g, '-');
  if (!slug) throw new Error('Invalid slug');
  if (!data.articleId && !data.targetUrl) {
    throw new Error('Either articleId or targetUrl is required');
  }
  if (data.articleId) {
    const article = await getArticleById(data.articleId, userId);
    if (!article) throw new Error('Article not found');
  }
  const { rows } = await query(
    `INSERT INTO knowledge_go_links (user_id, slug, article_id, target_url, description)
     VALUES (?, ?, ?, ?, ?)
     RETURNING *`,
    [userId, slug, data.articleId ?? null, data.targetUrl ?? null, data.description ?? null]
  );
  const row = (rows as any[])[0];
  if (!row) throw new Error('Failed to create go link');
  return row as GoLink;
}

export async function updateGoLink(
  id: string,
  userId: string,
  data: { slug?: string; articleId?: string; targetUrl?: string; description?: string }
): Promise<GoLink | null> {
  const existing = await getGoLinkById(id, userId);
  if (!existing) return null;
  const slug = data.slug !== undefined 
    ? data.slug.toLowerCase().trim().replace(/[^a-z0-9-_]/g, '-') 
    : existing.slug;
  const articleId = data.articleId !== undefined ? data.articleId : existing.article_id;
  const targetUrl = data.targetUrl !== undefined ? data.targetUrl : existing.target_url;
  const description = data.description !== undefined ? data.description : existing.description;
  if (articleId) {
    const article = await getArticleById(articleId, userId);
    if (!article) throw new Error('Article not found');
  }
  await query(
    `UPDATE knowledge_go_links SET slug = ?, article_id = ?, target_url = ?, description = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
    [slug, articleId, targetUrl, description, id, userId]
  );
  return getGoLinkById(id, userId);
}

export async function deleteGoLink(id: string, userId: string): Promise<boolean> {
  const { rowCount } = await query('DELETE FROM knowledge_go_links WHERE id = ? AND user_id = ?', [id, userId]);
  return rowCount > 0;
}

export async function incrementGoLinkClickCount(slug: string): Promise<void> {
  await query(
    'UPDATE knowledge_go_links SET click_count = click_count + 1 WHERE slug = ?',
    [slug.toLowerCase()]
  );
}

export async function resolveGoLink(slug: string): Promise<{ type: 'article' | 'url'; target: string } | null> {
  const link = await getGoLinkBySlug(slug);
  if (!link) return null;
  await incrementGoLinkClickCount(slug);
  if (link.article_id) {
    return { type: 'article', target: `/knowledge/articles/${link.article_id}` };
  }
  if (link.target_url) {
    return { type: 'url', target: link.target_url };
  }
  return null;
}
