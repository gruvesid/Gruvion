/**
 * Pulse Email Ingestion — fetch emails from Gmail/Outlook and store.
 */
import { query } from '../database';
import { executeConnectorAction } from '../connectors/index';
import { getProject, updateLastIngested } from './projects';
import { redactContent } from '../security/dlp';
import { randomUUID } from 'crypto';

export interface IngestPayload {
  projectId: string;
  userId: string;
}

export interface IngestResult {
  projectId: string;
  newCount: number;
  skippedCount: number;
  newEmailIds?: string[];
  error?: string;
}

const BODY_MAX_CHARS = 8000;

/** Remove HTML tags and decode common entities so signal extraction works on plain text. */
function stripHtml(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export async function runPulseIngest(payload: IngestPayload): Promise<IngestResult> {
  const { projectId, userId } = payload;
  const project = await getProject(projectId, userId);
  if (!project) {
    throw new Error(`Project not found: ${projectId}`);
  }
  const supportedConnectors = ['gmail', 'outlook'];
  if (!supportedConnectors.includes(project.connectorId)) {
    throw new Error(`Connector ${project.connectorId} not yet supported for Pulse ingestion`);
  }
  const isOutlook = project.connectorId === 'outlook';
  const filterKeywords: string[] = Array.isArray(project.config?.filter_keywords) ? (project.config.filter_keywords as string[]) : [];
  const teamMembers: string[] = Array.isArray(project.config?.team_members) ? (project.config.team_members as string[]) : [];
  const hasFilters = filterKeywords.length > 0 || teamMembers.length > 0;

  // Build Gmail search query using ONLY filterKeywords (topic/project keywords).
  // Team members are NOT used here — they are for attribution only.
  // Using team member names like "Siddh" in the search query would match every email
  // addressed to the inbox owner (e.g. siddh4489@gmail.com), pulling in unrelated emails.
  let searchQuery = (project.config?.search_query as string) || (isOutlook ? '' : 'is:inbox');
  if (!isOutlook && filterKeywords.length > 0 && !project.config?.search_query) {
    const orPart = filterKeywords.map((t) => (t.includes(' ') ? `"${t}"` : t)).join(' OR ');
    searchQuery = `is:inbox (${orPart})`;
  }

  const maxResults = Math.min(
    200,
    Math.max(20, (project.config?.max_emails_per_poll as number) || 100)
  );

  const logId = randomUUID();
  const startedAt = new Date().toISOString();
  try {
    await query(
      `INSERT INTO pulse_email_ingest_log (id, project_id, user_id, status, new_count, skipped_count, started_at)
       VALUES (?, ?, ?, 'running', 0, 0, ?)`,
      [logId, projectId, userId, startedAt]
    );
  } catch {
    /* log insert optional */
  }

  try {
  const searchInputs: Record<string, unknown> = { query: searchQuery, maxResults };
  if (isOutlook && project.config?.folder) {
    searchInputs.folder = project.config.folder as string;
  }
  const searchResult = await executeConnectorAction(
    project.connectorInstanceId,
    'search',
    searchInputs,
    userId
  );

  if (!searchResult.success) {
    const err = searchResult.error || `${isOutlook ? 'Outlook' : 'Gmail'} search failed`;
    await query(
      `UPDATE pulse_email_ingest_log SET status = 'error', error_message = ?, completed_at = ? WHERE id = ?`,
      [err, new Date().toISOString(), logId]
    ).catch(() => {});
    throw new Error(err);
  }

  const messages = (searchResult.data as { messages?: { id: string }[] })?.messages;
  if (!Array.isArray(messages) || messages.length === 0) {
    await updateLastIngested(projectId, new Date().toISOString());
    await query(
      `UPDATE pulse_email_ingest_log SET status = 'success', new_count = 0, skipped_count = 0, completed_at = ? WHERE id = ?`,
      [new Date().toISOString(), logId]
    ).catch(() => {});
    return { projectId, newCount: 0, skippedCount: 0 };
  }

  let newCount = 0;
  let skippedCount = 0;
  const newEmailIds: string[] = [];

  for (const msg of messages) {
    if (!msg?.id) continue;
    const existing = await query(
      'SELECT id FROM pulse_emails WHERE project_id = ? AND external_id = ?',
      [projectId, msg.id]
    );
    if (existing.rows.length > 0) {
      skippedCount++;
      continue;
    }

    const getResult = await executeConnectorAction(
      project.connectorInstanceId,
      'get_message',
      { messageId: msg.id },
      userId
    );
    if (!getResult.success || !getResult.data) {
      skippedCount++;
      continue;
    }

    const d = getResult.data as {
      subject?: string;
      from?: string;
      date?: string;
      body?: string;
      threadId?: string;
      to?: string;
      messageId?: string;
      inReplyTo?: string;
      references?: string;
    };
    let bodyPlain = (d.body as string) || '';
    // Strip HTML tags before storage so signal extraction works on clean text
    if (bodyPlain.includes('<')) {
      bodyPlain = stripHtml(bodyPlain);
    }
    // Cap body to avoid bloated storage from newsletters / long threads
    if (bodyPlain.length > BODY_MAX_CHARS) {
      bodyPlain = bodyPlain.slice(0, BODY_MAX_CHARS);
    }
    let subject = (d.subject as string) || '';

    // Post-fetch relevance filter:
    // - filterKeywords must match in subject or body (topic relevance)
    // - teamMembers match in sender name or body only — NOT the "to" field, because
    //   the "to" field is always the inbox owner's email (e.g. siddh4489@gmail.com),
    //   which would cause every email to match a name like "Siddh"
    if (hasFilters) {
      const subjectBody = [subject, bodyPlain].join(' ').toLowerCase();
      const senderText = (d.from || '').toLowerCase();

      let matches = false;
      if (filterKeywords.length > 0) {
        matches = filterKeywords.some((term) => subjectBody.includes(term.toLowerCase()));
      }
      if (!matches && teamMembers.length > 0) {
        // Match team members only in sender name and body (not email address / to field)
        const senderName = senderText.replace(/<[^>]+>/g, ' '); // strip email address part
        const memberText = [subject, bodyPlain, senderName].join(' ').toLowerCase();
        matches = teamMembers.some((term) => memberText.includes(term.toLowerCase()));
      }
      if (!matches) {
        skippedCount++;
        continue;
      }
    }
    if (project.config?.redact_pii === true) {
      if (bodyPlain) bodyPlain = redactContent(bodyPlain);
      if (subject) subject = redactContent(subject);
    }
    const receivedAt = d.date || new Date().toISOString();
    const id = randomUUID();
    const toRecipients = d.to ? JSON.stringify([d.to]) : '[]';
    // Parse "Name <email@domain.com>" format from the from field
    const fromRaw = (d.from as string) || '';
    const emailMatch = fromRaw.match(/<([^>]+)>/);
    const senderEmail = emailMatch ? emailMatch[1] : (fromRaw.includes('@') ? fromRaw.trim() : null);
    const senderName = fromRaw.replace(/<[^>]+>/, '').trim().replace(/^"|"$/g, '') || fromRaw || null;
    const msgId = (d.messageId as string) || null;
    await query(
      `INSERT INTO pulse_emails (id, user_id, project_id, external_id, thread_id, subject, body_plain, sender_email, sender_name, to_recipients, received_at, metadata, message_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        userId,
        projectId,
        msg.id,
        (d.threadId as string) || null,
        subject,
        bodyPlain,
        senderEmail,
        senderName,
        toRecipients,
        receivedAt,
        '{}',
        msgId,
      ]
    );

    // External reply detection: if this email is a reply, mark the original as replied
    const replyToId = (d.inReplyTo as string) || null;
    if (replyToId) {
      await query(
        `UPDATE pulse_emails SET replied_at = ?, sla_alerted_at = NULL
         WHERE project_id = ? AND message_id = ? AND replied_at IS NULL`,
        [receivedAt, projectId, replyToId]
      ).catch(() => {});
    }

    newCount++;
    newEmailIds.push(id);
  }

  await updateLastIngested(projectId, new Date().toISOString());
  await query(
    `UPDATE pulse_email_ingest_log SET status = 'success', new_count = ?, skipped_count = ?, completed_at = ? WHERE id = ?`,
    [newCount, skippedCount, new Date().toISOString(), logId]
  ).catch(() => {});
  return { projectId, newCount, skippedCount, newEmailIds };
  } catch (e) {
    await query(
      `UPDATE pulse_email_ingest_log SET status = 'error', error_message = ?, completed_at = ? WHERE id = ?`,
      [(e as Error).message, new Date().toISOString(), logId]
    ).catch(() => {});
    throw e;
  }
}
