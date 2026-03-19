#!/usr/bin/env npx tsx
/**
 * Script: Connect to DB (metadata + synced data), then push to vector store (Qdrant).
 * Run from repo root: pnpm --filter api script:index-to-vector [options]
 * Or from apps/api: npx tsx scripts/index-to-vector.ts [options]
 *
 * When Connect Vector is Qdrant with URL set: uses direct HTTP (no AI service) to avoid
 * "sparse_vectors - Extra inputs are not permitted" from qdrant-client.
 *
 * Options:
 *   --orgId=<uuid>   Index this org only (salesforce_orgs.id)
 *   --userId=<uuid>  Use this user's vector config (default: org's user_id)
 *   --all            Index all orgs that have metadata
 *   --dry-run        Only list orgs and what would be indexed; do not call AI service
 */

import path from 'path';
import { config } from 'dotenv';

// Load repo root .env so AI_SERVICE_URL etc. are set
config({ path: path.resolve(__dirname, '../../.env') });

import { query } from '../src/services/database';
import { getOrgMetadata } from '../src/services/metadata-extractor';
import { getSyncedDataForOrg } from '../src/services/data-sync';
import { getDefaultOrFirstVectorConfig } from '../src/services/vector-config';
import { deleteOrgVectors, indexMetadata, indexWisdom, getEmbeddings } from '../src/services/ai';
import {
  qdrantEnsureCollection,
  qdrantPutPoints,
  qdrantDeleteCollection,
  pointIdFromString,
} from '../src/services/qdrant-index';
import {
  buildMetadataDocumentsAndPayloads,
  buildWisdomDocumentsAndPayloads,
} from '../src/services/index-to-qdrant';

interface OrgRow {
  id: string;
  org_id: string;
  org_name: string | null;
  user_id: string;
}

async function listOrgs(orgId?: string): Promise<OrgRow[]> {
  const sql = orgId
    ? `SELECT id, org_id, org_name, user_id FROM salesforce_orgs WHERE id = $1`
    : `SELECT id, org_id, org_name, user_id FROM salesforce_orgs ORDER BY created_at DESC`;
  const result = await query(sql, orgId ? [orgId] : []);
  return result.rows as OrgRow[];
}

function hasMetadataContent(metadata: any): boolean {
  return !!(
    metadata &&
    (metadata.objects?.length ||
      metadata.apexClasses?.length ||
      metadata.apexTriggers?.length ||
      metadata.flows?.length ||
      metadata.lwcComponents?.length ||
      metadata.auraComponents?.length)
  );
}

function qdrantCollectionNames(orgId: string, orgName?: string | null): { metadata: string; wisdom: string } {
  const shortId = (orgId || '').replace(/-/g, '').slice(0, 8);
  if (orgName && orgName.trim()) {
    const slug = orgName
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 64);
    if (slug) return { metadata: `metadata_${slug}_${shortId}`, wisdom: `wisdom_${slug}_${shortId}` };
  }
  const safe = (orgId || '').replace(/-/g, '_').replace(/ /g, '_').slice(0, 128);
  return { metadata: `org_${safe}`, wisdom: `wisdom_${safe}` };
}

