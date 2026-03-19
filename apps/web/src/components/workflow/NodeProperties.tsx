'use client';

import { useState, useEffect } from 'react';
import { X, Settings, Trash2, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

interface ConfigField {
  type: 'string' | 'number' | 'boolean' | 'select' | 'code' | 'json' | 'expression';
  label: string;
  description?: string;
  required?: boolean;
  default?: unknown;
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
}

interface NodePropertiesProps {
  nodeId: string;
  nodeName: string;
  nodeType: string;
  config: Record<string, unknown>;
  onClose: () => void;
  onUpdate: (nodeId: string, updates: { name?: string; config?: Record<string, unknown> }) => void;
  onDelete: (nodeId: string) => void;
  onDuplicate: (nodeId: string) => void;
}

const NODE_CONFIG_SCHEMAS: Record<string, Record<string, ConfigField>> = {
  trigger_manual: {},
  trigger_webhook: {
    path: { type: 'string', label: 'Path', description: 'Webhook path suffix' },
  },
  trigger_schedule: {
    cron: { type: 'string', label: 'Cron Expression', placeholder: '0 9 * * *', required: true },
    timezone: { type: 'string', label: 'Timezone', default: 'UTC' },
  },
  http_request: {
    url: { type: 'expression', label: 'URL', required: true, placeholder: 'https://api.example.com/...' },
    method: {
      type: 'select',
      label: 'Method',
      options: [
        { value: 'GET', label: 'GET' },
        { value: 'POST', label: 'POST' },
        { value: 'PUT', label: 'PUT' },
        { value: 'PATCH', label: 'PATCH' },
        { value: 'DELETE', label: 'DELETE' },
      ],
      default: 'GET',
    },
    headers: { type: 'json', label: 'Headers', placeholder: '{"Authorization": "Bearer ..."}' },
    body: { type: 'json', label: 'Body' },
    timeout: { type: 'number', label: 'Timeout (ms)', default: 30000 },
  },
  code: {
    code: {
      type: 'code',
      label: 'JavaScript Code',
      required: true,
      placeholder: '// Access data with $input, $node\nreturn { result: $input.value * 2 };',
    },
  },
  if: {
    condition: {
      type: 'expression',
      label: 'Condition',
      required: true,
      placeholder: '$input.value > 10',
    },
  },
  switch: {
    value: { type: 'expression', label: 'Value', required: true },
    cases: { type: 'json', label: 'Cases', default: [], placeholder: '[{"value": "a", "output": "case_a"}]' },
    default: { type: 'string', label: 'Default Output', default: 'default' },
  },
  loop: {
    items: { type: 'expression', label: 'Items', required: true, placeholder: '$input.items' },
    maxIterations: { type: 'number', label: 'Max Iterations', default: 100 },
  },
  set: {
    assignments: {
      type: 'json',
      label: 'Assignments',
      required: true,
      placeholder: '{"key": "value", "computed": "={{$input.x}}"}',
    },
  },
  merge: {
    mode: {
      type: 'select',
      label: 'Mode',
      options: [
        { value: 'append', label: 'Append' },
        { value: 'object', label: 'Object' },
      ],
      default: 'append',
    },
    inputs: { type: 'json', label: 'Input Node Names', default: [], placeholder: '["Node1", "Node2"]' },
  },
  wait: {
    seconds: { type: 'number', label: 'Seconds', default: 1 },
  },
  vector_search: {
    query: { type: 'expression', label: 'Query', required: true },
    collection: { type: 'string', label: 'Collection' },
    limit: { type: 'number', label: 'Limit', default: 5 },
  },
  rag_chat: {
    message: { type: 'expression', label: 'Message', required: true },
    collection: { type: 'string', label: 'Collection' },
    systemPrompt: { type: 'string', label: 'System Prompt' },
  },
  agent_run: {
    agentId: { type: 'string', label: 'Agent ID', required: true },
    input: { type: 'expression', label: 'Input', required: true },
  },
  send_email: {
    to: { type: 'expression', label: 'To', required: true },
    subject: { type: 'expression', label: 'Subject', required: true },
    body: { type: 'expression', label: 'Body', required: true },
  },
  send_slack: {
    webhookUrl: { type: 'string', label: 'Webhook URL', required: true },
    message: { type: 'expression', label: 'Message', required: true },
    channel: { type: 'string', label: 'Channel' },
  },
  subworkflow: {
    workflowId: { type: 'string', label: 'Workflow ID', required: true },
    input: { type: 'json', label: 'Input' },
  },
  salesforce: {
    orgId: { type: 'string', label: 'Org ID', required: true },
    action: {
      type: 'select',
      label: 'Action',
      options: [
        { value: 'query', label: 'SOQL Query' },
        { value: 'create', label: 'Create Record' },
        { value: 'update', label: 'Update Record' },
        { value: 'delete', label: 'Delete Record' },
      ],
    },
    soql: { type: 'string', label: 'SOQL (for query)' },
    object: { type: 'string', label: 'Object API Name' },
    recordId: { type: 'string', label: 'Record ID (for update/delete)' },
    data: { type: 'json', label: 'Record Data' },
  },
};

export function NodeProperties({
  nodeId,
  nodeName,
  nodeType,
  config,
  onClose,
  onUpdate,
  onDelete,
  onDuplicate,
}: NodePropertiesProps) {
  const [localName, setLocalName] = useState(nodeName);
  const [localConfig, setLocalConfig] = useState<Record<string, unknown>>(config);

  const schema = NODE_CONFIG_SCHEMAS[nodeType] || {};

  useEffect(() => {
    setLocalName(nodeName);
    setLocalConfig(config);
  }, [nodeId, nodeName, config]);

  const handleNameChange = (name: string) => {
    setLocalName(name);
    onUpdate(nodeId, { name });
  };

  const handleConfigChange = (key: string, value: unknown) => {
    const newConfig = { ...localConfig, [key]: value };
    setLocalConfig(newConfig);
    onUpdate(nodeId, { config: newConfig });
  };

  const renderField = (key: string, field: ConfigField) => {
    const value = localConfig[key] ?? field.default ?? '';

    switch (field.type) {
      case 'string':
      case 'expression':
        return (
          <Input
            value={String(value)}
            onChange={(e) => handleConfigChange(key, e.target.value)}
            placeholder={field.placeholder}
            className={cn(field.type === 'expression' && 'font-mono text-sm')}
          />
        );

      case 'number':
        return (
          <Input
            type="number"
            value={value === '' ? '' : Number(value)}
            onChange={(e) => handleConfigChange(key, e.target.value ? Number(e.target.value) : '')}
            placeholder={field.placeholder}
          />
        );

      case 'boolean':
        return (
          <Switch checked={Boolean(value)} onCheckedChange={(checked) => handleConfigChange(key, checked)} />
        );

      case 'select':
        return (
          <Select value={String(value)} onValueChange={(v) => handleConfigChange(key, v)}>
            <SelectTrigger>
              <SelectValue placeholder="Select..." />
            </SelectTrigger>
            <SelectContent>
              {field.options?.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );

      case 'code':
      case 'json':
        return (
          <Textarea
            value={typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
            onChange={(e) => {
              if (field.type === 'json') {
                try {
                  handleConfigChange(key, JSON.parse(e.target.value));
                } catch {
                  handleConfigChange(key, e.target.value);
                }
              } else {
                handleConfigChange(key, e.target.value);
              }
            }}
            placeholder={field.placeholder}
            className="font-mono text-sm min-h-[100px]"
          />
        );

      default:
        return (
          <Input
            value={String(value)}
            onChange={(e) => handleConfigChange(key, e.target.value)}
            placeholder={field.placeholder}
          />
        );
    }
  };

  return (
    <div className="w-80 bg-background border-l border-border flex flex-col h-full">
      <div className="flex items-center justify-between p-3 border-b border-border">
        <div className="flex items-center gap-2">
          <Settings className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">Node Properties</h3>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} className="h-8 w-8">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="space-y-2">
          <Label>Node Name</Label>
          <Input value={localName} onChange={(e) => handleNameChange(e.target.value)} />
        </div>

        <div className="text-xs text-muted-foreground bg-muted px-2 py-1 rounded">
          Type: <span className="font-medium">{nodeType.replace(/_/g, ' ')}</span>
        </div>

        {Object.entries(schema).map(([key, field]) => (
          <div key={key} className="space-y-2">
            <Label className="flex items-center gap-1">
              {field.label}
              {field.required && <span className="text-red-500">*</span>}
            </Label>
            {field.description && <p className="text-xs text-muted-foreground">{field.description}</p>}
            {renderField(key, field)}
          </div>
        ))}

        {Object.keys(schema).length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-4">
            This node has no configurable properties.
          </p>
        )}
      </div>

      <div className="p-3 border-t border-border flex gap-2">
        <Button variant="outline" size="sm" className="flex-1" onClick={() => onDuplicate(nodeId)}>
          <Copy className="h-4 w-4 mr-1" />
          Duplicate
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="flex-1 text-destructive hover:text-destructive"
          onClick={() => onDelete(nodeId)}
        >
          <Trash2 className="h-4 w-4 mr-1" />
          Delete
        </Button>
      </div>
    </div>
  );
}
