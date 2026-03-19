/**
 * Phase B.2: User Activity Tracking for Search Personalization
 * 
 * Tracks user activity to provide personalized search results:
 * - Recently viewed documents: +0.3 boost
 * - Team-authored documents: +0.2 boost (requires enterprise graph)
 * - Frequent source types: +0.15 boost
 * - Click-through signals: +0.15 boost
 */

import { query } from './database';

export type ActivityType = 'view' | 'edit' | 'search' | 'download' | 'share' | 'bookmark';
export type ResourceType = 'document' | 'article' | 'chunk' | 'file' | 'search_result';

export interface UserActivity {
  id: string;
  user_id: string;
  org_id: string | null;
  activity_type: ActivityType;
  resource_type: ResourceType;
  resource_id: string;
  resource_title: string | null;
  source_type: string | null;
  collection_name: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface PersonalizationSignals {
  recentlyViewed: string[];
  frequentSources: { source_type: string; score: number }[];
  clickedResults: { query: string; clicked_id: string }[];
}

export interface PersonalizationBoosts {
  documentBoosts: Record<string, number>;
  sourceBoosts: Record<string, number>;
}

// ─── Activity Recording ───

export async function recordActivity(
  userId: string,
  data: {
    activityType: ActivityType;
    resourceType: ResourceType;
    resourceId: string;
    resourceTitle?: string;
    sourceType?: string;
    collectionName?: string;
    orgId?: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await query(
    `INSERT INTO user_activity (user_id, org_id, activity_type, resource_type, resource_id, resource_title, source_type, collection_name, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      data.orgId ?? null,
      data.activityType,
      data.resourceType,
      data.resourceId,
      data.resourceTitle ?? null,
      data.sourceType ?? null,
      data.collectionName ?? null,
      JSON.stringify(data.metadata ?? {}),
    ]
  );

  // Update source preferences if we have a source type
  if (data.sourceType) {
    await updateSourcePreference(userId, data.sourceType);
  }
}

export async function recordClickSignal(
  userId: string,
  queryText: string,
  clickedId: string,
  clickedRank: number,
  sourceType?: string
): Promise<void> {
  await query(
    `INSERT INTO user_click_signals (user_id, query, clicked_id, clicked_rank, source_type)
     VALUES (?, ?, ?, ?, ?)`,
    [userId, queryText, clickedId, clickedRank, sourceType ?? null]
  );
}

async function updateSourcePreference(userId: string, sourceType: string): Promise<void> {
  // Upsert: increment access_count if exists, else insert
  const existing = await query(
    'SELECT id FROM user_source_preferences WHERE user_id = ? AND source_type = ?',
    [userId, sourceType]
  );
  if ((existing.rows as any[]).length > 0) {
    await query(
      `UPDATE user_source_preferences SET access_count = access_count + 1, last_accessed = datetime('now') 
       WHERE user_id = ? AND source_type = ?`,
      [userId, sourceType]
    );
  } else {
    await query(
      `INSERT INTO user_source_preferences (user_id, source_type, access_count) VALUES (?, ?, 1)`,
      [userId, sourceType]
    );
  }
}

// ─── Personalization Signal Retrieval ───

export async function getRecentlyViewed(
  userId: string,
  limit: number = 50,
  daysBack: number = 30
): Promise<string[]> {
  const { rows } = await query(
    `SELECT DISTINCT resource_id FROM user_activity 
     WHERE user_id = ? AND activity_type = 'view' 
       AND created_at > datetime('now', '-' || ? || ' days')
     ORDER BY created_at DESC
     LIMIT ?`,
    [userId, daysBack, limit]
  );
  return (rows as { resource_id: string }[]).map((r) => r.resource_id);
}

export async function getFrequentSources(
  userId: string,
  limit: number = 10
): Promise<{ source_type: string; access_count: number }[]> {
  const { rows } = await query(
    `SELECT source_type, access_count FROM user_source_preferences 
     WHERE user_id = ? 
     ORDER BY access_count DESC 
     LIMIT ?`,
    [userId, limit]
  );
  return rows as { source_type: string; access_count: number }[];
}

export async function getClickSignalsForQuery(
  userId: string,
  queryText: string,
  limit: number = 20
): Promise<{ clicked_id: string; clicked_rank: number }[]> {
  // Find clicks for similar queries (exact match or substring)
  const { rows } = await query(
    `SELECT clicked_id, clicked_rank FROM user_click_signals 
     WHERE user_id = ? AND (query = ? OR query LIKE '%' || ? || '%')
     ORDER BY created_at DESC 
     LIMIT ?`,
    [userId, queryText, queryText.substring(0, 20), limit]
  );
  return rows as { clicked_id: string; clicked_rank: number }[];
}

export async function getPersonalizationSignals(
  userId: string,
  queryText?: string
): Promise<PersonalizationSignals> {
  const [recentlyViewed, frequentSources, clickedResults] = await Promise.all([
    getRecentlyViewed(userId, 50, 30),
    getFrequentSources(userId, 10),
    queryText ? getClickSignalsForQuery(userId, queryText, 20) : Promise.resolve([]),
  ]);

  return {
    recentlyViewed,
    frequentSources: frequentSources.map((s) => ({
      source_type: s.source_type,
      score: Math.min(1, s.access_count / 50), // Normalize to 0-1
    })),
    clickedResults: clickedResults.map((c) => ({
      query: queryText || '',
      clicked_id: c.clicked_id,
    })),
  };
}

// ─── Personalization Boost Calculation ───

const BOOST_RECENTLY_VIEWED = 0.3;
const BOOST_FREQUENT_SOURCE = 0.15;
const BOOST_CLICK_SIGNAL = 0.15;

export function calculatePersonalizationBoosts(
  signals: PersonalizationSignals
): PersonalizationBoosts {
  const documentBoosts: Record<string, number> = {};
  const sourceBoosts: Record<string, number> = {};

  // Recently viewed boost
  for (const docId of signals.recentlyViewed) {
    documentBoosts[docId] = (documentBoosts[docId] || 0) + BOOST_RECENTLY_VIEWED;
  }

  // Click signal boost
  for (const click of signals.clickedResults) {
    documentBoosts[click.clicked_id] = (documentBoosts[click.clicked_id] || 0) + BOOST_CLICK_SIGNAL;
  }

  // Frequent source boost
  for (const source of signals.frequentSources) {
    sourceBoosts[source.source_type] = BOOST_FREQUENT_SOURCE * source.score;
  }

  return { documentBoosts, sourceBoosts };
}

export function applyPersonalizationBoosts(
  results: Array<{ source_id?: string; source_type?: string; score?: number; [key: string]: unknown }>,
  boosts: PersonalizationBoosts
): Array<{ source_id?: string; source_type?: string; score?: number; personalized_score?: number; [key: string]: unknown }> {
  return results.map((result) => {
    let boost = 0;

    // Document-specific boost
    const docId = result.source_id || result.id;
    if (docId && boosts.documentBoosts[docId as string]) {
      boost += boosts.documentBoosts[docId as string];
    }

    // Source type boost
    const sourceType = result.source_type;
    if (sourceType && boosts.sourceBoosts[sourceType]) {
      boost += boosts.sourceBoosts[sourceType];
    }

    const originalScore = result.score ?? 0;
    const personalizedScore = originalScore + boost;

    return {
      ...result,
      personalized_score: personalizedScore,
      personalization_boost: boost,
    };
  }).sort((a, b) => (b.personalized_score ?? 0) - (a.personalized_score ?? 0));
}

// ─── Cleanup (for privacy/GDPR) ───

export async function deleteUserActivity(userId: string): Promise<void> {
  await query('DELETE FROM user_activity WHERE user_id = ?', [userId]);
  await query('DELETE FROM user_click_signals WHERE user_id = ?', [userId]);
  await query('DELETE FROM user_source_preferences WHERE user_id = ?', [userId]);
}

export async function cleanupOldActivity(daysOld: number = 90): Promise<number> {
  const { rowCount: activityDeleted } = await query(
    `DELETE FROM user_activity WHERE created_at < datetime('now', '-' || ? || ' days')`,
    [daysOld]
  );
  const { rowCount: clicksDeleted } = await query(
    `DELETE FROM user_click_signals WHERE created_at < datetime('now', '-' || ? || ' days')`,
    [daysOld]
  );
  return activityDeleted + clicksDeleted;
}
