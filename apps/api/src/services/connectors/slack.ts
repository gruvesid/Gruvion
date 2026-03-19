import type {
  ConnectorDefinition,
  ConnectorHandler,
  ActionDefinition,
  ConnectorExecuteContext,
  ConnectorActionResult,
} from './types';

const SLACK_API_BASE = 'https://slack.com/api';

export const slackConnectorDefinition: ConnectorDefinition = {
  id: 'slack',
  name: 'Slack',
  description: 'Send messages, create channels, and interact with Slack workspaces',
  version: '1.0.0',
  icon: 'slack',
  category: 'communication',
  baseUrl: SLACK_API_BASE,
  auth: {
    type: 'oauth2',
    fields: [],
    oauth2: {
      authorizationUrl: 'https://slack.com/oauth/v2/authorize',
      tokenUrl: 'https://slack.com/api/oauth.v2.access',
      scopes: [
        'chat:write',
        'channels:read',
        'channels:write',
        'users:read',
        'files:write',
        'reactions:write',
      ],
    },
  },
  triggers: [
    {
      id: 'new_message',
      name: 'New Message',
      description: 'Trigger when a new message is posted in a channel',
      type: 'webhook',
      configFields: [
        {
          name: 'channelId',
          label: 'Channel',
          type: 'string',
          required: true,
          description: 'Channel ID to monitor',
        },
      ],
      outputSchema: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          user: { type: 'string' },
          channel: { type: 'string' },
          ts: { type: 'string' },
        },
      },
    },
    {
      id: 'reaction_added',
      name: 'Reaction Added',
      description: 'Trigger when a reaction is added to a message',
      type: 'webhook',
      configFields: [
        {
          name: 'channelId',
          label: 'Channel',
          type: 'string',
          required: false,
          description: 'Channel ID to monitor (optional)',
        },
        {
          name: 'reaction',
          label: 'Reaction Emoji',
          type: 'string',
          required: false,
          description: 'Specific emoji to filter (optional)',
        },
      ],
    },
  ],
  actions: [
    {
      id: 'send_message',
      name: 'Send Message',
      description: 'Send a message to a Slack channel or user',
      inputFields: [
        {
          name: 'channel',
          label: 'Channel or User',
          type: 'string',
          required: true,
          placeholder: '#general or @user or C1234567890',
          description: 'Channel name, user mention, or ID',
        },
        {
          name: 'text',
          label: 'Message Text',
          type: 'string',
          required: true,
          description: 'Plain text message content',
        },
        {
          name: 'blocks',
          label: 'Block Kit Blocks',
          type: 'json',
          required: false,
          description: 'Slack Block Kit blocks for rich formatting',
        },
        {
          name: 'attachments',
          label: 'Attachments',
          type: 'json',
          required: false,
          description: 'Legacy attachments',
        },
        {
          name: 'threadTs',
          label: 'Thread Timestamp',
          type: 'string',
          required: false,
          description: 'Reply to a specific thread',
        },
        {
          name: 'unfurlLinks',
          label: 'Unfurl Links',
          type: 'boolean',
          required: false,
          default: true,
        },
      ],
      outputSchema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          channel: { type: 'string' },
          ts: { type: 'string' },
          message: { type: 'object' },
        },
      },
    },
    {
      id: 'update_message',
      name: 'Update Message',
      description: 'Update an existing message',
      inputFields: [
        {
          name: 'channel',
          label: 'Channel',
          type: 'string',
          required: true,
        },
        {
          name: 'ts',
          label: 'Message Timestamp',
          type: 'string',
          required: true,
          description: 'Timestamp of the message to update',
        },
        {
          name: 'text',
          label: 'New Text',
          type: 'string',
          required: true,
        },
        {
          name: 'blocks',
          label: 'Block Kit Blocks',
          type: 'json',
          required: false,
        },
      ],
    },
    {
      id: 'delete_message',
      name: 'Delete Message',
      description: 'Delete a message from a channel',
      inputFields: [
        {
          name: 'channel',
          label: 'Channel',
          type: 'string',
          required: true,
        },
        {
          name: 'ts',
          label: 'Message Timestamp',
          type: 'string',
          required: true,
        },
      ],
    },
    {
      id: 'add_reaction',
      name: 'Add Reaction',
      description: 'Add an emoji reaction to a message',
      inputFields: [
        {
          name: 'channel',
          label: 'Channel',
          type: 'string',
          required: true,
        },
        {
          name: 'ts',
          label: 'Message Timestamp',
          type: 'string',
          required: true,
        },
        {
          name: 'name',
          label: 'Emoji Name',
          type: 'string',
          required: true,
          placeholder: 'thumbsup',
          description: 'Emoji name without colons',
        },
      ],
    },
    {
      id: 'list_channels',
      name: 'List Channels',
      description: 'Get a list of channels in the workspace',
      inputFields: [
        {
          name: 'types',
          label: 'Channel Types',
          type: 'string',
          required: false,
          default: 'public_channel,private_channel',
          description: 'Comma-separated list of channel types',
        },
        {
          name: 'limit',
          label: 'Limit',
          type: 'number',
          required: false,
          default: 100,
          validation: { min: 1, max: 1000 },
        },
      ],
      outputSchema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          channels: { type: 'array' },
        },
      },
    },
    {
      id: 'get_user',
      name: 'Get User Info',
      description: 'Get information about a user',
      inputFields: [
        {
          name: 'user',
          label: 'User ID',
          type: 'string',
          required: true,
          placeholder: 'U1234567890',
        },
      ],
      outputSchema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          user: { type: 'object' },
        },
      },
    },
    {
      id: 'upload_file',
      name: 'Upload File',
      description: 'Upload a file to Slack',
      inputFields: [
        {
          name: 'channels',
          label: 'Channels',
          type: 'string',
          required: true,
          description: 'Comma-separated channel IDs',
        },
        {
          name: 'content',
          label: 'File Content',
          type: 'string',
          required: true,
        },
        {
          name: 'filename',
          label: 'Filename',
          type: 'string',
          required: true,
        },
        {
          name: 'title',
          label: 'Title',
          type: 'string',
          required: false,
        },
        {
          name: 'initialComment',
          label: 'Initial Comment',
          type: 'string',
          required: false,
        },
      ],
    },
    {
      id: 'create_channel',
      name: 'Create Channel',
      description: 'Create a new channel',
      inputFields: [
        {
          name: 'name',
          label: 'Channel Name',
          type: 'string',
          required: true,
          validation: { maxLength: 80 },
        },
        {
          name: 'isPrivate',
          label: 'Private Channel',
          type: 'boolean',
          required: false,
          default: false,
        },
      ],
    },
  ],
};

