import type {
  ConnectorDefinition,
  ConnectorHandler,
  ActionDefinition,
  ConnectorExecuteContext,
  ConnectorActionResult,
} from './types';

export const emailConnectorDefinition: ConnectorDefinition = {
  id: 'email',
  name: 'Email (SMTP)',
  description: 'Send emails via SMTP server',
  version: '1.0.0',
  icon: 'mail',
  category: 'email',
  auth: {
    type: 'custom',
    fields: [
      {
        name: 'host',
        label: 'SMTP Host',
        type: 'string',
        required: true,
        placeholder: 'smtp.gmail.com',
      },
      {
        name: 'port',
        label: 'SMTP Port',
        type: 'number',
        required: true,
        default: 587,
        validation: { min: 1, max: 65535 },
      },
      {
        name: 'secure',
        label: 'Use SSL/TLS',
        type: 'boolean',
        required: false,
        default: false,
        description: 'Use SSL/TLS (true for port 465)',
      },
      {
        name: 'username',
        label: 'Username',
        type: 'string',
        required: true,
        placeholder: 'your-email@gmail.com',
      },
      {
        name: 'password',
        label: 'Password / App Password',
        type: 'password',
        required: true,
        description: 'Use app password for Gmail/Outlook',
      },
      {
        name: 'fromName',
        label: 'From Name',
        type: 'string',
        required: false,
        placeholder: 'Gruveon Notifications',
      },
      {
        name: 'fromEmail',
        label: 'From Email',
        type: 'email',
        required: false,
        description: 'Defaults to username if not set',
      },
    ],
  },
  triggers: [],
  actions: [
    {
      id: 'send_email',
      name: 'Send Email',
      description: 'Send an email message',
      inputFields: [
        {
          name: 'to',
          label: 'To',
          type: 'string',
          required: true,
          placeholder: 'recipient@example.com',
          description: 'Comma-separated for multiple recipients',
        },
        {
          name: 'cc',
          label: 'CC',
          type: 'string',
          required: false,
          description: 'Comma-separated CC recipients',
        },
        {
          name: 'bcc',
          label: 'BCC',
          type: 'string',
          required: false,
          description: 'Comma-separated BCC recipients',
        },
        {
          name: 'subject',
          label: 'Subject',
          type: 'string',
          required: true,
        },
        {
          name: 'body',
          label: 'Body (Plain Text)',
          type: 'string',
          required: false,
        },
        {
          name: 'html',
          label: 'Body (HTML)',
          type: 'string',
          required: false,
          description: 'HTML body content',
        },
        {
          name: 'replyTo',
          label: 'Reply To',
          type: 'email',
          required: false,
        },
        {
          name: 'priority',
          label: 'Priority',
          type: 'select',
          required: false,
          default: 'normal',
          options: [
            { value: 'high', label: 'High' },
            { value: 'normal', label: 'Normal' },
            { value: 'low', label: 'Low' },
          ],
        },
      ],
      outputSchema: {
        type: 'object',
        properties: {
          messageId: { type: 'string' },
          accepted: { type: 'array' },
          rejected: { type: 'array' },
        },
      },
    },
    {
      id: 'send_template_email',
      name: 'Send Template Email',
      description: 'Send an email using a template with variable substitution',
      inputFields: [
        {
          name: 'to',
          label: 'To',
          type: 'string',
          required: true,
        },
        {
          name: 'subject',
          label: 'Subject Template',
          type: 'string',
          required: true,
          description: 'Use {{variable}} for placeholders',
        },
        {
          name: 'bodyTemplate',
          label: 'Body Template (HTML)',
          type: 'string',
          required: true,
          description: 'HTML template with {{variable}} placeholders',
        },
        {
          name: 'variables',
          label: 'Template Variables',
          type: 'json',
          required: true,
          description: 'JSON object with variable values',
        },
      ],
    },
  ],
};

function encodeBase64(str: string): string {
  return Buffer.from(str).toString('base64');
}

function generateBoundary(): string {
  return `----=_Part_${Date.now()}_${Math.random().toString(36).substring(2)}`;
}

