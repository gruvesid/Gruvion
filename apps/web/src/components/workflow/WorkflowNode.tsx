'use client';

import { memo } from 'react';
import { Handle, Position, NodeProps, Node } from '@xyflow/react';
import {
  Play,
  Webhook,
  Clock,
  Globe,
  Code,
  GitBranch,
  GitMerge,
  Repeat,
  Variable,
  Combine,
  Timer,
  Search,
  MessageSquare,
  Bot,
  Mail,
  MessageCircle,
  Workflow,
  LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export interface WorkflowNodeData extends Record<string, unknown> {
  label: string;
  type: string;
  config?: Record<string, unknown>;
  status?: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  error?: string;
}

const NODE_ICONS: Record<string, LucideIcon> = {
  trigger_manual: Play,
  trigger_webhook: Webhook,
  trigger_schedule: Clock,
  http_request: Globe,
  code: Code,
  if: GitBranch,
  switch: GitMerge,
  loop: Repeat,
  set: Variable,
  merge: Combine,
  wait: Timer,
  vector_search: Search,
  rag_chat: MessageSquare,
  agent_run: Bot,
  send_email: Mail,
  send_slack: MessageCircle,
  subworkflow: Workflow,
};

const NODE_COLORS: Record<string, { bg: string; border: string; icon: string }> = {
  trigger: { bg: 'bg-emerald-50', border: 'border-emerald-300', icon: 'text-emerald-600' },
  action: { bg: 'bg-blue-50', border: 'border-blue-300', icon: 'text-blue-600' },
  logic: { bg: 'bg-amber-50', border: 'border-amber-300', icon: 'text-amber-600' },
  ai: { bg: 'bg-purple-50', border: 'border-purple-300', icon: 'text-purple-600' },
  integration: { bg: 'bg-pink-50', border: 'border-pink-300', icon: 'text-pink-600' },
};

function getNodeCategory(type: string): string {
  if (type.startsWith('trigger_')) return 'trigger';
  if (['if', 'switch', 'loop', 'merge'].includes(type)) return 'logic';
  if (['vector_search', 'rag_chat', 'agent_run'].includes(type)) return 'ai';
  if (['send_email', 'send_slack'].includes(type)) return 'integration';
  return 'action';
}

function getStatusColor(status?: string): string {
  switch (status) {
    case 'running':
      return 'ring-2 ring-blue-400 ring-offset-1';
    case 'completed':
      return 'ring-2 ring-emerald-400 ring-offset-1';
    case 'failed':
      return 'ring-2 ring-red-400 ring-offset-1';
    case 'skipped':
      return 'opacity-50';
    default:
      return '';
  }
}

function WorkflowNodeComponent({ data, selected }: NodeProps<Node<WorkflowNodeData>>) {
  const Icon = NODE_ICONS[data.type] || Code;
  const category = getNodeCategory(data.type);
  const colors = NODE_COLORS[category] || NODE_COLORS.action;
  const isConditional = ['if', 'switch'].includes(data.type);

  return (
    <div
      className={cn(
        'px-4 py-3 rounded-lg border-2 shadow-sm min-w-[180px] transition-all',
        colors.bg,
        colors.border,
        selected && 'ring-2 ring-primary ring-offset-2',
        getStatusColor(data.status)
      )}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!w-3 !h-3 !bg-gray-400 !border-2 !border-white"
      />

      <div className="flex items-center gap-2">
        <div className={cn('p-1.5 rounded-md bg-white/80', colors.icon)}>
          <Icon className="h-4 w-4" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-gray-900 truncate">{data.label}</p>
          <p className="text-xs text-gray-500 capitalize">{data.type.replace(/_/g, ' ')}</p>
        </div>
      </div>

      {data.status === 'running' && (
        <div className="mt-2 flex items-center gap-1 text-xs text-blue-600">
          <span className="animate-pulse">Running...</span>
        </div>
      )}

      {data.status === 'failed' && data.error && (
        <div className="mt-2 text-xs text-red-600 truncate" title={data.error}>
          {data.error}
        </div>
      )}

      {isConditional ? (
        <>
          <Handle
            type="source"
            position={Position.Bottom}
            id="true"
            style={{ left: '30%' }}
            className="!w-3 !h-3 !bg-emerald-500 !border-2 !border-white"
          />
          <Handle
            type="source"
            position={Position.Bottom}
            id="false"
            style={{ left: '70%' }}
            className="!w-3 !h-3 !bg-red-500 !border-2 !border-white"
          />
          <div className="flex justify-between mt-2 text-[10px] text-gray-500 px-1">
            <span>True</span>
            <span>False</span>
          </div>
        </>
      ) : (
        <Handle
          type="source"
          position={Position.Bottom}
          className="!w-3 !h-3 !bg-gray-400 !border-2 !border-white"
        />
      )}
    </div>
  );
}

export const WorkflowNode = memo(WorkflowNodeComponent);