async function run() {
  const args = process.argv.slice(2);
  const orgIdArg = args.find((a) => a.startsWith('--orgId='))?.split('=')[1];
  const userIdArg = args.find((a) => a.startsWith('--userId='))?.split('=')[1];
  const all = args.includes('--all');
  const dryRun = args.includes('--dry-run');

  console.log('[index-to-vector] DB → Vector indexing script');
  console.log('  Options:', { orgId: orgIdArg || '(none)', userId: userIdArg || '(org user)', all, dryRun });
  console.log('');

  const orgs = await listOrgs(orgIdArg || undefined);
  if (!orgs.length) {
    console.log('No orgs found. Create an org and run Extract Metadata first.');
    process.exit(1);
  }

  const toIndex = all ? orgs : orgs.slice(0, 1);
  if (orgIdArg && toIndex.length === 0) {
    console.log('Org not found for id:', orgIdArg);
    process.exit(1);
  }

  for (const org of toIndex) {
    const userId = userIdArg || org.user_id;
    console.log(`--- Org: ${org.org_name || org.org_id} (id: ${org.id}) ---`);

    const metadata = await getOrgMetadata(org.id);
    const hasMeta = hasMetadataContent(metadata);
    if (!hasMeta) {
      console.log('  Skip: no metadata. Run Extract Metadata first.');
      continue;
    }

    let objects: { apiName: string; label: string; recordCount: number; fieldNames?: string[]; relationships?: { fromField: string; toObject: string }[] }[] = [];
    try {
      const synced = await getSyncedDataForOrg(org.id);
      objects = synced.objects.map((o) => ({
        apiName: o.apiName,
        label: o.label,
        recordCount: o.recordCount,
        fieldNames: Object.keys(synced.dataByObject[o.apiName]?.fieldLabels || {}),
        relationships: (synced.relationshipsByObject[o.apiName] || []).map((r) => ({ fromField: r.fromField, toObject: r.toObject })),
      }));
    } catch (e: any) {
      console.log('  Synced data:', e.message || 'none');
    }

    const vectorConfig = await getDefaultOrFirstVectorConfig(userId);
    if (!vectorConfig) {
      console.log('  Skip: no vector config for user. Add one in Connect Vector.');
      continue;
    }

    const metaCount =
      (metadata?.objects?.length || 0) +
      (metadata?.apexClasses?.length || 0) +
      (metadata?.apexTriggers?.length || 0) +
      (metadata?.flows?.length || 0) +
      (metadata?.lwcComponents?.length || 0) +
      (metadata?.auraComponents?.length || 0);
    console.log('  Metadata items:', metaCount, '| Wisdom objects:', objects.length, '| Vector:', vectorConfig.url || vectorConfig.provider);
    if (vectorConfig.provider === 'qdrant' && vectorConfig.url) {
      console.log('  Mode: direct Qdrant HTTP (avoids sparse_vectors error).');
    } else {
      console.log('  Mode: AI service (indexMetadata/indexWisdom).');
    }

    if (dryRun) {
      console.log('  [dry-run] Would delete vectors, then index metadata + wisdom.');
      continue;
    }

    const useQdrantDirect = (vectorConfig.provider?.toLowerCase() === 'qdrant') && !!vectorConfig.url?.trim();
    const baseUrl = vectorConfig.url ?? '';
    const apiKey = vectorConfig.apiKey ?? null;
    const vectorSize = vectorConfig.vectorSize ?? 1536;
    const embeddingModel = vectorConfig.embeddingModel ?? undefined;

    try {
      if (useQdrantDirect) {
        // Direct HTTP to Qdrant (no AI service) — avoids "sparse_vectors - Extra inputs are not permitted"
        const collectionNames = qdrantCollectionNames(org.id, org.org_name);
        await qdrantDeleteCollection(baseUrl, apiKey, collectionNames.metadata).catch(() => {});
        await qdrantDeleteCollection(baseUrl, apiKey, collectionNames.wisdom).catch(() => {});
        console.log('  Deleted existing vectors.');

        let metaOk = false;
        let chunks = 0;
        const { documents: metaDocs, payloads: metaPayloads } = buildMetadataDocumentsAndPayloads(org.id, metadata!);
        if (metaDocs.length > 0) {
          const vectors = await getEmbeddings(metaDocs, { embeddingModel, vectorSize });
          const points = metaDocs.map((_, i) => {
            const p = metaPayloads[i];
            const uid =
              p.type === 'object'
                ? `${org.id}_obj_${p.name}`
                : p.type === 'apex_class'
                  ? `${org.id}_cls_${p.name}`
                  : p.type === 'trigger'
                    ? `${org.id}_trg_${p.name}`
                    : p.type === 'flow'
                      ? `${org.id}_flow_${p.name}`
                      : p.type === 'lwc'
                        ? `${org.id}_lwc_${p.name}`
                        : `${org.id}_aura_${p.name}`;
            return { id: pointIdFromString(uid), vector: vectors[i] ?? [], payload: { ...p, org_id: org.id } };
          });
          await qdrantEnsureCollection(baseUrl, apiKey, collectionNames.metadata, vectorSize);
          await qdrantPutPoints(baseUrl, apiKey, collectionNames.metadata, points, true);
          chunks = points.length;
          metaOk = true;
        }
        console.log('  Metadata index:', metaOk ? `${chunks} chunks` : '0 (no docs)');

        let wisdomOk = false;
        if (objects.length > 0) {
          const wisdomObjects = objects;
          const { documents: wisDocs, payloads: wisPayloads } = buildWisdomDocumentsAndPayloads(org.id, wisdomObjects);
          if (wisDocs.length > 0) {
            const vectors = await getEmbeddings(wisDocs, { embeddingModel, vectorSize });
            const points = wisDocs.map((_, i) => ({
              id: pointIdFromString(`wisdom_${org.id}_${wisPayloads[i].objectApiName}`),
              vector: vectors[i] ?? [],
              payload: wisPayloads[i],
            }));
            await qdrantEnsureCollection(baseUrl, apiKey, collectionNames.wisdom, vectorSize);
            await qdrantPutPoints(baseUrl, apiKey, collectionNames.wisdom, points, true);
            wisdomOk = true;
            console.log('  Wisdom index:', points.length, 'objects');
          }
        } else {
          console.log('  Wisdom: no synced objects to index.');
        }
        console.log('  Done (direct Qdrant HTTP).', metaOk || wisdomOk ? 'Success.' : '');
      } else {
        await deleteOrgVectors(org.id, org.org_name || undefined, userId);
        console.log('  Deleted existing vectors.');

        const metaResult = await indexMetadata(org.id, metadata!, org.org_name || undefined, userId);
        const metaOk = metaResult?.success === true || typeof (metaResult as any)?.chunks_indexed === 'number';
        const chunks = (metaResult as any)?.chunks_indexed ?? 0;
        console.log('  Metadata index:', metaOk ? `${chunks} chunks` : (metaResult as any)?.message || 'failed');

        let wisdomOk = false;
        if (objects.length > 0) {
          const wisResult = await indexWisdom(org.id, objects, org.org_name || undefined, userId);
          wisdomOk = wisResult?.success === true || typeof (wisResult as any)?.indexed === 'number';
          const indexed = (wisResult as any)?.indexed ?? 0;
          console.log('  Wisdom index:', wisdomOk ? `${indexed} objects` : (wisResult as any)?.message || 'failed');
        } else {
          console.log('  Wisdom: no synced objects to index.');
        }

        console.log('  Done.', metaOk || wisdomOk ? 'Success.' : 'Check errors above.');
      }
    } catch (err: any) {
      console.error('  Error:', err.message || err);
    }
    console.log('');
  }

  console.log('[index-to-vector] Finished.');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
