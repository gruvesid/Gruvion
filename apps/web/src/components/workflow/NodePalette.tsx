'use client';

import { useState } from 'react';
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
  Cloud,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Sparkles,
  LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface NodeTypeInfo {
  type: string;
  name: string;
  description: string;
  icon: LucideIcon;
  category: 'trigger' | 'action' | 'logic' | 'ai' | 'integration';
  color: string; // Orbit-style: bg-blue-500
}

// Unified node list: Build nodes + Orbit-style labels. Categories: Trigger, Action, AI, Logic, Integration
const NODE_TYPES: NodeTypeInfo[] = [
  // Trigger
  { type: 'trigger_manual', name: 'Manual Trigger', description: 'Start manually', icon: Play, category: 'trigger', color: 'bg-emerald-500' },
  { type: 'trigger_webhook', name: 'Webhook', description: 'HTTP webhook trigger', icon: Webhook, category: 'trigger', color: 'bg-amber-500' },
  { type: 'trigger_schedule', name: 'Schedule', description: 'Cron schedule', icon: Clock, category: 'trigger', color: 'bg-slate-500' },
  // Action
  { type: 'http_request', name: 'HTTP Request', description: 'Make API calls', icon: Globe, category: 'action', color: 'bg-sky-500' },
  { type: 'webhook_out', name: 'Webhook (outgoing)', description: 'Send to webhook URL', icon: Webhook, category: 'action', color: 'bg-amber-500' },
  { type: 'code', name: 'Code', description: 'Run JavaScript', icon: Code, category: 'action', color: 'bg-slate-600' },
  { type: 'set', name: 'Set', description: 'Set variables', icon: Variable, category: 'action', color: 'bg-indigo-500' },
  { type: 'wait', name: 'Wait', description: 'Delay execution', icon: Timer, category: 'action', color: 'bg-slate-400' },
  // AI
  { type: 'vector_search', name: 'Knowledge Search', description: 'Search vector DB / KB', icon: Search, category: 'ai', color: 'bg-blue-500' },
  { type: 'rag_chat', name: 'LLM Transform', description: 'Generate with RAG context', icon: Sparkles, category: 'ai', color: 'bg-violet-500' },
  { type: 'agent_run', name: 'Agent Step', description: 'Execute agent', icon: Bot, category: 'ai', color: 'bg-emerald-500' },
  // Logic
  { type: 'if', name: 'Condition (if/else)', description: 'Branch on condition', icon: GitBranch, category: 'logic', color: 'bg-orange-500' },
  { type: 'switch', name: 'Switch', description: 'Multi-way branch', icon: GitMerge, category: 'logic', color: 'bg-amber-600' },
  { type: 'loop', name: 'Loop (for each)', description: 'Iterate items', icon: Repeat, category: 'logic', color: 'bg-pink-500' },
  { type: 'merge', name: 'Merge', description: 'Combine inputs', icon: Combine, category: 'logic', color: 'bg-slate-500' },
  // Integration
  { type: 'subworkflow', name: 'Run workflow', description: 'Execute another workflow', icon: Workflow, category: 'integration', color: 'bg-indigo-500' },
  { type: 'salesforce', name: 'Salesforce', description: 'Query or update Salesforce', icon: Cloud, category: 'integration', color: 'bg-cyan-500' },
  { type: 'send_email', name: 'Send Email', description: 'Send email', icon: Mail, category: 'integration', color: 'bg-blue-600' },
  { type: 'send_slack', name: 'Send Slack', description: 'Slack message', icon: MessageCircle, category: 'integration', color: 'bg-purple-500' },
];

const CATEGORY_LABELS: Record<string, { label: string; color: string }> = {
  trigger: { label: 'Triggers', color: 'text-emerald-600' },
  action: { label: 'Actions', color: 'text-blue-600' },
  ai: { label: 'AI', color: 'text-purple-600' },
  logic: { label: 'Logic', color: 'text-amber-600' },
  integration: { label: 'Integrations', color: 'text-pink-600' },
};

interface NodePaletteProps {
  onDragStart: (event: React.DragEvent, nodeType: string, nodeName: string) => void;
}

export function NodePalette({ onDragStart }: NodePaletteProps) {
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(
    new Set(['trigger', 'action', 'ai', 'logic', 'integration'])
  );
  const [search, setSearch] = useState('');

  const toggleCategory = (category: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  };

  // Map webhook_out to http_request for backend
  const resolveType = (type: string) => (type === 'webhook_out' ? 'http_request' : type);

  const filteredNodes = search
    ? NODE_TYPES.filter(
        (n) =>
          n.name.toLowerCase().includes(search.toLowerCase()) ||
          n.description.toLowerCase().includes(search.toLowerCase())
      )
    : NODE_TYPES;

  const groupedNodes = filteredNodes.reduce(
    (acc, node) => {
      if (!acc[node.category]) {
        acc[node.category] = [];
      }
      acc[node.category].push(node);
      return acc;
    },
    {} as Record<string, NodeTypeInfo[]>
  );

  return (
    <div className="w-64 bg-background border-r border-border flex flex-col h-full">
      <div className="p-3 border-b border-border">
        <h3 className="text-sm font-semibold mb-2">Nodes</h3>
        <input
          type="text"
          placeholder="Search nodes..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full px-3 py-1.5 text-sm border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/50"
        />
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-dark p-2 space-y-1">
        {(['trigger', 'action', 'ai', 'logic', 'integration'] as const).map((category) => {
          const nodes = groupedNodes[category] || [];
          if (nodes.length === 0) return null;

          const isExpanded = expandedCategories.has(category);
          const { label, color } = CATEGORY_LABELS[category];

          return (
            <div key={category}>
              <button
                onClick={() => toggleCategory(category)}
                className="w-full flex items-center gap-1 px-2 py-1.5 text-sm font-medium hover:bg-muted rounded-md transition-colors"
              >
                {isExpanded ? (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                )}
                <span className={color}>{label}</span>
                <span className="text-xs text-muted-foreground ml-auto">{nodes.length}</span>
              </button>

              {isExpanded && (
                <div className="ml-2 space-y-0.5 mt-1">
                  {nodes.map((node) => {
                    const backendType = resolveType(node.type);
                    return (
                      <div
                        key={node.type}
                        draggable
                        onDragStart={(e) => onDragStart(e, backendType, node.name)}
                        className={cn(
                          'flex items-center gap-2 px-2 py-2 rounded-md cursor-grab',
                          'hover:bg-muted transition-colors group',
                          'border border-transparent hover:border-border'
                        )}
                      >
                        <GripVertical className="h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                        <div className={cn('h-5 w-5 rounded flex items-center justify-center shrink-0 text-white', node.color)}>
                          <node.icon className="h-2.5 w-2.5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">{node.name}</p>
                          <p className="text-xs text-muted-foreground truncate">{node.description}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="p-3 border-t border-border text-xs text-muted-foreground">
        Drag nodes onto the canvas
      </div>
    </div>
  );
}
