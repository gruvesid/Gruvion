/**
 * Phase 2.3 — Knowledge Base: index articles into vector DB.
 * Stub: sets vector_indexed flag; implement actual embedding + upsert when vector/Qdrant is wired.
 */

import { getArticleById, setArticleVectorIndexed } from './knowledge';

export async function indexKnowledgeArticle(articleId: string, userId: string): Promise<{ success: boolean; error?: string }> {
  const article = await getArticleById(articleId, userId);
  if (!article) return { success: false, error: 'Article not found' };
  if (article.status !== 'published') {
    await setArticleVectorIndexed(articleId, userId, false);
    return { success: true };
  }
  // TODO: get default vector connector, embed (title + content), upsert to Qdrant with payload { source: 'knowledge', article_id, collection_id }
  await setArticleVectorIndexed(articleId, userId, false);
  return { success: true };
}

export async function removeKnowledgeArticleFromIndex(articleId: string, userId: string): Promise<{ success: boolean }> {
  await setArticleVectorIndexed(articleId, userId, false);
  // TODO: delete points by article_id in vector DB
  return { success: true };
}