async function executeAction(
  action: ActionDefinition,
  inputs: Record<string, unknown>,
  context: ConnectorExecuteContext
): Promise<ConnectorActionResult> {
  const startTime = Date.now();

  const accessToken = context.credential.data.accessToken as string;
  if (!accessToken) {
    return {
      success: false,
      error: 'No access token available',
      executionTimeMs: Date.now() - startTime,
    };
  }

  try {
    switch (action.id) {
      case 'send_message':
        return await sendMessage(inputs, accessToken, startTime);
      case 'update_message':
        return await updateMessage(inputs, accessToken, startTime);
      case 'delete_message':
        return await deleteMessage(inputs, accessToken, startTime);
      case 'add_reaction':
        return await addReaction(inputs, accessToken, startTime);
      case 'list_channels':
        return await listChannels(inputs, accessToken, startTime);
      case 'get_user':
        return await getUser(inputs, accessToken, startTime);
      case 'upload_file':
        return await uploadFile(inputs, accessToken, startTime);
      case 'create_channel':
        return await createChannel(inputs, accessToken, startTime);
      default:
        return {
          success: false,
          error: `Unknown action: ${action.id}`,
          executionTimeMs: Date.now() - startTime,
        };
    }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      executionTimeMs: Date.now() - startTime,
    };
  }
}

async function slackApiCall(
  method: string,
  token: string,
  body?: Record<string, unknown>
): Promise<unknown> {
  const response = await fetch(`${SLACK_API_BASE}/${method}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await response.json();

  if (!data.ok) {
    throw new Error(data.error || 'Slack API error');
  }

  return data;
}

async function sendMessage(
  inputs: Record<string, unknown>,
  token: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const body: Record<string, unknown> = {
    channel: inputs.channel,
    text: inputs.text,
  };

  if (inputs.blocks) body.blocks = inputs.blocks;
  if (inputs.attachments) body.attachments = inputs.attachments;
  if (inputs.threadTs) body.thread_ts = inputs.threadTs;
  if (inputs.unfurlLinks !== undefined) body.unfurl_links = inputs.unfurlLinks;

  const data = await slackApiCall('chat.postMessage', token, body);

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function updateMessage(
  inputs: Record<string, unknown>,
  token: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const body: Record<string, unknown> = {
    channel: inputs.channel,
    ts: inputs.ts,
    text: inputs.text,
  };

  if (inputs.blocks) body.blocks = inputs.blocks;

  const data = await slackApiCall('chat.update', token, body);

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function deleteMessage(
  inputs: Record<string, unknown>,
  token: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const data = await slackApiCall('chat.delete', token, {
    channel: inputs.channel,
    ts: inputs.ts,
  });

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function addReaction(
  inputs: Record<string, unknown>,
  token: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const data = await slackApiCall('reactions.add', token, {
    channel: inputs.channel,
    timestamp: inputs.ts,
    name: inputs.name,
  });

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function listChannels(
  inputs: Record<string, unknown>,
  token: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const data = await slackApiCall('conversations.list', token, {
    types: inputs.types || 'public_channel,private_channel',
    limit: inputs.limit || 100,
  });

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function getUser(
  inputs: Record<string, unknown>,
  token: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const data = await slackApiCall('users.info', token, {
    user: inputs.user,
  });

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function uploadFile(
  inputs: Record<string, unknown>,
  token: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const data = await slackApiCall('files.upload', token, {
    channels: inputs.channels,
    content: inputs.content,
    filename: inputs.filename,
    title: inputs.title,
    initial_comment: inputs.initialComment,
  });

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function createChannel(
  inputs: Record<string, unknown>,
  token: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const data = await slackApiCall('conversations.create', token, {
    name: inputs.name,
    is_private: inputs.isPrivate || false,
  });

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function testConnection(
  context: ConnectorExecuteContext
): Promise<{ success: boolean; error?: string }> {
  const accessToken = context.credential.data.accessToken as string;
  if (!accessToken) {
    return { success: false, error: 'No access token' };
  }

  try {
    const response = await fetch(`${SLACK_API_BASE}/auth.test`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
    });

    const data = await response.json();
    if (!data.ok) {
      return { success: false, error: data.error || 'Auth test failed' };
    }

    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Connection test failed',
    };
  }
}

export const slackConnector: ConnectorHandler = {
  definition: slackConnectorDefinition,
  executeAction,
  testConnection,
};
