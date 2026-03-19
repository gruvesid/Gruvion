/**
 * Pulse Webhook Notifier — send Slack and Teams alerts on RED health transitions.
 */

export interface WebhookAlertPayload {
  projectName: string;
  projectId: string;
  previousScore: string | null;
  appUrl: string;
}

/** Send a Slack Block Kit message to the configured webhook URL. */
export async function sendSlackAlert(webhookUrl: string, payload: WebhookAlertPayload): Promise<void> {
  const { projectName, projectId, previousScore, appUrl } = payload;
  const prevLabel = previousScore
    ? previousScore.charAt(0).toUpperCase() + previousScore.slice(1)
    : 'Unknown';
  const projectUrl = `${appUrl}/pulse/projects/${projectId}`;

  const body = {
    blocks: [
      {
        type: 'header',
        text: { type: 'plain_text', text: '🔴 Pulse Health Alert', emoji: true },
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*${projectName}* health has dropped from *${prevLabel}* → *Red*.\nImmediate attention may be required.`,
        },
      },
      {
        type: 'actions',
        elements: [
          {
            type: 'button',
            text: { type: 'plain_text', text: 'View Project →', emoji: true },
            url: projectUrl,
            style: 'danger',
          },
        ],
      },
      { type: 'divider' },
      {
        type: 'context',
        elements: [{ type: 'mrkdwn', text: 'Gruveon Pulse — AI-powered email relationship health monitoring' }],
      },
    ],
  };

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Slack webhook responded ${res.status}`);
  }
}

/** Send a Microsoft Teams MessageCard to the configured webhook URL. */
export async function sendTeamsAlert(webhookUrl: string, payload: WebhookAlertPayload): Promise<void> {
  const { projectName, projectId, previousScore, appUrl } = payload;
  const prevLabel = previousScore
    ? previousScore.charAt(0).toUpperCase() + previousScore.slice(1)
    : 'Unknown';
  const projectUrl = `${appUrl}/pulse/projects/${projectId}`;

  const body = {
    '@type': 'MessageCard',
    '@context': 'http://schema.org/extensions',
    themeColor: 'EF4444',
    summary: `Pulse Health Alert — ${projectName}`,
    sections: [
      {
        activityTitle: `🔴 Pulse Health Alert`,
        activitySubtitle: `Project: **${projectName}**`,
        activityText: `Health has dropped from **${prevLabel}** to **Red**. Immediate attention may be required.`,
        markdown: true,
      },
    ],
    potentialAction: [
      {
        '@type': 'OpenUri',
        name: 'View Project →',
        targets: [{ os: 'default', uri: projectUrl }],
      },
    ],
  };

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Teams webhook responded ${res.status}`);
  }
}
