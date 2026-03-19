'use client';

import { useState } from 'react';
import {
  Search,
  Sparkles,
  Bot,
  Webhook,
  Globe,
  Cloud,
  Zap,
  IterationCw,
  GitBranch,
  GitMerge,
  ChevronDown,
  ChevronRight,
  Code,
  Variable,
  Timer,
  Combine,
  Mail,
  MessageCircle,
  ArrowUpDown,
  KeyRound,
  Layers,
  Calculator,
  Database,
  Box,
  Shield,
  Plug,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { StepType } from './WorkflowFlowCanvas';

interface StepMeta {
  type: StepType;
  label: string;
  description: string;
  icon: typeof Search;
  category: 'trigger' | 'action' | 'ai' | 'logic' | 'integration';
  color: string;
}

// Orbit step types organized by category (parity with Build NodePalette + n8n-style essentials)
const ORBIT_STEPS: StepMeta[] = [
  // Action
  { type: 'http', label: 'HTTP Request', description: 'Make API calls', icon: Globe, category: 'action', color: 'bg-sky-500' },
  { type: 'webhook', label: 'Webhook', description: 'Send to webhook URL', icon: Webhook, category: 'action', color: 'bg-amber-500' },
  { type: 'code', label: 'Code', description: 'Run JavaScript', icon: Code, category: 'action', color: 'bg-slate-600' },
  { type: 'set', label: 'Set', description: 'Set variables', icon: Variable, category: 'action', color: 'bg-indigo-500' },
  { type: 'wait', label: 'Wait', description: 'Delay execution', icon: Timer, category: 'action', color: 'bg-slate-400' },
  // AI
  { type: 'search', label: 'Knowledge Search', description: 'Search vector DB / KB', icon: Search, category: 'ai', color: 'bg-blue-500' },
  { type: 'transform', label: 'LLM Transform', description: 'Generate with LLM', icon: Sparkles, category: 'ai', color: 'bg-violet-500' },
  { type: 'agent', label: 'Agent Step', description: 'Execute agent', icon: Bot, category: 'ai', color: 'bg-emerald-500' },
  // Logic
  { type: 'condition', label: 'Condition (if/else)', description: 'Branch on condition', icon: Zap, category: 'logic', color: 'bg-orange-500' },
  { type: 'switch', label: 'Switch', description: 'Multi-way branch', icon: GitMerge, category: 'logic', color: 'bg-amber-600' },
  { type: 'loop', label: 'Loop (for each)', description: 'Iterate items', icon: IterationCw, category: 'logic', color: 'bg-pink-500' },
  { type: 'merge', label: 'Merge', description: 'Combine inputs', icon: Combine, category: 'logic', color: 'bg-slate-500' },
  { type: 'sort', label: 'Sort', description: 'Sort array by field', icon: ArrowUpDown, category: 'logic', color: 'bg-teal-500' },
  { type: 'rename_keys', label: 'Rename Keys', description: 'Map object keys', icon: KeyRound, category: 'logic', color: 'bg-cyan-500' },
  { type: 'remove_duplicates', label: 'Remove Duplicates', description: 'Dedupe by key', icon: Layers, category: 'logic', color: 'bg-rose-500' },
  { type: 'aggregate', label: 'Aggregate', description: 'Group by, sum, count', icon: Calculator, category: 'logic', color: 'bg-orange-500' },
  // Integration
  { type: 'graphql', label: 'GraphQL', description: 'GraphQL query', icon: Globe, category: 'action', color: 'bg-pink-500' },
  { type: 'postgres', label: 'PostgreSQL', description: 'Query or execute SQL', icon: Database, category: 'integration', color: 'bg-blue-700' },
  { type: 'redis', label: 'Redis', description: 'Get, set, delete keys', icon: Box, category: 'integration', color: 'bg-red-500' },
  { type: 'embeddings', label: 'Embeddings', description: 'Generate embedding vectors', icon: Sparkles, category: 'ai', color: 'bg-violet-500' },
  { type: 'text_moderation', label: 'Text Moderation', description: 'Content safety check', icon: Shield, category: 'ai', color: 'bg-amber-500' },
  { type: 'edit_fields', label: 'Edit Fields', description: 'Add/rename/remove fields', icon: Variable, category: 'logic', color: 'bg-indigo-500' },
  { type: 'date_time', label: 'Date & Time', description: 'Parse, format, add duration', icon: Timer, category: 'logic', color: 'bg-cyan-500' },
  { type: 'split_in_batches', label: 'Split In Batches', description: 'Process array in batches', icon: Layers, category: 'logic', color: 'bg-rose-500' },
  { type: 'function_item', label: 'Function Item', description: 'Expression per array item', icon: Calculator, category: 'logic', color: 'bg-orange-500' },
  { type: 'mongodb', label: 'MongoDB', description: 'Query or update documents', icon: Database, category: 'integration', color: 'bg-green-500' },
  { type: 'workflow', label: 'Run workflow', description: 'Execute another workflow', icon: GitBranch, category: 'integration', color: 'bg-indigo-500' },
  { type: 'connector_action', label: 'Connector', description: 'Run any connector action', icon: Plug, category: 'integration', color: 'bg-fuchsia-500' },
  { type: 'salesforce', label: 'Salesforce', description: 'Query or update Salesforce', icon: Cloud, category: 'integration', color: 'bg-cyan-500' },
  { type: 'send_email', label: 'Send Email', description: 'Send email', icon: Mail, category: 'integration', color: 'bg-blue-600' },
  { type: 'send_slack', label: 'Send Slack', description: 'Slack message', icon: MessageCircle, category: 'integration', color: 'bg-purple-500' },
];

const CATEGORY_LABELS: Record<string, { label: string; color: string }> = {
  trigger: { label: 'Triggers', color: 'text-emerald-600' },
  action: { label: 'Actions', color: 'text-blue-600' },
  ai: { label: 'AI', color: 'text-purple-600' },
  logic: { label: 'Logic', color: 'text-amber-600' },
  integration: { label: 'Integrations', color: 'text-pink-600' },
};

interface OrbitNodePaletteProps {
  onAddStep: (type: StepType) => void;
}

export function OrbitNodePalette({ onAddStep }: OrbitNodePaletteProps) {
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(
    new Set(['action', 'ai', 'logic', 'integration'])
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

  const filteredSteps = search
    ? ORBIT_STEPS.filter(
        (s) =>
          s.label.toLowerCase().includes(search.toLowerCase()) ||
          s.description.toLowerCase().includes(search.toLowerCase())
      )
    : ORBIT_STEPS;

  const groupedSteps = filteredSteps.reduce(
    (acc, step) => {
      if (!acc[step.category]) acc[step.category] = [];
      acc[step.category].push(step);
      return acc;
    },
    {} as Record<string, StepMeta[]>
  );

  const categories = ['action', 'ai', 'logic', 'integration'] as const;

  return (
    <div className="w-full bg-background flex flex-col h-full overflow-hidden">
      <div className="px-2.5 py-2 border-b border-border">
        <h3 className="text-xs font-semibold mb-1.5 text-muted-foreground uppercase tracking-wide">Nodes</h3>
        <input
          type="text"
          placeholder="Search nodes..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full px-2.5 py-1 text-xs border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/50"
        />
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-dark p-1.5 space-y-0.5">
        {categories.map((category) => {
          const steps = groupedSteps[category] || [];
          if (steps.length === 0) return null;

          const isExpanded = expandedCategories.has(category);
          const { label, color } = CATEGORY_LABELS[category];

          return (
            <div key={category}>
              <button
                onClick={() => toggleCategory(category)}
                className="w-full flex items-center gap-1 px-2 py-1 text-xs font-semibold hover:bg-muted rounded-md transition-colors"
              >
                {isExpanded ? (
                  <ChevronDown className="h-3 w-3 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-3 w-3 text-muted-foreground" />
                )}
                <span className={color}>{label}</span>
                <span className="text-[10px] text-muted-foreground ml-auto">{steps.length}</span>
              </button>

              {isExpanded && (
                <div className="ml-1.5 space-y-0.5 mt-0.5">
                  {steps.map((step) => {
                    const Icon = step.icon;
                    return (
                      <button
                        key={step.type}
                        type="button"
                        onClick={() => onAddStep(step.type)}
                        className={cn(
                          'w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left',
                          'hover:bg-muted transition-colors border border-transparent hover:border-border'
                        )}
                      >
                        <div className={cn('h-5 w-5 rounded flex items-center justify-center shrink-0 text-white', step.color)}>
                          <Icon className="h-2.5 w-2.5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium truncate">{step.label}</p>
                          <p className="text-[10px] text-muted-foreground truncate">{step.description}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

    </div>
  );
}
