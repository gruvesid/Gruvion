/**
 * Orbit indexing logic — runs indexing for a single data source.
 * Extracted for reuse by routes and BullMQ worker.
 */
import { query } from './database';
import { AI_SERVICE_URL } from './ai';
import { parseOrbitConfig, encryptOrbitConfig } from '../utils/orbit-config';
import {
  refreshMicrosoftTokens,
  fetchOutlookEmails,
  fetchOneDriveFiles,
  fetchSharePointDriveItems,
  downloadFileContent,
} from './microsoft-graph';
import { executeConnectorAction } from './connectors';

export function getNextSyncAt(schedule: string): string | null {
  const now = new Date();
  if (schedule === 'daily') {
    now.setHours(now.getHours() + 24);
    return now.toISOString().replace('T', ' ').split('.')[0];
  }
  if (schedule === 'weekly') {
    now.setDate(now.getDate() + 7);
    return now.toISOString().replace('T', ' ').split('.')[0];
  }
  return null;
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fetch URL content. When FIRECRAWL_API_KEY is set, uses Firecrawl API for
 * JS-rendered pages; otherwise uses simple fetch + HTML stripping.
 */
async function fetchUrlContent(url: string): Promise<string> {
  const firecrawlKey = process.env.FIRECRAWL_API_KEY?.trim();
  if (firecrawlKey) {
    try {
      const res = await fetch('https://api.firecrawl.dev/v1/scrape', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${firecrawlKey}`,
        },
        body: JSON.stringify({ url, formats: ['markdown'] }),
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Firecrawl error ${res.status}: ${errText.slice(0, 200)}`);
      }
      const json = (await res.json()) as { success?: boolean; data?: { markdown?: string; content?: string } };
      const md = json?.data?.markdown ?? json?.data?.content ?? '';
      if (md.trim()) return md.trim();
    } catch (e) {
      console.warn('[orbit] Firecrawl failed, falling back to fetch:', (e as Error).message);
    }
  }
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 Orbit-Indexer/1.0' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching URL`);
  const html = await res.text();
  return stripHtml(html);
}

function chunkText(text: string, wordsPerChunk = 800): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const chunks: string[] = [];
  const overlap = 80;
  const step = wordsPerChunk - overlap;
  for (let i = 0; i < words.length; i += step) {
    const chunk = words.slice(i, i + wordsPerChunk).join(' ');
    if (chunk.trim()) chunks.push(chunk);
    if (i + wordsPerChunk >= words.length) break;
  }
  return chunks.length ? chunks : [text.slice(0, 3000)];
}

export interface OrbitIndexingPayload {
  sourceId: string;
  jobId: string;
  sourceType: string;
  config: Record<string, unknown>;
  collectionName: string;
  sourceName: string;
  llmApiKey?: string | null;
}