function buildMimeMessage(options: {
  from: string;
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
  priority?: 'high' | 'normal' | 'low';
}): string {
  const boundary = generateBoundary();
  const lines: string[] = [];

  lines.push(`From: ${options.from}`);
  lines.push(`To: ${options.to}`);
  if (options.cc) lines.push(`Cc: ${options.cc}`);
  if (options.replyTo) lines.push(`Reply-To: ${options.replyTo}`);

  lines.push(`Subject: =?UTF-8?B?${encodeBase64(options.subject)}?=`);
  lines.push(`Date: ${new Date().toUTCString()}`);
  lines.push('MIME-Version: 1.0');

  if (options.priority === 'high') {
    lines.push('X-Priority: 1');
    lines.push('Importance: high');
  } else if (options.priority === 'low') {
    lines.push('X-Priority: 5');
    lines.push('Importance: low');
  }

  if (options.text && options.html) {
    lines.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
    lines.push('');
    lines.push(`--${boundary}`);
    lines.push('Content-Type: text/plain; charset=UTF-8');
    lines.push('Content-Transfer-Encoding: base64');
    lines.push('');
    lines.push(encodeBase64(options.text));
    lines.push(`--${boundary}`);
    lines.push('Content-Type: text/html; charset=UTF-8');
    lines.push('Content-Transfer-Encoding: base64');
    lines.push('');
    lines.push(encodeBase64(options.html));
    lines.push(`--${boundary}--`);
  } else if (options.html) {
    lines.push('Content-Type: text/html; charset=UTF-8');
    lines.push('Content-Transfer-Encoding: base64');
    lines.push('');
    lines.push(encodeBase64(options.html));
  } else {
    lines.push('Content-Type: text/plain; charset=UTF-8');
    lines.push('Content-Transfer-Encoding: base64');
    lines.push('');
    lines.push(encodeBase64(options.text || ''));
  }

  return lines.join('\r\n');
}

async function sendSmtpEmail(
  config: {
    host: string;
    port: number;
    secure: boolean;
    username: string;
    password: string;
    fromName?: string;
    fromEmail?: string;
  },
  email: {
    to: string;
    cc?: string;
    bcc?: string;
    subject: string;
    body?: string;
    html?: string;
    replyTo?: string;
    priority?: 'high' | 'normal' | 'low';
  }
): Promise<{ messageId: string; accepted: string[]; rejected: string[] }> {
  const net = await import('net');
  const tls = await import('tls');

  return new Promise((resolve, reject) => {
    let socket: typeof net.Socket.prototype | typeof tls.TLSSocket.prototype;
    let connected = false;
    let responseBuffer = '';
    let commandQueue: Array<{ command: string; expectedCode: number; resolve: () => void; reject: (err: Error) => void }> = [];
    let currentCommand: typeof commandQueue[0] | null = null;

    const fromEmail = config.fromEmail || config.username;
    const fromAddress = config.fromName ? `${config.fromName} <${fromEmail}>` : fromEmail;

    const recipients = [
      ...email.to.split(',').map((e) => e.trim()),
      ...(email.cc ? email.cc.split(',').map((e) => e.trim()) : []),
      ...(email.bcc ? email.bcc.split(',').map((e) => e.trim()) : []),
    ];

    const accepted: string[] = [];
    const rejected: string[] = [];

    const messageId = `<${Date.now()}.${Math.random().toString(36).substring(2)}@gruveon>`;

    const mimeMessage = buildMimeMessage({
      from: fromAddress,
      to: email.to,
      cc: email.cc,
      subject: email.subject,
      text: email.body,
      html: email.html,
      replyTo: email.replyTo,
      priority: email.priority as 'high' | 'normal' | 'low',
    });

    function sendCommand(command: string, expectedCode: number): Promise<void> {
      return new Promise((res, rej) => {
        commandQueue.push({ command, expectedCode, resolve: res, reject: rej });
        processQueue();
      });
    }

    function processQueue() {
      if (currentCommand || commandQueue.length === 0) return;

      currentCommand = commandQueue.shift()!;
      socket.write(currentCommand.command + '\r\n');
    }

    function handleResponse(response: string) {
      const code = parseInt(response.substring(0, 3), 10);
      const isMultiline = response[3] === '-';

      if (isMultiline) return;

      if (currentCommand) {
        if (code === currentCommand.expectedCode || (currentCommand.expectedCode === 250 && code >= 200 && code < 300)) {
          currentCommand.resolve();
        } else {
          currentCommand.reject(new Error(`SMTP error ${code}: ${response}`));
        }
        currentCommand = null;
        processQueue();
      }
    }

    function onData(data: Buffer) {
      responseBuffer += data.toString();
      const lines = responseBuffer.split('\r\n');
      responseBuffer = lines.pop() || '';

      for (const line of lines) {
        if (line) handleResponse(line);
      }
    }

    function onConnect() {
      connected = true;
    }

    async function performHandshake() {
      try {
        await sendCommand(`EHLO ${config.host}`, 250);

        if (!config.secure && config.port !== 465) {
          try {
            await sendCommand('STARTTLS', 220);
            const tlsSocket = tls.connect({
              socket: socket as any,
              host: config.host,
              rejectUnauthorized: false,
            });
            socket = tlsSocket;
            socket.on('data', onData);
            await sendCommand(`EHLO ${config.host}`, 250);
          } catch {
            // STARTTLS not supported, continue without
          }
        }

        const authString = encodeBase64(`\0${config.username}\0${config.password}`);
        await sendCommand(`AUTH PLAIN ${authString}`, 235);

        await sendCommand(`MAIL FROM:<${fromEmail}>`, 250);

        for (const recipient of recipients) {
          try {
            await sendCommand(`RCPT TO:<${recipient}>`, 250);
            accepted.push(recipient);
          } catch {
            rejected.push(recipient);
          }
        }

        if (accepted.length === 0) {
          throw new Error('All recipients rejected');
        }

        await sendCommand('DATA', 354);
        socket.write(mimeMessage + '\r\n.\r\n');
        await new Promise<void>((res, rej) => {
          commandQueue.push({ command: '', expectedCode: 250, resolve: res, reject: rej });
        });

        await sendCommand('QUIT', 221);

        socket.end();
        resolve({ messageId, accepted, rejected });
      } catch (error) {
        socket.destroy();
        reject(error);
      }
    }

    if (config.secure || config.port === 465) {
      socket = tls.connect({
        host: config.host,
        port: config.port,
        rejectUnauthorized: false,
      });
    } else {
      socket = net.createConnection({
        host: config.host,
        port: config.port,
      });
    }

    socket.on('connect', onConnect);
    socket.on('secureConnect', onConnect);
    socket.on('data', onData);
    socket.on('error', (err: Error) => reject(err));

    socket.once('data', () => {
      performHandshake();
    });

    setTimeout(() => {
      if (!connected) {
        socket.destroy();
        reject(new Error('Connection timeout'));
      }
    }, 30000);
  });
}

