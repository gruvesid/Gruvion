/**
 * Index to Qdrant via raw HTTP only (no Python qdrant_client).
 * Sends only id, vector, payload per point to avoid "sparse_vectors - Extra inputs are not permitted".
 */

const VECTOR_SIZE = 1536;

function qdrantBaseUrl(url: string): string {
  let base = (url || '').trim().replace(/\/$/, '');
  if (base.includes('cloud.qdrant.io') && !base.includes(':6333') && base.split(':').length === 2) {
    base = base + ':6333';
  }
  return base;
}

export async function qdrantEnsureCollection(
  baseUrl: string,
  apiKey: string | null,
  collectionName: string,
  vectorSize: number = VECTOR_SIZE
): Promise<void> {
  const url = `${qdrantBaseUrl(baseUrl)}/collections/${collectionName}`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers['api-key'] = apiKey;

  const getRes = await fetch(url, { method: 'GET', headers });
  if (getRes.ok) return;
  if (getRes.status !== 404) {
    const text = await getRes.text();
    throw new Error(`Qdrant get collection failed: ${getRes.status} ${text}`);
  }

  const createBody = JSON.stringify({ vectors: { size: vectorSize, distance: 'Cosine' } });
  const putRes = await fetch(url, { method: 'PUT', headers, body: createBody });
  if (!putRes.ok) {
    const text = await putRes.text();
    throw new Error(`Qdrant create collection failed: ${putRes.status} ${text}`);
  }
}

/** Point for upsert: only id, vector, payload (no sparse_vectors). */
export interface QdrantPoint {
  id: string;
  vector: number[];
  payload: Record<string, unknown>;
}

// Qdrant Cloud has a 32 MB request body limit. Batch to stay well under it.
const QDRANT_BATCH_SIZE = 50;

export async function qdrantPutPoints(
  baseUrl: string,
  apiKey: string | null,
  collectionName: string,
  points: QdrantPoint[],
  wait: boolean = true
): Promise<void> {
  const url = `${qdrantBaseUrl(baseUrl)}/collections/${collectionName}/points${wait ? '?wait=true' : ''}`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers['api-key'] = apiKey;

  for (let i = 0; i < points.length; i += QDRANT_BATCH_SIZE) {
    const batch = points.slice(i, i + QDRANT_BATCH_SIZE);
    const body = JSON.stringify({
      points: batch.map((p) => ({
        id: p.id,
        vector: p.vector,
        payload: p.payload,
      })),
    });

    const res = await fetch(url, { method: 'PUT', headers, body });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Qdrant upsert failed: ${res.status} ${text}`);
    }
  }
}

export async function qdrantDeleteCollection(
  baseUrl: string,
  apiKey: string | null,
  collectionName: string
): Promise<void> {
  const url = `${qdrantBaseUrl(baseUrl)}/collections/${collectionName}`;
  const headers: Record<string, string> = {};
  if (apiKey) headers['api-key'] = apiKey;

  const res = await fetch(url, { method: 'DELETE', headers });
  if (res.ok || res.status === 404) return;
  const text = await res.text();
  throw new Error(`Qdrant delete collection failed: ${res.status} ${text}`);
}

import { createHash } from 'crypto';

/** Deterministic UUID-like id from string (for stable point ids). */
export function pointIdFromString(logicalId: string): string {
  const h = createHash('sha256').update(logicalId).digest();
  const hex = h.toString('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