export async function runOrbitIndexing(payload: OrbitIndexingPayload): Promise<void> {
  const { sourceId, jobId, sourceType, config, collectionName, sourceName, llmApiKey } = payload;

  try {
    let textContent = '';
    let indexedCount = 0;

    if (sourceType === 'file') {
      const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/parse-and-index`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collection_name: collectionName,
          filename: (config?.filename as string) ?? 'upload',
          content_base64: (config?.content_base64 as string) ?? '',
          source_name: sourceName,
          source_id: sourceId,
          ...(llmApiKey ? { llm_api_key: llmApiKey } : {}),
        }),
      });
      if (!aiRes.ok) {
        const errText = await aiRes.text();
        throw new Error(`AI service error ${aiRes.status}: ${errText}`);
      }
      const parsed = (await aiRes.json()) as { indexed: number };
      indexedCount = parsed.indexed ?? 0;
    } else {
      if (sourceType === 'text') {
        textContent = (config?.content as string) ?? '';
      } else if (sourceType === 'url') {
        const url = (config?.url as string) ?? '';
        if (!url) throw new Error('URL is required');
        textContent = await fetchUrlContent(url);
      } else if (sourceType === 'salesforce') {
        const orgId = config?.org_id as string | undefined;
        const connectorInstanceId = config?.connector_instance_id as string | undefined;
        const selectedObjects: string[] = config?.objects
          ? (typeof config.objects === 'string' ? JSON.parse(config.objects as string) : (config.objects as string[]))
          : [];
        const rawFieldNames = config?.field_names_by_object;
        const fieldNamesByObject: Record<string, string[]> =
          typeof rawFieldNames === 'string'
            ? (JSON.parse(rawFieldNames as string) || {})
            : (rawFieldNames as Record<string, string[]> || {});

        if (!orgId && !connectorInstanceId) throw new Error('org_id or connector_instance_id is required for Salesforce source');
        if (selectedObjects.length === 0) throw new Error('At least one object is required');

        const documents: any[] = [];

        if (connectorInstanceId) {
          const { fetchSalesforceRecordsForConnector } = await import('./salesforce-connector-data');
          const srcRow = await query('SELECT user_id, org_id FROM orbit_data_sources WHERE id = ?', [sourceId]);
          const src = srcRow.rows[0] as { user_id: string; org_id?: string } | undefined;
          const userId = src?.user_id;
          if (!userId) throw new Error('Source has no user');

          for (const objectApiName of selectedObjects) {
            try {
              const allowedFields = fieldNamesByObject[objectApiName];
              const { records, fieldLabels } = await fetchSalesforceRecordsForConnector(
                connectorInstanceId,
                userId,
                objectApiName,
                Array.isArray(allowedFields) && allowedFields.length > 0 ? allowedFields : undefined,
                src?.org_id
              );
              for (let i = 0; i < records.length; i++) {
                const record = records[i];
                const lines: string[] = [`${objectApiName}:`];
                for (const [key, val] of Object.entries(record)) {
                  if (key === 'Id' || key === 'attributes') continue;
                  if (Array.isArray(allowedFields) && allowedFields.length > 0 && !allowedFields.includes(key)) continue;
                  if (val === null || val === undefined || val === '') continue;
                  const label = fieldLabels[key] || key;
                  lines.push(`- ${label}: ${val}`);
                }
                documents.push({
                  id: `${sourceId}_${objectApiName}_${i}`,
                  text: lines.join('\n'),
                  source_name: sourceName,
                  source_id: sourceId,
                  source_type: 'salesforce',
                });
              }
              console.log(`[orbit-indexer] SF ${objectApiName}: ${records.length} records`);
            } catch (objErr: any) {
              console.warn(`[orbit-indexer] Skipping ${objectApiName}: ${objErr.message}`);
            }
          }
        } else {
          const whereObjects =
            selectedObjects.length > 0
              ? `AND object_api_name IN (${selectedObjects.map(() => '?').join(',')})`
              : '';
          const params: any[] = selectedObjects.length > 0 ? [orgId, ...selectedObjects] : [orgId!];

          const syncedData = await query(
            `SELECT object_api_name, object_label, field_schema_json, records_json
             FROM org_synced_data WHERE org_id = ? ${whereObjects}`,
            params
          );

          if (!syncedData.rows.length) throw new Error('No synced Salesforce data found. Sync the org first.');

          for (const obj of syncedData.rows) {
            let records: any[] = [];
            try {
              records = JSON.parse(obj.records_json || '[]');
            } catch {
              /* skip */
            }

            let fieldLabels: Record<string, string> = {};
            try {
              const schema = JSON.parse(obj.field_schema_json || '{}');
              if (Array.isArray(schema.fields)) {
                for (const f of schema.fields) fieldLabels[f.name] = f.label || f.name;
              }
            } catch {
              /* skip */
            }

            const objLabel = obj.object_label || obj.object_api_name;
            const allowedFields = fieldNamesByObject[obj.object_api_name];
            const filterByFields = Array.isArray(allowedFields) && allowedFields.length > 0;

            for (let i = 0; i < records.length; i++) {
              const record = records[i];
              const lines: string[] = [`${objLabel}:`];
              for (const [key, val] of Object.entries(record)) {
                if (key === 'Id' || key === 'attributes') continue;
                if (filterByFields && !allowedFields!.includes(key)) continue;
                if (val === null || val === undefined || val === '') continue;
                const label = fieldLabels[key] || key;
                lines.push(`- ${label}: ${val}`);
              }
              documents.push({
                id: `${sourceId}_${obj.object_api_name}_${i}`,
                text: lines.join('\n'),
                source_name: sourceName,
                source_id: sourceId,
                source_type: 'salesforce',
              });
            }
          }
        }

        if (!documents.length) throw new Error('No Salesforce records found to index');

        await query('UPDATE orbit_indexing_jobs SET total_chunks = ? WHERE id = ?', [
          documents.length,
          jobId,
        ]);

        const BATCH_SIZE = 200;
        for (let i = 0; i < documents.length; i += BATCH_SIZE) {
          const batch = documents.slice(i, i + BATCH_SIZE);
          const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/index`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collection_name: collectionName, documents: batch, ...(llmApiKey ? { llm_api_key: llmApiKey } : {}) }),
          });
          if (!aiRes.ok) {
            const errText = await aiRes.text();
            throw new Error(`AI service error ${aiRes.status}: ${errText}`);
          }
        }
        indexedCount = documents.length;
        const schedRow = await query('SELECT sync_schedule FROM orbit_data_sources WHERE id = ?', [
          sourceId,
        ]);
        const sched = schedRow.rows[0]?.sync_schedule || 'none';
        const nxt = getNextSyncAt(sched);
        await query(
          `UPDATE orbit_data_sources
           SET status = 'indexed', document_count = ?, last_synced_at = datetime('now'),
               next_sync_at = ?, updated_at = datetime('now')
           WHERE id = ?`,
          [indexedCount, nxt, sourceId]
        );
        await query(
          `UPDATE orbit_indexing_jobs
           SET status = 'completed', processed_chunks = ?, progress = 100, completed_at = datetime('now')
           WHERE id = ?`,
          [indexedCount, jobId]
        );
        return;
      } else if (sourceType === 'notion') {
        const apiKey = (config?.api_key as string)?.trim();
        const pageUrl = (config?.page_url as string)?.trim();
        const databaseUrl = (config?.database_url as string)?.trim();
        if (!apiKey) throw new Error('Notion integration token is required');
        if (!pageUrl && !databaseUrl) throw new Error('Notion page_url or database_url is required');

        const notionHeaders: Record<string, string> = {
          Authorization: `Bearer ${apiKey}`,
          'Notion-Version': '2022-06-28',
          'Content-Type': 'application/json',
        };

        const extractId = (url: string) => {
          const raw = url.split('?')[0].split('#')[0].split('/').pop() || '';
          return raw.replace(/-/g, '').match(/[0-9a-f]{32}/i)?.[0] || raw.replace(/-/g, '');
        };

        const richText = (arr: any[]): string => (arr || []).map((t: any) => t.plain_text || '').join('');

        async function fetchBlocksText(blockId: string, depth = 0): Promise<string> {
          if (depth > 4) return '';
          let text = '';
          let cursor: string | undefined;
          do {
            const url = `https://api.notion.com/v1/blocks/${blockId}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`;
            const res = await fetch(url, { headers: notionHeaders });
            if (!res.ok) break;
            const data: any = await res.json();
            for (const block of data.results || []) {
              const bt: string = block.type;
              const blockData = block[bt] || {};
              const rt: string = richText(blockData.rich_text || []);
              if (rt) text += rt + '\n';
              if (block.has_children && !['child_database', 'child_page'].includes(bt)) {
                text += await fetchBlocksText(block.id, depth + 1);
              }
              if (bt === 'child_page') {
                text += `\n### ${blockData.title || 'Subpage'}\n`;
                text += await fetchBlocksText(block.id, depth + 1);
              }
            }
            cursor = data.has_more ? data.next_cursor : undefined;
          } while (cursor);
          return text;
        }

        async function getPageTitleAndText(pageId: string, fallbackTitle: string): Promise<{ title: string; text: string }> {
          let title = fallbackTitle;
          try {
            const pageRes = await fetch(`https://api.notion.com/v1/pages/${pageId}`, {
              headers: notionHeaders,
            });
            if (pageRes.ok) {
              const pageData: any = await pageRes.json();
              const titleProp = Object.values(pageData.properties || {}).find(
                (p: any) => p.type === 'title'
              ) as any;
              if (titleProp?.title?.length) title = richText(titleProp.title);
            }
          } catch {
            /* use fallback */
          }
          const pageText = await fetchBlocksText(pageId);
          return { title, text: pageText };
        }

        const pageEntries: { title: string; text: string }[] = [];

        if (databaseUrl) {
          const databaseId = extractId(databaseUrl);
          if (!databaseId) throw new Error('Could not extract database ID from Notion database URL');

          let cursor: string | undefined;
          const pageIds: string[] = [];
          do {
            const body: Record<string, unknown> = { page_size: 100 };
            if (cursor) body.start_cursor = cursor;
            const res = await fetch(`https://api.notion.com/v1/databases/${databaseId}/query`, {
              method: 'POST',
              headers: notionHeaders,
              body: JSON.stringify(body),
            });
            if (!res.ok) {
              const errText = await res.text();
              throw new Error(`Notion database query failed ${res.status}: ${errText.slice(0, 200)}`);
            }
            const data: any = await res.json();
            for (const p of data.results || []) {
              if (p.id && p.object === 'page') pageIds.push(p.id);
            }
            cursor = data.has_more ? data.next_cursor : undefined;
          } while (cursor);

          for (const pageId of pageIds) {
            const { title, text } = await getPageTitleAndText(pageId, 'Untitled');
            if (text.trim()) pageEntries.push({ title, text });
          }
          if (pageEntries.length === 0) throw new Error('No readable content found in this Notion database');
        } else {
          const pageId = extractId(pageUrl!);
          if (!pageId) throw new Error('Could not extract page ID from Notion URL');
          const { title, text } = await getPageTitleAndText(pageId, sourceName);
          if (!text.trim()) throw new Error('No readable content found in this Notion page');
          pageEntries.push({ title, text });
        }

        const documents: Array<{ id: string; text: string; source_name: string; source_id: string; source_type: string }> = [];
        let chunkIdx = 0;
        for (const { title, text } of pageEntries) {
          const fullText = pageEntries.length === 1 ? `# ${title}\n\n${text}` : `# ${title}\n\n${text}`;
          const chunks = chunkText(fullText, 800);
          const pageSourceName = pageEntries.length === 1 ? sourceName : `${sourceName} — ${title}`;
          for (const chunk of chunks) {
            documents.push({
              id: `${sourceId}_${chunkIdx}`,
              text: chunk,
              source_name: pageSourceName,
              source_id: sourceId,
              source_type: sourceType,
            });
            chunkIdx++;
          }
        }

        await query('UPDATE orbit_indexing_jobs SET total_chunks = ? WHERE id = ?', [
          documents.length,
          jobId,
        ]);

        const BATCH = 200;
        for (let i = 0; i < documents.length; i += BATCH) {
          const batch = documents.slice(i, i + BATCH);
          const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/index`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collection_name: collectionName, documents: batch, ...(llmApiKey ? { llm_api_key: llmApiKey } : {}) }),
          });
          if (!aiRes.ok) {
            const errText = await aiRes.text();
            throw new Error(`AI service error ${aiRes.status}: ${errText}`);
          }
        }
        indexedCount = documents.length;

        const schedRowN = await query('SELECT sync_schedule FROM orbit_data_sources WHERE id = ?', [
          sourceId,
        ]);
        const schedN = schedRowN.rows[0]?.sync_schedule || 'none';
        const nxtN = getNextSyncAt(schedN);
        await query(
          `UPDATE orbit_data_sources
           SET status = 'indexed', document_count = ?, last_synced_at = datetime('now'),
               next_sync_at = ?, updated_at = datetime('now')
           WHERE id = ?`,
          [indexedCount, nxtN, sourceId]
        );
        await query(
          `UPDATE orbit_indexing_jobs
           SET status = 'completed', processed_chunks = ?, progress = 100, completed_at = datetime('now')
           WHERE id = ?`,
          [indexedCount, jobId]
        );
        return;
      } else if (sourceType === 'confluence') {
        const baseUrl = ((config?.base_url as string) ?? '').replace(/\/$/, '');
        const email = (config?.email as string)?.trim();
        const apiToken = (config?.api_token as string)?.trim();
        const spaceKeys = config?.space_keys as string[] | undefined;
        const cql = (config?.cql as string)?.trim();

        if (!baseUrl || !email || !apiToken) {
          throw new Error('Confluence requires base_url, email, and api_token');
        }
        if (!spaceKeys?.length && !cql) {
          throw new Error('Confluence requires space_keys or cql');
        }

        const auth = Buffer.from(`${email}:${apiToken}`).toString('base64');
        const confluenceHeaders: Record<string, string> = {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        };

        type ConfluencePage = { id: string; title: string; body?: { storage?: { value?: string } } };
        const pages: ConfluencePage[] = [];

        async function fetchContentPageList(url: string): Promise<ConfluencePage[]> {
          const out: ConfluencePage[] = [];
          let start = 0;
          const limit = 100;
          for (;;) {
            const sep = url.includes('?') ? '&' : '?';
            const pageUrl = `${url}${sep}limit=${limit}&start=${start}&expand=body.storage`;
            const res = await fetch(pageUrl, { headers: confluenceHeaders });
            if (!res.ok) {
              const errText = await res.text();
              throw new Error(`Confluence API error ${res.status}: ${errText.slice(0, 200)}`);
            }
            const data = (await res.json()) as { results?: ConfluencePage[]; size?: number };
            const results = data.results ?? [];
            for (const r of results) {
              if (r.id && r.title) out.push(r);
            }
            if (results.length < limit) break;
            start += limit;
          }
          return out;
        }

        if (cql) {
          const searchUrl = `${baseUrl}/wiki/rest/api/content/search?cql=${encodeURIComponent(cql)}`;
          const results = await fetchContentPageList(searchUrl);
          pages.push(...results);
        } else if (spaceKeys && spaceKeys.length > 0) {
          for (const spaceKey of spaceKeys) {
            const contentUrl = `${baseUrl}/wiki/rest/api/content?spaceKey=${encodeURIComponent(spaceKey)}`;
            const results = await fetchContentPageList(contentUrl);
            pages.push(...results);
          }
        }

        if (pages.length === 0) throw new Error('No Confluence pages found');

        const documents: Array<{ id: string; text: string; source_name: string; source_id: string; source_type: string }> = [];
        let chunkIdx = 0;
        for (const page of pages) {
          const rawHtml = page.body?.storage?.value ?? '';
          const plainText = stripHtml(rawHtml);
          const fullText = `# ${page.title}\n\n${plainText}`.trim();
          if (!page.title?.trim() && !plainText.trim()) continue;
          const chunks = chunkText(fullText, 800);
          const pageSourceName = pages.length === 1 ? sourceName : `${sourceName} — ${page.title}`;
          for (const chunk of chunks) {
            documents.push({
              id: `${sourceId}_${chunkIdx}`,
              text: chunk,
              source_name: pageSourceName,
              source_id: sourceId,
              source_type: sourceType,
            });
            chunkIdx++;
          }
        }

        if (documents.length === 0) throw new Error('No indexable content from Confluence pages');

        await query('UPDATE orbit_indexing_jobs SET total_chunks = ? WHERE id = ?', [
          documents.length,
          jobId,
        ]);

        const BATCH = 200;
        for (let i = 0; i < documents.length; i += BATCH) {
          const batch = documents.slice(i, i + BATCH);
          const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/index`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collection_name: collectionName, documents: batch, ...(llmApiKey ? { llm_api_key: llmApiKey } : {}) }),
          });
          if (!aiRes.ok) {
            const errText = await aiRes.text();
            throw new Error(`AI service error ${aiRes.status}: ${errText}`);
          }
        }
        indexedCount = documents.length;

        const schedRowC = await query('SELECT sync_schedule FROM orbit_data_sources WHERE id = ?', [
          sourceId,
        ]);
        const schedC = schedRowC.rows[0]?.sync_schedule || 'none';
        const nxtC = getNextSyncAt(schedC);
        await query(
          `UPDATE orbit_data_sources
           SET status = 'indexed', document_count = ?, last_synced_at = datetime('now'),
               next_sync_at = ?, updated_at = datetime('now')
           WHERE id = ?`,
          [indexedCount, nxtC, sourceId]
        );
        await query(
          `UPDATE orbit_indexing_jobs
           SET status = 'completed', processed_chunks = ?, progress = 100, completed_at = datetime('now')
           WHERE id = ?`,
          [indexedCount, jobId]
        );
        return;
      } else if (sourceType === 'jira') {
        const connectorInstanceId = config?.connector_instance_id as string | undefined;
        const jql = (config?.jql as string)?.trim() || 'order by updated DESC';
        const maxResults = Math.min(500, Math.max(50, Number(config?.max_results) || 200));

        let issues: Array<{ key: string; summary: string; description?: string; status?: string }> = [];

        if (connectorInstanceId) {
          const srcRow = await query('SELECT user_id FROM orbit_data_sources WHERE id = ?', [sourceId]);
          const userId = (srcRow.rows[0] as { user_id: string } | undefined)?.user_id;
          if (!userId) throw new Error('Source has no user');
          const result = await executeConnectorAction(
            connectorInstanceId,
            'search_issues',
            { jql, maxResults },
            userId
          );
          if (!result.success || !result.data?.issues) {
            throw new Error(result.error || 'Jira connector failed');
          }
          const raw = result.data.issues as Array<{ key: string; summary: string; description?: string; status?: string }>;
          issues = raw.map((i) => ({
            key: i.key,
            summary: i.summary ?? i.key,
            description: i.description,
            status: i.status ?? 'Unknown',
          }));
        } else {
          const baseUrl = ((config?.base_url as string) ?? '').replace(/\/$/, '');
          const email = (config?.email as string)?.trim();
          const apiToken = (config?.api_token as string)?.trim();
          if (!baseUrl || !email || !apiToken) {
            throw new Error('Jira requires base_url, email, and api_token (or connector_instance_id)');
          }
          const auth = Buffer.from(`${email}:${apiToken}`).toString('base64');
          const jiraHeaders: Record<string, string> = {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          };
          let startAt = 0;
          for (;;) {
            const limit = Math.min(100, maxResults - issues.length);
            const res = await fetch(
              `${baseUrl}/rest/api/3/search?jql=${encodeURIComponent(jql)}&startAt=${startAt}&maxResults=${limit}&fields=summary,description,status`,
              { headers: jiraHeaders }
            );
            if (!res.ok) {
              const errText = await res.text();
              throw new Error(`Jira API error ${res.status}: ${errText.slice(0, 200)}`);
            }
            const data = (await res.json()) as { issues?: any[]; total?: number };
            const list = data.issues ?? [];
            for (const i of list) {
              const desc = typeof i.fields?.description === 'object'
                ? (i.fields.description?.content?.map((c: any) => c.content?.map((t: any) => t.text).join('')).join(' ') ?? '')
                : String(i.fields?.description ?? '');
              issues.push({
                key: i.key,
                summary: i.fields?.summary ?? i.key,
                description: desc,
                status: i.fields?.status?.name,
              });
            }
            if (list.length < 100 || issues.length >= maxResults) break;
            startAt += list.length;
          }
        }

        if (issues.length === 0) throw new Error('No Jira issues found');

        const documents: Array<{ id: string; text: string; source_name: string; source_id: string; source_type: string }> = [];
        let chunkIdx = 0;
        for (const issue of issues) {
          const fullText = `Issue ${issue.key}: ${issue.summary}\nStatus: ${issue.status ?? 'Unknown'}\n\n${issue.description ?? ''}`.trim();
          const chunks = chunkText(fullText, 800);
          for (const chunk of chunks) {
            documents.push({
              id: `${sourceId}_${chunkIdx}`,
              text: chunk,
              source_name: `${sourceName} — ${issue.key}`,
              source_id: sourceId,
              source_type: sourceType,
            });
            chunkIdx++;
          }
        }

        await query('UPDATE orbit_indexing_jobs SET total_chunks = ? WHERE id = ?', [
          documents.length,
          jobId,
        ]);

        const BATCH_J = 200;
        for (let i = 0; i < documents.length; i += BATCH_J) {
          const batch = documents.slice(i, i + BATCH_J);
          const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/index`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collection_name: collectionName, documents: batch, ...(llmApiKey ? { llm_api_key: llmApiKey } : {}) }),
          });
          if (!aiRes.ok) {
            const errText = await aiRes.text();
            throw new Error(`AI service error ${aiRes.status}: ${errText}`);
          }
        }

        const schedRowJ = await query('SELECT sync_schedule FROM orbit_data_sources WHERE id = ?', [
          sourceId,
        ]);
        const schedJ = schedRowJ.rows[0]?.sync_schedule || 'none';
        const nxtJ = getNextSyncAt(schedJ);
        await query(
          `UPDATE orbit_data_sources
           SET status = 'indexed', document_count = ?, last_synced_at = datetime('now'),
               next_sync_at = ?, updated_at = datetime('now')
           WHERE id = ?`,
          [documents.length, nxtJ, sourceId]
        );
        await query(
          `UPDATE orbit_indexing_jobs
           SET status = 'completed', processed_chunks = ?, progress = 100, completed_at = datetime('now')
           WHERE id = ?`,
          [documents.length, jobId]
        );
        return;
      } else if (sourceType === 'hubspot') {
        const apiKey = (config?.api_key as string)?.trim();
        const objectTypes = (config?.object_types as string[]) || ['contacts', 'companies', 'deals'];

        if (!apiKey) throw new Error('HubSpot requires api_key (private app token)');

        const baseUrl = 'https://api.hubapi.com';
        const headers: Record<string, string> = {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        };

        const records: Array<{ type: string; text: string }> = [];
        const objEndpoints: Record<string, string> = {
          contacts: '/crm/v3/objects/contacts',
          companies: '/crm/v3/objects/companies',
          deals: '/crm/v3/objects/deals',
        };

        for (const obj of objectTypes) {
          const path = objEndpoints[obj];
          if (!path) continue;
          let after: string | undefined;
          let count = 0;
          const limit = 100;
          do {
            const url = `${baseUrl}${path}?limit=${limit}${after ? `&after=${after}` : ''}&properties=name,firstname,lastname,email,company,domain,dealname,dealstage,amount`;
            const res = await fetch(url, { headers });
            if (!res.ok) {
              const errText = await res.text();
              throw new Error(`HubSpot API error ${res.status}: ${errText.slice(0, 200)}`);
            }
            const data = (await res.json()) as { results?: any[]; paging?: { next?: { after?: string } } };
            const list = data.results ?? [];
            for (const r of list) {
              const props = r.properties ?? {};
              const parts = Object.entries(props).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}: ${v}`);
              records.push({ type: obj, text: `${obj} ${r.id}:\n${parts.join('\n')}` });
            }
            count += list.length;
            after = data.paging?.next?.after;
          } while (after && count < 500);
        }

        if (records.length === 0) throw new Error('No HubSpot records found');

        const documents: Array<{ id: string; text: string; source_name: string; source_id: string; source_type: string }> = [];
        let chunkIdx = 0;
        for (const r of records) {
          const chunks = chunkText(r.text, 800);
          for (const chunk of chunks) {
            documents.push({
              id: `${sourceId}_${chunkIdx}`,
              text: chunk,
              source_name: `${sourceName} — ${r.type}`,
              source_id: sourceId,
              source_type: sourceType,
            });
            chunkIdx++;
          }
        }

        await query('UPDATE orbit_indexing_jobs SET total_chunks = ? WHERE id = ?', [
          documents.length,
          jobId,
        ]);

        const BATCH_H = 200;
        for (let i = 0; i < documents.length; i += BATCH_H) {
          const batch = documents.slice(i, i + BATCH_H);
          const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/index`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collection_name: collectionName, documents: batch, ...(llmApiKey ? { llm_api_key: llmApiKey } : {}) }),
          });
          if (!aiRes.ok) {
            const errText = await aiRes.text();
            throw new Error(`AI service error ${aiRes.status}: ${errText}`);
          }
        }

        const schedRowH = await query('SELECT sync_schedule FROM orbit_data_sources WHERE id = ?', [
          sourceId,
        ]);
        const schedH = schedRowH.rows[0]?.sync_schedule || 'none';
        const nxtH = getNextSyncAt(schedH);
        await query(
          `UPDATE orbit_data_sources
           SET status = 'indexed', document_count = ?, last_synced_at = datetime('now'),
               next_sync_at = ?, updated_at = datetime('now')
           WHERE id = ?`,
          [documents.length, nxtH, sourceId]
        );
        await query(
          `UPDATE orbit_indexing_jobs
           SET status = 'completed', processed_chunks = ?, progress = 100, completed_at = datetime('now')
           WHERE id = ?`,
          [documents.length, jobId]
        );
        return;
      } else if (sourceType === 'github') {
        const connectorInstanceId = config?.connector_instance_id as string | undefined;
        const owner = (config?.owner as string)?.trim();
        const repo = (config?.repo as string)?.trim();
        const maxResults = Math.min(200, Math.max(20, Number(config?.max_results) || 100));

        if (!connectorInstanceId || !owner || !repo) {
          throw new Error('GitHub source requires connector_instance_id, owner, and repo');
        }

        const srcRow = await query('SELECT user_id FROM orbit_data_sources WHERE id = ?', [sourceId]);
        const userId = (srcRow.rows[0] as { user_id: string } | undefined)?.user_id;
        if (!userId) throw new Error('Source has no user');

        const [issuesResult, pullsResult] = await Promise.all([
          executeConnectorAction(connectorInstanceId, 'fetch_issues', { owner, repo, maxResults: Math.floor(maxResults / 2) }, userId),
          executeConnectorAction(connectorInstanceId, 'fetch_pulls', { owner, repo, maxResults: Math.floor(maxResults / 2) }, userId),
        ]);

        const items: Array<{ key: string; title: string; body?: string; type: string; state: string }> = [];
        if (issuesResult.success && issuesResult.data?.issues) {
          for (const i of issuesResult.data.issues as Array<{ id?: string; title?: string; body?: string; state?: string }>) {
            items.push({
              key: `#${i.id ?? 'issue'}`,
              title: i.title ?? 'Untitled',
              body: i.body,
              type: 'issue',
              state: i.state ?? 'open',
            });
          }
        }
        if (pullsResult.success && pullsResult.data?.pulls) {
          for (const p of pullsResult.data.pulls as Array<{ id?: string; title?: string; body?: string; state?: string }>) {
            items.push({
              key: `PR#${p.id ?? 'pr'}`,
              title: p.title ?? 'Untitled',
              body: p.body,
              type: 'pull_request',
              state: p.state ?? 'open',
            });
          }
        }

        if (items.length === 0) throw new Error('No GitHub issues or pull requests found');

        const documents: Array<{ id: string; text: string; source_name: string; source_id: string; source_type: string }> = [];
        let chunkIdx = 0;
        for (const item of items) {
          const fullText = `${item.type} ${item.key}: ${item.title}\nState: ${item.state}\n\n${item.body ?? ''}`.trim();
          const chunks = chunkText(fullText, 800);
          for (const chunk of chunks) {
            documents.push({
              id: `${sourceId}_${chunkIdx}`,
              text: chunk,
              source_name: `${sourceName} — ${item.key}`,
              source_id: sourceId,
              source_type: sourceType,
            });
            chunkIdx++;
          }
        }

        await query('UPDATE orbit_indexing_jobs SET total_chunks = ? WHERE id = ?', [documents.length, jobId]);

        const BATCH_G = 200;
        for (let i = 0; i < documents.length; i += BATCH_G) {
          const batch = documents.slice(i, i + BATCH_G);
          const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/index`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collection_name: collectionName, documents: batch, ...(llmApiKey ? { llm_api_key: llmApiKey } : {}) }),
          });
          if (!aiRes.ok) {
            const errText = await aiRes.text();
            throw new Error(`AI service error ${aiRes.status}: ${errText}`);
          }
        }

        const schedRowG = await query('SELECT sync_schedule FROM orbit_data_sources WHERE id = ?', [sourceId]);
        const schedG = schedRowG.rows[0]?.sync_schedule || 'none';
        const nxtG = getNextSyncAt(schedG);
        await query(
          `UPDATE orbit_data_sources
           SET status = 'indexed', document_count = ?, last_synced_at = datetime('now'),
               next_sync_at = ?, updated_at = datetime('now')
           WHERE id = ?`,
          [documents.length, nxtG, sourceId]
        );
        await query(
          `UPDATE orbit_indexing_jobs
           SET status = 'completed', processed_chunks = ?, progress = 100, completed_at = datetime('now')
           WHERE id = ?`,
          [documents.length, jobId]
        );
        return;
      } else if (sourceType === 'outlook') {
        const clientId = process.env.AZURE_CLIENT_ID?.trim();
        const clientSecret = process.env.AZURE_CLIENT_SECRET?.trim();
        const tenantId = (process.env.AZURE_TENANT_ID || 'common').trim();
        let accessToken = (config?.access_token as string) || '';
        let refreshToken = (config?.refresh_token as string) || '';
        let expiresAt = (config?.expires_at as string) || '';
        const folder = (config?.folder as string) || 'Inbox';
        const maxMessages = Math.min(1000, Math.max(50, Number(config?.max_messages) || 500));

        if (!accessToken && !refreshToken) throw new Error('Outlook source has no tokens. Reconnect with Microsoft.');

        if (clientId && clientSecret && refreshToken) {
          const expiresMs = expiresAt ? new Date(expiresAt).getTime() : 0;
          if (Date.now() >= expiresMs - 5 * 60 * 1000) {
            const refreshed = await refreshMicrosoftTokens({
              refreshToken,
              clientId,
              clientSecret,
              tenantId,
            });
            accessToken = refreshed.access_token;
            refreshToken = refreshed.refresh_token;
            expiresAt = new Date(Date.now() + refreshed.expires_in * 1000).toISOString();
            const newConfig = { ...config, access_token: accessToken, refresh_token: refreshToken, expires_at: expiresAt };
            await query(
              'UPDATE orbit_data_sources SET config = ?, updated_at = datetime(\'now\') WHERE id = ?',
              [encryptOrbitConfig(newConfig), sourceId]
            );
          }
        }

        const messages = await fetchOutlookEmails({
          accessToken,
          maxMessages,
          folder,
        });
        const documents: Array<{ id: string; text: string; source_name: string; source_id: string; source_type: string }> = [];
        let chunkIdx = 0;
        for (const m of messages) {
          const fullText = `From: ${m.from}\nDate: ${m.received}\nSubject: ${m.subject}\n\n${m.body}`.trim();
          if (!fullText) continue;
          const chunks = chunkText(fullText, 800);
          for (const ch of chunks) {
            documents.push({
              id: `${sourceId}_${chunkIdx}`,
              text: ch,
              source_name: `${sourceName} — ${m.subject.slice(0, 50)}`,
              source_id: sourceId,
              source_type: sourceType,
            });
            chunkIdx++;
          }
        }

        if (documents.length === 0) throw new Error('No Outlook messages found to index');

        await query('UPDATE orbit_indexing_jobs SET total_chunks = ? WHERE id = ?', [documents.length, jobId]);

        const BATCH_MS = 200;
        for (let i = 0; i < documents.length; i += BATCH_MS) {
          const batch = documents.slice(i, i + BATCH_MS);
          const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/index`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collection_name: collectionName, documents: batch, ...(llmApiKey ? { llm_api_key: llmApiKey } : {}) }),
          });
          if (!aiRes.ok) {
            const errText = await aiRes.text();
            throw new Error(`AI service error ${aiRes.status}: ${errText}`);
          }
        }

        const schedRowO = await query('SELECT sync_schedule FROM orbit_data_sources WHERE id = ?', [sourceId]);
        const schedO = schedRowO.rows[0]?.sync_schedule || 'none';
        const nxtO = getNextSyncAt(schedO);
        await query(
          `UPDATE orbit_data_sources
           SET status = 'indexed', document_count = ?, last_synced_at = datetime('now'),
               next_sync_at = ?, updated_at = datetime('now')
           WHERE id = ?`,
          [documents.length, nxtO, sourceId]
        );
        await query(
          `UPDATE orbit_indexing_jobs
           SET status = 'completed', processed_chunks = ?, progress = 100, completed_at = datetime('now')
           WHERE id = ?`,
          [documents.length, jobId]
        );
        return;
      } else if (sourceType === 'sharepoint') {
        const clientId = process.env.AZURE_CLIENT_ID?.trim();
        const clientSecret = process.env.AZURE_CLIENT_SECRET?.trim();
        const tenantId = (process.env.AZURE_TENANT_ID || 'common').trim();
        let accessToken = (config?.access_token as string) || '';
        let refreshToken = (config?.refresh_token as string) || '';
        let expiresAt = (config?.expires_at as string) || '';
        const siteId = (config?.site_id as string)?.trim() || '';
        const folderPath = (config?.folder_path as string)?.trim() || '';
        const maxFiles = Math.min(500, Math.max(20, Number(config?.max_files) || 200));

        if (!accessToken && !refreshToken) throw new Error('SharePoint source has no tokens. Reconnect with Microsoft.');

        if (clientId && clientSecret && refreshToken) {
          const expiresMs = expiresAt ? new Date(expiresAt).getTime() : 0;
          if (Date.now() >= expiresMs - 5 * 60 * 1000) {
            const refreshed = await refreshMicrosoftTokens({
              refreshToken,
              clientId,
              clientSecret,
              tenantId,
            });
            accessToken = refreshed.access_token;
            refreshToken = refreshed.refresh_token;
            expiresAt = new Date(Date.now() + refreshed.expires_in * 1000).toISOString();
            const newConfig = { ...config, access_token: accessToken, refresh_token: refreshToken, expires_at: expiresAt };
            await query(
              'UPDATE orbit_data_sources SET config = ?, updated_at = datetime(\'now\') WHERE id = ?',
              [encryptOrbitConfig(newConfig), sourceId]
            );
          }
        }

        const textExtensions = new Set(['.txt', '.md', '.csv', '.html', '.htm', '.json', '.xml', '.log']);
        const documents: Array<{ id: string; text: string; source_name: string; source_id: string; source_type: string }> = [];
        let chunkIdx = 0;

        if (siteId) {
          const items = await fetchSharePointDriveItems({
            accessToken,
            siteId,
            folderPath,
            maxFiles,
          });
          for (const item of items) {
            const ext = item.name.includes('.') ? '.' + item.name.split('.').pop()!.toLowerCase() : '';
            if (!textExtensions.has(ext)) continue;
            try {
              const buf = await downloadFileContent(item.contentUrl, accessToken);
              const text = buf.toString('utf-8').slice(0, 500000);
              const fullText = `# ${item.name}\n\n${text}`.trim();
              const chunks = chunkText(fullText, 800);
              for (const ch of chunks) {
                documents.push({
                  id: `${sourceId}_${chunkIdx}`,
                  text: ch,
                  source_name: `${sourceName} — ${item.name}`,
                  source_id: sourceId,
                  source_type: sourceType,
                });
                chunkIdx++;
              }
            } catch {
              /* skip file on download/parse error */
            }
          }
        } else {
          const items = await fetchOneDriveFiles({
            accessToken,
            folderPath,
            maxFiles,
          });
          for (const item of items) {
            const ext = item.name.includes('.') ? '.' + item.name.split('.').pop()!.toLowerCase() : '';
            if (!textExtensions.has(ext)) continue;
            try {
              const buf = await downloadFileContent(item.contentUrl, accessToken);
              const text = buf.toString('utf-8').slice(0, 500000);
              const fullText = `# ${item.name}\n\n${text}`.trim();
              const chunks = chunkText(fullText, 800);
              for (const ch of chunks) {
                documents.push({
                  id: `${sourceId}_${chunkIdx}`,
                  text: ch,
                  source_name: `${sourceName} — ${item.name}`,
                  source_id: sourceId,
                  source_type: sourceType,
                });
                chunkIdx++;
              }
            } catch {
              /* skip file */
            }
          }
        }

        if (documents.length === 0) throw new Error('No indexable files found in SharePoint/OneDrive');

        await query('UPDATE orbit_indexing_jobs SET total_chunks = ? WHERE id = ?', [documents.length, jobId]);

        const BATCH_SP = 200;
        for (let i = 0; i < documents.length; i += BATCH_SP) {
          const batch = documents.slice(i, i + BATCH_SP);
          const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/index`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collection_name: collectionName, documents: batch, ...(llmApiKey ? { llm_api_key: llmApiKey } : {}) }),
          });
          if (!aiRes.ok) {
            const errText = await aiRes.text();
            throw new Error(`AI service error ${aiRes.status}: ${errText}`);
          }
        }

        const schedRowSP = await query('SELECT sync_schedule FROM orbit_data_sources WHERE id = ?', [sourceId]);
        const schedSP = schedRowSP.rows[0]?.sync_schedule || 'none';
        const nxtSP = getNextSyncAt(schedSP);
        await query(
          `UPDATE orbit_data_sources
           SET status = 'indexed', document_count = ?, last_synced_at = datetime('now'),
               next_sync_at = ?, updated_at = datetime('now')
           WHERE id = ?`,
          [documents.length, nxtSP, sourceId]
        );
        await query(
          `UPDATE orbit_indexing_jobs
           SET status = 'completed', processed_chunks = ?, progress = 100, completed_at = datetime('now')
           WHERE id = ?`,
          [documents.length, jobId]
        );
        return;
      } else if (sourceType === 'google_sheets') {
        const connectorInstanceId = config?.connector_instance_id as string | undefined;
        const spreadsheetId = (config?.spreadsheet_id as string)?.trim();
        const range = (config?.range as string)?.trim();

        if (!connectorInstanceId || !spreadsheetId || !range) {
          throw new Error('Google Sheets source requires connector_instance_id, spreadsheet_id, and range');
        }

        const srcRow = await query('SELECT user_id FROM orbit_data_sources WHERE id = ?', [sourceId]);
        const userId = (srcRow.rows[0] as { user_id: string } | undefined)?.user_id;
        if (!userId) throw new Error('Source has no user');

        const result = await executeConnectorAction(
          connectorInstanceId,
          'get_range',
          { spreadsheetId, range },
          userId
        );

        if (!result.success) {
          throw new Error(result.error || 'Google Sheets connector failed');
        }

        const values = (result.data as { values?: unknown[] })?.values;
        if (!Array.isArray(values) || values.length === 0) {
          throw new Error('No data returned from Google Sheets (connector may not be implemented yet)');
        }

        const documents: Array<{ id: string; text: string; source_name: string; source_id: string; source_type: string }> = [];
        values.forEach((row: unknown, rowIdx: number) => {
          const line = Array.isArray(row)
            ? (row as unknown[]).map((c) => (c != null ? String(c) : '')).join('\t')
            : String(row);
          if (line.trim()) {
            documents.push({
              id: `${sourceId}_row_${rowIdx}`,
              text: line,
              source_name: `${sourceName} — row ${rowIdx + 1}`,
              source_id: sourceId,
              source_type: sourceType,
            });
          }
        });

        if (documents.length === 0) throw new Error('No rows with content in the selected range');

        await query('UPDATE orbit_indexing_jobs SET total_chunks = ? WHERE id = ?', [documents.length, jobId]);

        const BATCH_GS = 200;
        for (let i = 0; i < documents.length; i += BATCH_GS) {
          const batch = documents.slice(i, i + BATCH_GS);
          const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/index`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collection_name: collectionName, documents: batch, ...(llmApiKey ? { llm_api_key: llmApiKey } : {}) }),
          });
          if (!aiRes.ok) {
            const errText = await aiRes.text();
            throw new Error(`AI service error ${aiRes.status}: ${errText}`);
          }
        }

        const schedRowGS = await query('SELECT sync_schedule FROM orbit_data_sources WHERE id = ?', [sourceId]);
        const schedGS = schedRowGS.rows[0]?.sync_schedule || 'none';
        const nxtGS = getNextSyncAt(schedGS);
        await query(
          `UPDATE orbit_data_sources
           SET status = 'indexed', document_count = ?, last_synced_at = datetime('now'),
               next_sync_at = ?, updated_at = datetime('now')
           WHERE id = ?`,
          [documents.length, nxtGS, sourceId]
        );
        await query(
          `UPDATE orbit_indexing_jobs
           SET status = 'completed', processed_chunks = ?, progress = 100, completed_at = datetime('now')
           WHERE id = ?`,
          [documents.length, jobId]
        );
        return;
      } else if (sourceType === 'gmail') {
        const connectorInstanceId = config?.connector_instance_id as string | undefined;
        const queryStr = (config?.query as string)?.trim() || 'is:inbox';
        const maxResults = Math.min(500, Math.max(20, Number(config?.max_results) ?? 200));

        if (!connectorInstanceId) {
          throw new Error('Gmail source requires connector_instance_id');
        }

        const srcRow = await query('SELECT user_id FROM orbit_data_sources WHERE id = ?', [
          sourceId,
        ]);
        const userId = (srcRow.rows[0] as { user_id: string } | undefined)?.user_id;
        if (!userId) throw new Error('Source has no user');

        const searchResult = await executeConnectorAction(
          connectorInstanceId,
          'search',
          { query: queryStr, maxResults },
          userId
        );

        if (!searchResult.success) {
          throw new Error(searchResult.error || 'Gmail search connector failed');
        }

        const messages = (searchResult.data as { messages?: { id: string }[] })?.messages;
        if (!Array.isArray(messages) || messages.length === 0) {
          throw new Error('No Gmail messages found for this query');
        }

        const documents: Array<{
          id: string;
          text: string;
          source_name: string;
          source_id: string;
          source_type: string;
        }> = [];
        let chunkIdx = 0;

        for (let i = 0; i < messages.length; i++) {
          const msg = messages[i];
          if (!msg?.id) continue;
          const getResult = await executeConnectorAction(
            connectorInstanceId,
            'get_message',
            { messageId: msg.id },
            userId
          );
          if (!getResult.success || !getResult.data) continue;
          const d = getResult.data as { subject?: string; from?: string; date?: string; body?: string };
          const fullText = `From: ${d.from ?? ''}\nDate: ${d.date ?? ''}\nSubject: ${d.subject ?? ''}\n\n${d.body ?? ''}`.trim();
          if (!fullText) continue;
          const chunks = chunkText(fullText, 800);
          const subjShort = (d.subject ?? 'Untitled').slice(0, 50);
          for (const chunk of chunks) {
            documents.push({
              id: `${sourceId}_${chunkIdx}`,
              text: chunk,
              source_name: `${sourceName} — ${subjShort}`,
              source_id: sourceId,
              source_type: sourceType,
            });
            chunkIdx++;
          }
        }

        if (documents.length === 0) throw new Error('No indexable content from Gmail messages');

        await query('UPDATE orbit_indexing_jobs SET total_chunks = ? WHERE id = ?', [
          documents.length,
          jobId,
        ]);

        const BATCH_GM = 200;
        for (let i = 0; i < documents.length; i += BATCH_GM) {
          const batch = documents.slice(i, i + BATCH_GM);
          const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/index`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collection_name: collectionName, documents: batch, ...(llmApiKey ? { llm_api_key: llmApiKey } : {}) }),
          });
          if (!aiRes.ok) {
            const errText = await aiRes.text();
            throw new Error(`AI service error ${aiRes.status}: ${errText}`);
          }
        }

        const schedRowGM = await query('SELECT sync_schedule FROM orbit_data_sources WHERE id = ?', [
          sourceId,
        ]);
        const schedGM = schedRowGM.rows[0]?.sync_schedule || 'none';
        const nxtGM = getNextSyncAt(schedGM);
        await query(
          `UPDATE orbit_data_sources
           SET status = 'indexed', document_count = ?, last_synced_at = datetime('now'),
               next_sync_at = ?, updated_at = datetime('now')
           WHERE id = ?`,
          [documents.length, nxtGM, sourceId]
        );
        await query(
          `UPDATE orbit_indexing_jobs
           SET status = 'completed', processed_chunks = ?, progress = 100, completed_at = datetime('now')
           WHERE id = ?`,
          [documents.length, jobId]
        );
        return;
      } else {
        throw new Error(`Unsupported source_type: ${sourceType}`);
      }

      if (!textContent.trim()) throw new Error('No content extracted — source appears empty');

      const chunks = chunkText(textContent, 800);
      await query('UPDATE orbit_indexing_jobs SET total_chunks = ? WHERE id = ?', [
        chunks.length,
        jobId,
      ]);

      const documents = chunks.map((chunk, i) => ({
        id: `${sourceId}_${i}`,
        text: chunk,
        source_name: sourceName,
        source_id: sourceId,
        source_type: sourceType,
      }));

      const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/index`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collection_name: collectionName, documents, ...(llmApiKey ? { llm_api_key: llmApiKey } : {}) }),
      });

      if (!aiRes.ok) {
        const errText = await aiRes.text();
        throw new Error(`AI service error ${aiRes.status}: ${errText}`);
      }
      indexedCount = chunks.length;
    }

    const schedRow = await query('SELECT sync_schedule FROM orbit_data_sources WHERE id = ?', [
      sourceId,
    ]);
    const sched = schedRow.rows[0]?.sync_schedule || 'none';
    const nxt = getNextSyncAt(sched);
    await query(
      `UPDATE orbit_data_sources
       SET status = 'indexed', document_count = ?, last_synced_at = datetime('now'),
           next_sync_at = ?, updated_at = datetime('now')
       WHERE id = ?`,
      [indexedCount, nxt, sourceId]
    );
    await query(
      `UPDATE orbit_indexing_jobs
       SET status = 'completed', processed_chunks = ?, progress = 100, completed_at = datetime('now')
       WHERE id = ?`,
      [indexedCount, jobId]
    );
  } catch (e: any) {
    console.error('[orbit-indexer] Failed:', e.message);
    await query(
      `UPDATE orbit_data_sources SET status = 'error', error_message = ?, updated_at = datetime('now') WHERE id = ?`,
      [e.message, sourceId]
    );
    await query(
      `UPDATE orbit_indexing_jobs SET status = 'failed', error_message = ?, completed_at = datetime('now') WHERE id = ?`,
      [e.message, jobId]
    );
    throw e;
  }
}