function substituteVariables(template: string, variables: Record<string, unknown>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return variables[key] !== undefined ? String(variables[key]) : match;
  });
}

async function executeAction(
  action: ActionDefinition,
  inputs: Record<string, unknown>,
  context: ConnectorExecuteContext
): Promise<ConnectorActionResult> {
  const startTime = Date.now();

  const credData = context.credential.data;

  const config = {
    host: credData.host as string,
    port: (credData.port as number) || 587,
    secure: (credData.secure as boolean) || false,
    username: credData.username as string,
    password: credData.password as string,
    fromName: credData.fromName as string | undefined,
    fromEmail: credData.fromEmail as string | undefined,
  };

  if (!config.host || !config.username || !config.password) {
    return {
      success: false,
      error: 'SMTP configuration incomplete',
      executionTimeMs: Date.now() - startTime,
    };
  }

  try {
    if (action.id === 'send_email') {
      const result = await sendSmtpEmail(config, {
        to: inputs.to as string,
        cc: inputs.cc as string | undefined,
        bcc: inputs.bcc as string | undefined,
        subject: inputs.subject as string,
        body: inputs.body as string | undefined,
        html: inputs.html as string | undefined,
        replyTo: inputs.replyTo as string | undefined,
        priority: inputs.priority as 'high' | 'normal' | 'low' | undefined,
      });

      return {
        success: true,
        data: result,
        executionTimeMs: Date.now() - startTime,
      };
    }

    if (action.id === 'send_template_email') {
      const variables = inputs.variables as Record<string, unknown>;
      const subject = substituteVariables(inputs.subject as string, variables);
      const html = substituteVariables(inputs.bodyTemplate as string, variables);

      const result = await sendSmtpEmail(config, {
        to: inputs.to as string,
        subject,
        html,
      });

      return {
        success: true,
        data: result,
        executionTimeMs: Date.now() - startTime,
      };
    }

    return {
      success: false,
      error: `Unknown action: ${action.id}`,
      executionTimeMs: Date.now() - startTime,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      executionTimeMs: Date.now() - startTime,
    };
  }
}

async function testConnection(
  context: ConnectorExecuteContext
): Promise<{ success: boolean; error?: string }> {
  const credData = context.credential.data;
  const net = await import('net');
  const tls = await import('tls');

  return new Promise((resolve) => {
    const host = credData.host as string;
    const port = (credData.port as number) || 587;
    const secure = (credData.secure as boolean) || false;

    const onError = (err: Error) => {
      resolve({ success: false, error: err.message });
    };

    const onConnect = () => {
      socket.destroy();
      resolve({ success: true });
    };

    let socket: typeof net.Socket.prototype | typeof tls.TLSSocket.prototype;

    if (secure || port === 465) {
      socket = tls.connect({ host, port, rejectUnauthorized: false }, onConnect);
    } else {
      socket = net.createConnection({ host, port }, onConnect);
    }

    socket.on('error', onError);

    setTimeout(() => {
      socket.destroy();
      resolve({ success: false, error: 'Connection timeout' });
    }, 10000);
  });
}

export const emailConnector: ConnectorHandler = {
  definition: emailConnectorDefinition,
  executeAction,
  testConnection,
};
