'use client';

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Search,
  Sparkles,
  Bot,
  Webhook,
  Globe,
  Cloud,
  Zap,
  Plus,
  Play,
  Save,
  Loader2,
  Settings2,
  X,
  Clock,
  Copy,
  ChevronDown,
  ChevronRight,
  IterationCw,
  GitBranch,
  GitMerge,
  AlertTriangle,
  CheckCircle2,
  MinusCircle,
  CalendarClock,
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
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useApi } from '@/hooks/useApi';
import { WorkflowFlowCanvas, type StepType } from '@/components/orbit/WorkflowFlowCanvas';
import { OrbitNodePalette } from '@/components/orbit/OrbitNodePalette';

type CanvasStepType = StepType;

interface CanvasStep {
  id: string;
  type: CanvasStepType;
  label: string;
  config: Record<string, string>;
  position?: { x: number; y: number };
}

interface Workflow {
  id: string;
  name: string;
  description?: string;
  steps: string;
  webhook_enabled?: boolean;
  schedule_type?: string;
  schedule_time?: string;
  error_workflow_id?: string | null;
}

const STEP_META: Record<CanvasStepType, { label: string; icon: typeof Search; color: string }> = {
  search: { label: 'Knowledge Search', icon: Search, color: 'bg-blue-500' },
  transform: { label: 'LLM Transform', icon: Sparkles, color: 'bg-violet-500' },
  agent: { label: 'Agent Step', icon: Bot, color: 'bg-emerald-500' },
  condition: { label: 'Condition (if/else)', icon: Zap, color: 'bg-orange-500' },
  loop: { label: 'Loop (for each)', icon: IterationCw, color: 'bg-pink-500' },
  workflow: { label: 'Run workflow', icon: GitBranch, color: 'bg-indigo-500' },
  webhook: { label: 'Webhook', icon: Webhook, color: 'bg-amber-500' },
  http: { label: 'HTTP Request', icon: Globe, color: 'bg-sky-500' },
  salesforce: { label: 'Salesforce', icon: Cloud, color: 'bg-cyan-500' },
  code: { label: 'Code', icon: Code, color: 'bg-slate-600' },
  set: { label: 'Set', icon: Variable, color: 'bg-indigo-500' },
  wait: { label: 'Wait', icon: Timer, color: 'bg-slate-400' },
  switch: { label: 'Switch', icon: GitMerge, color: 'bg-amber-600' },
  merge: { label: 'Merge', icon: Combine, color: 'bg-slate-500' },
  send_email: { label: 'Send Email', icon: Mail, color: 'bg-blue-600' },
  send_slack: { label: 'Send Slack', icon: MessageCircle, color: 'bg-purple-500' },
  sort: { label: 'Sort', icon: ArrowUpDown, color: 'bg-teal-500' },
  rename_keys: { label: 'Rename Keys', icon: KeyRound, color: 'bg-cyan-500' },
  remove_duplicates: { label: 'Remove Duplicates', icon: Layers, color: 'bg-rose-500' },
  aggregate: { label: 'Aggregate', icon: Calculator, color: 'bg-orange-500' },
  graphql: { label: 'GraphQL', icon: Globe, color: 'bg-pink-500' },
  postgres: { label: 'PostgreSQL', icon: Database, color: 'bg-blue-700' },
  redis: { label: 'Redis', icon: Box, color: 'bg-red-500' },
  embeddings: { label: 'Embeddings', icon: Sparkles, color: 'bg-violet-500' },
  text_moderation: { label: 'Text Moderation', icon: Shield, color: 'bg-amber-500' },
  edit_fields: { label: 'Edit Fields', icon: Variable, color: 'bg-indigo-500' },
  date_time: { label: 'Date & Time', icon: Timer, color: 'bg-cyan-500' },
  split_in_batches: { label: 'Split In Batches', icon: Layers, color: 'bg-rose-500' },
  function_item: { label: 'Function Item', icon: Calculator, color: 'bg-orange-500' },
  mongodb: { label: 'MongoDB', icon: Database, color: 'bg-green-500' },
  connector_action: { label: 'Connector', icon: Plug, color: 'bg-fuchsia-500' },
};

const DEFAULT_CONFIG: Record<CanvasStepType, Record<string, string>> = {
  search: { query: '{{input}}', limit: '5', source_ids: '' },
  transform: { prompt: 'Summarize:\n\n{{steps.0.output}}' },
  agent: { message: '{{input}}', instructions: '', agent_id: '' },
  condition: { expression: '{{steps.0.output}}', operator: 'not_empty', value: '' },
  loop: { array_expression: '{{steps.0.output}}', item_variable: 'item' },
  workflow: { workflow_id: '', trigger_input: '{{input}}' },
  webhook: { url: '', method: 'POST', payload: '{}' },
  http: { url: '', method: 'POST', payload: '{}', headers: '{}' },
  salesforce: { org_id: '', action: 'query', object: 'Account', soql: '', record_id: '', data: '{}' },
  code: { code: 'return input;', timeout: '30' },
  set: { fields: '{}' },
  wait: { duration_ms: '1000' },
  switch: { rule1_expression: '' },
  merge: { mode: 'append', input_a: '{{steps.0.output}}', input_b: '{{steps.1.output}}' },
  send_email: { to: '', subject: '', body: '{{steps.0.output}}' },
  send_slack: { channel: '', message: '{{steps.0.output}}' },
  sort: { array_expression: '{{steps.0.output}}', path: '', field: '', direction: 'asc' },
  rename_keys: { input: '{{steps.0.output}}', mappings: '{}' },
  remove_duplicates: { input: '{{steps.0.output}}', path: '', key_field: 'id' },
  aggregate: { input: '{{steps.0.output}}', path: '', group_by: '', aggregations: '[]' },
  graphql: { url: '', query: 'query { }', variables: '{}', headers: '{}' },
  postgres: { connection_string: '', operation: 'query', query: '', params: '[]', data: '{}' },
  redis: { connection_url: 'redis://localhost:6379', operation: 'get', key: '', value: '', pattern: '*' },
  embeddings: { input: '{{steps.0.output}}', model: '', vector_size: '' },
  text_moderation: { input: '{{steps.0.output}}' },
  edit_fields: { input: '{{steps.0.output}}', operations: '[]' },
  date_time: { input: '{{steps.0.output}}', operation: 'format', format: 'yyyy-MM-dd', duration: 'P1D' },
  split_in_batches: { input: '{{steps.0.output}}', path: '', batch_size: '10' },
  function_item: { input: '{{steps.0.output}}', path: '', expression: 'item' },
  mongodb: { connection_string: '', database: '', collection: '', operation: 'find', query: '{}', document: '{}', projection: '{}' },
  connector_action: { instance_id: '', action_id: '', inputs: '{}' },
};

interface StepRunResult {
  step_id: string;
  step_label: string;
  step_type: string;
  input: string;   // resolved input that fed into this step
  output: string;
  status: 'pending' | 'running' | 'ran' | 'skipped';
}

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function computeConditionBranches(
  orderedSteps: { id: string; type: string; label: string; config: Record<string, string> }[],
  selectedNodeId: string | null,
  selectedNode: CanvasStep | undefined
) {
  if (!selectedNodeId || selectedNode?.type !== 'condition') return null;
  const idx = orderedSteps.findIndex((s) => s.id === selectedNodeId);
  if (idx === -1) return null;
  const after = orderedSteps.slice(idx + 1);
  const untilNext = after.slice(0, after.findIndex((s) => s.type === 'condition' || s.type === 'loop'));
  const trueSteps: { label: string; type: string }[] = [];
  const falseSteps: { label: string; type: string }[] = [];
  const unassigned: { label: string; type: string }[] = [];
  untilNext.forEach((s) => {
    const step = s;
    const runIf = String(step.config?.run_if ?? '').trim();
    const branch = String(step.config?.run_if_branch ?? 'true').toLowerCase();
    const item = { label: step.label || step.type || step.id.slice(0, 8), type: step.type };
    if (!runIf) unassigned.push(item);
    else if (branch === 'false') falseSteps.push(item);
    else trueSteps.push(item);
  });
  return { trueSteps, falseSteps, unassigned };
}

function computeLoopBodySteps(
  orderedSteps: { id: string; type: string; label: string; config: Record<string, string> }[],
  selectedNodeId: string | null,
  selectedNode: CanvasStep | undefined
) {
  if (!selectedNodeId || selectedNode?.type !== 'loop') return null;
  const idx = orderedSteps.findIndex((s) => s.id === selectedNodeId);
  if (idx === -1) return null;
  const after = orderedSteps.slice(idx + 1);
  const nextLoopIdx = after.findIndex((s) => s.type === 'loop');
  const body = nextLoopIdx !== -1 ? after.slice(0, nextLoopIdx) : after;
  return body.map((s) => {
    return { label: s.label || s.type || s.id.slice(0, 8), type: s.type };
  });
}

// Wrapper to avoid SWC "Expected jsx identifier" parser bug with lowercase root
function CanvasRoot({ children }: { children: React.ReactNode }) {
  return <div className="flex h-screen flex-col bg-background overflow-hidden">{children}</div>;
}

/** Variable option for picker */
interface VarOption {
  value: string;
  displayName: string;
  description: string;
  group: 'workflow' | 'step';
  /** Label-based ref e.g. Has_input for "Has input?" — backend supports {{steps.LabelSlug.output}} */
  labelRef?: string;
}

function labelToSlug(label: string): string {
  return label
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '') || 'step';
}

/** Build list of available variables for a step (upstream only) */
function buildVarOptions(currentStepId: string, steps: CanvasStep[]): VarOption[] {
  const idx = steps.findIndex((s) => s.id === currentStepId);
  if (idx < 0) return [];
  const opts: VarOption[] = [
    { value: '{{input}}', displayName: 'Input', description: 'Workflow trigger input', group: 'workflow' },
  ];
  steps.slice(0, idx).forEach((s, i) => {
    const name = s.label?.trim() || `${STEP_META[s.type as keyof typeof STEP_META]?.label || s.type} (step ${i})`;
    const labelSlug = labelToSlug(name);
    opts.push({
      value: `{{steps.${i}.output}}`,
      displayName: name,
      description: `Step ${i}: ${name} — output`,
      group: 'step',
      labelRef: labelSlug ? `{{steps.${labelSlug}.output}}` : undefined,
    });
  });
  return opts;
}

/** Variable picker — Salesforce Flow-style: clear labels, grouped, shows what gets inserted */
function VarPicker({
  currentStepId,
  steps,
  onSelect,
}: {
  currentStepId: string;
  steps: CanvasStep[];
  onSelect: (v: string) => void;
}) {
  const opts = buildVarOptions(currentStepId, steps);
  if (opts.length === 0) return null;
  const workflowOpts = opts.filter((o) => o.group === 'workflow');
  const stepOpts = opts.filter((o) => o.group === 'step');
  return (
    <div className="mt-1.5 space-y-1.5">
      <p className="text-[9px] text-muted-foreground font-medium uppercase tracking-wide">Insert variable</p>
      <div className="flex flex-wrap gap-1.5">
        {workflowOpts.map((o) => (
          <button
            key={o.value}
            type="button"
            title={`Insert ${o.value} — ${o.description}`}
            onClick={() => onSelect(o.value)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 transition-colors"
          >
            <Variable className="h-2.5 w-2.5 shrink-0" />
            {o.displayName}
          </button>
        ))}
        {stepOpts.map((o) => (
          <button
            key={o.value}
            type="button"
            title={o.labelRef ? `Insert ${o.value} (or ${o.labelRef}) — ${o.description}` : `Insert ${o.value} — ${o.description}`}
            onClick={() => onSelect(o.value)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] bg-violet-500/10 hover:bg-violet-500/20 text-violet-600 dark:text-violet-400 border border-violet-500/20 transition-colors"
          >
            <Variable className="h-2.5 w-2.5 shrink-0" />
            {o.displayName}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Node Inputs/Outputs summary — shows what this node can use and produces */
function NodeInputsOutputs({ node, steps }: { node: CanvasStep; steps: CanvasStep[] }) {
  const idx = steps.findIndex((s) => s.id === node.id);
  if (idx < 0) return null;
  const upstream = steps.slice(0, idx);
  const canUse = upstream.length === 0
    ? ['Input (workflow start)']
    : ['Input', ...upstream.map((s, i) => `Step ${i}: ${s.label?.trim() || s.type}`)];
  const producesIndex = idx;
  return (
    <div className="rounded-lg border border-border/60 bg-muted/30 p-2.5 space-y-2">
      <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">Data flow</p>
      <div>
        <p className="text-[10px] text-muted-foreground mb-0.5">This node can use</p>
        <p className="text-xs text-foreground">{canUse.join(', ')}</p>
      </div>
      <div>
        <p className="text-[10px] text-muted-foreground mb-0.5">This node produces</p>
        <p className="text-xs font-mono text-foreground">
          {`{{steps.${producesIndex}.output}}`}
          <span className="text-muted-foreground ml-1">— use in later steps</span>
        </p>
      </div>
    </div>
  );
}

/** Find which steps use a given variable expression (e.g. {{input}} or {{steps.0.output}}) */
function findVariableUsage(expr: string, steps: CanvasStep[]): { stepIndex: number; stepLabel: string; field?: string }[] {
  const used: { stepIndex: number; stepLabel: string; field?: string }[] = [];
  steps.forEach((s, i) => {
    const config = s.config || {};
    const label = s.label?.trim() || STEP_META[s.type as keyof typeof STEP_META]?.label || s.type;
    Object.entries(config).forEach(([field, val]) => {
      if (typeof val === 'string' && val.includes(expr)) {
        used.push({ stepIndex: i, stepLabel: label, field });
      }
    });
  });
  return used;
}

/** Collapsible Available variables panel — lists all vars and where used */
function AvailableVariablesPanel({ steps }: { steps: CanvasStep[] }) {
  const [expanded, setExpanded] = useState(false);
  const vars = useMemo(() => {
    const list: { expr: string; label: string; used: { stepIndex: number; stepLabel: string; field?: string }[] }[] = [
      { expr: '{{input}}', label: 'Input (workflow start)', used: findVariableUsage('{{input}}', steps) },
    ];
    steps.forEach((s, i) => {
      const label = s.label?.trim() || STEP_META[s.type as keyof typeof STEP_META]?.label || s.type;
      const expr = `{{steps.${i}.output}}`;
      list.push({ expr, label: `Step ${i}: ${label}`, used: findVariableUsage(expr, steps) });
    });
    return list;
  }, [steps]);
  return (
    <div className="rounded-lg border border-border/60 bg-muted/20 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-2 px-2.5 py-2 text-left hover:bg-muted/40 transition-colors"
      >
        {expanded ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
        <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">Available variables</p>
      </button>
      {expanded && (
        <div className="border-t border-border/60 p-2.5 space-y-2 max-h-48 overflow-y-auto">
          {vars.map((v) => (
            <div key={v.expr} className="space-y-0.5">
              <div className="flex items-center gap-2">
                <code className="text-[10px] font-mono text-foreground">{v.expr}</code>
              </div>
              <p className="text-[10px] text-muted-foreground truncate">{v.label}</p>
              {v.used.length > 0 && (
                <p className="text-[10px] text-emerald-600 dark:text-emerald-400">
                  Used in: {v.used.map((u) => `Step ${u.stepIndex} (${u.stepLabel})`).join(', ')}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Extracted as a named component so React can maintain DOM identity across
 *  re-renders — prevents focus loss and scroll-reset when typing in rule inputs. */
function SwitchConfig({
  cfg,
  nodeId,
  onUpdate,
}: {
  cfg: Record<string, any>;
  nodeId: string;
  onUpdate: (id: string, patch: any) => void;
}) {
  const ruleCount = Math.max(
    1,
    Object.keys(cfg).filter((k) => /^rule\d+_expression$/.test(k)).length
  );

  const addRule = () => {
    onUpdate(nodeId, { config: { ...cfg, [`rule${ruleCount + 1}_expression`]: '' } });
  };

  const removeRule = (n: number) => {
    const newCfg = { ...cfg };
    for (let k = n; k < ruleCount; k++) {
      newCfg[`rule${k}_expression`] = newCfg[`rule${k + 1}_expression`] ?? '';
    }
    delete newCfg[`rule${ruleCount}_expression`];
    onUpdate(nodeId, { config: newCfg });
  };

  return (
    <div className="space-y-3">
      <p className="text-[10px] text-muted-foreground">
        Rules evaluated in order. First match wins; unmatched → default branch.
      </p>
      {Array.from({ length: ruleCount }, (_, idx) => {
        const n = idx + 1;
        return (
          <div key={n}>
            <div className="flex items-center justify-between">
              <label className="text-xs text-muted-foreground">Rule {n} expression</label>
              {ruleCount > 1 && (
                <button
                  type="button"
                  onClick={() => removeRule(n)}
                  className="text-[10px] text-destructive hover:underline"
                >
                  remove
                </button>
              )}
            </div>
            {/* defaultValue + onBlur: typing is uncontrolled (no re-render per keystroke),
                value is committed to global state only on blur */}
            <input
              key={`${nodeId}-rule${n}`}
              defaultValue={cfg[`rule${n}_expression`] ?? ''}
              onBlur={(e) =>
                onUpdate(nodeId, { config: { ...cfg, [`rule${n}_expression`]: e.target.value } })
              }
              className="mt-1 h-8 w-full rounded-md border border-input bg-background px-3 py-1 text-xs font-mono shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              placeholder={`{{input}} == value${n}`}
            />
          </div>
        );
      })}
      <button
        type="button"
        onClick={addRule}
        className="text-[11px] text-primary hover:underline flex items-center gap-1"
      >
        + Add rule
      </button>
    </div>
  );
}

export default function OrbitCanvasPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { apiFetch, apiStream, isReady } = useApi();
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(
    searchParams.get('id')
  );
  const [workflowName, setWorkflowName] = useState('');
  const [workflowDesc, setWorkflowDesc] = useState('');
  const [nodes, setNodes] = useState<CanvasStep[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [runOutput, setRunOutput] = useState<string | null>(null);
  const [runModalOpen, setRunModalOpen] = useState(false);
  const [runTriggerInput, setRunTriggerInput] = useState('');
  const [agents, setAgents] = useState<{ id: string; name: string }[]>([]);
  const [dataSources, setDataSources] = useState<{ id: string; name: string; source_type: string; status: string; document_count: number }[]>([]);
  const [wfScheduleType, setWfScheduleType] = useState<string>('none');
  const [wfScheduleTime, setWfScheduleTime] = useState<string>('09:00');
  const [wfErrorWorkflowId, setWfErrorWorkflowId] = useState<string | null>(null);
  const [wfWebhookEnabled, setWfWebhookEnabled] = useState(false);
  const [wfWebhookUrl, setWfWebhookUrl] = useState('');
  const [wfWebhookSecret, setWfWebhookSecret] = useState('');
  const [triggerExpanded, setTriggerExpanded] = useState(false);
  const [webhookLoading, setWebhookLoading] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [configOpen, setConfigOpen] = useState(true);
  const triggerRef = useRef<HTMLDivElement>(null);
  const [runResults, setRunResults] = useState<StepRunResult[] | null>(null);
  const [lastRunInput, setLastRunInput] = useState('');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [schedules, setSchedules] = useState<Array<{
    id: string;
    triggerType: string;
    cronExpr?: string | null;
    cronTimezone?: string | null;
    isActive: boolean;
    nextRunAt?: string | null;
    runCount: number;
    webhookUrl?: string | null;
    webhookToken?: string;
  }>>([]);
  const [schedulesLoading, setSchedulesLoading] = useState(false);
  const [cronPreset, setCronPreset] = useState('hourly');
  const [cronCustom, setCronCustom] = useState('0 9 * * *');
  const [cronTimezone, setCronTimezone] = useState('UTC');
  const [addCronLoading, setAddCronLoading] = useState(false);
  const [addWebhookLoading, setAddWebhookLoading] = useState(false);
  const [newWebhookToken, setNewWebhookToken] = useState<string | null>(null);

  const [connectorInstances, setConnectorInstances] = useState<{ id: string; connectorId: string; connectorName?: string; name: string; isActive: boolean }[]>([]);
  const [connectorDefDetail, setConnectorDefDetail] = useState<{ id: string; name: string; actions: { id: string; name: string }[] } | null>(null);
  const [loadingConnectors, setLoadingConnectors] = useState(false);
  const [sfOrgs, setSfOrgs] = useState<{ id: string; org_name: string; instance_url?: string; objects: { object_api_name: string }[] }[]>([]);
  const [sfObjects, setSfObjects] = useState<string[]>([]);
  const [sfObjectsLoading, setSfObjectsLoading] = useState(false);
  const connectorInputsRef = useRef<HTMLTextAreaElement>(null);
  const mergeInputARef = useRef<HTMLInputElement>(null);
  const mergeInputBRef = useRef<HTMLInputElement>(null);
  const sendEmailBodyRef = useRef<HTMLTextAreaElement>(null);
  const sendSlackMessageRef = useRef<HTMLTextAreaElement>(null);

  // Stable callback so WorkflowFlowCanvas doesn't get a new prop reference on every render
  // (which would otherwise cause canvas re-initialization and unwanted fitView calls).
  const onCanvasStepsChange = useCallback((steps: { id?: string; type: StepType; label: string; config: Record<string, string>; position?: { x: number; y: number } }[]) =>
    setNodes(
      steps.map((s) => ({
        id: s.id ?? uuid(),
        type: s.type,
        label: s.label,
        config: s.config,
        position: s.position,
      }))
    ),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  []);

  // Preserve config panel scroll position across re-renders.
  // Reset to top only when the user selects a different node.
  const configPanelRef = useRef<HTMLDivElement>(null);
  const configScrollRef = useRef(0);
  const prevSelectedNodeIdRef = useRef<string | null | undefined>(null);
  React.useLayoutEffect(() => {
    const el = configPanelRef.current;
    if (!el) return;
    if (selectedNodeId !== prevSelectedNodeIdRef.current) {
      // Node switched — reset scroll to top
      el.scrollTop = 0;
      configScrollRef.current = 0;
      prevSelectedNodeIdRef.current = selectedNodeId;
    } else {
      // Same node — restore scroll position
      el.scrollTop = configScrollRef.current;
    }
  });

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (triggerRef.current && !triggerRef.current.contains(e.target as Node)) setTriggerExpanded(false);
    };
    if (triggerExpanded) document.addEventListener('click', onOutside);
    return () => document.removeEventListener('click', onOutside);
  }, [triggerExpanded]);

  const loadWorkflows = useCallback(async () => {
    if (!isReady) return;
    try {
      const data = await apiFetch('/api/orbit/workflows');
      setWorkflows(data.workflows || []);
    } catch (e) {
      console.error('Failed to load workflows', e);
    }
  }, [apiFetch, isReady]);

  const loadAgents = useCallback(async () => {
    if (!isReady) return;
    try {
      const data = await apiFetch('/api/orbit/agents');
      setAgents(data.agents || []);
    } catch (e) {
      console.error('Failed to load agents', e);
    }
  }, [apiFetch, isReady]);

  const loadDataSources = useCallback(async () => {
    if (!isReady) return;
    try {
      const data = await apiFetch('/api/orbit/data-sources');
      setDataSources(data.sources || []);
    } catch (e) {
      console.error('Failed to load data sources', e);
    }
  }, [apiFetch, isReady]);

  const loadSfOrgs = useCallback(async () => {
    if (!isReady) return;
    try {
      const data = await apiFetch('/api/orbit/salesforce-orgs');
      setSfOrgs((data as { orgs?: { id: string; org_name: string; instance_url?: string; objects: { object_api_name: string }[] }[] }).orgs ?? []);
    } catch { /* ignore */ }
  }, [apiFetch, isReady]);

  const loadSfObjects = useCallback(async (orgId: string) => {
    if (!isReady || !orgId) return;
    // For connector orgs: fetch live from connector API
    if (orgId.startsWith('conn:')) {
      const instanceId = orgId.slice(5);
      setSfObjectsLoading(true);
      try {
        const data = await apiFetch(`/api/orbit/connector-instances/${instanceId}/salesforce-objects`);
        const objs = (data as { objects?: { object_api_name: string }[] }).objects ?? [];
        setSfObjects(objs.map((o) => o.object_api_name));
      } catch { setSfObjects([]); } finally { setSfObjectsLoading(false); }
      return;
    }
    // For shift orgs: use already-loaded objects from sfOrgs
    const org = sfOrgs.find((o) => o.id === orgId);
    setSfObjects((org?.objects ?? []).map((o) => o.object_api_name));
  }, [apiFetch, isReady, sfOrgs]);

  const loadConnectors = useCallback(async () => {
    if (!isReady) return;
    setLoadingConnectors(true);
    try {
      const res = await apiFetch('/v1/connectors/instances');
      const instances = (res as { instances?: { id: string; connectorId: string; connectorName?: string; name: string; isActive: boolean }[] })?.instances ?? [];
      setConnectorInstances(instances);
    } catch (e) {
      console.error('Failed to load connector instances', e);
      setConnectorInstances([]);
    } finally {
      setLoadingConnectors(false);
    }
  }, [apiFetch, isReady]);

  const loadConnectorDef = useCallback(async (connectorId: string) => {
    if (!connectorId) { setConnectorDefDetail(null); return; }
    try {
      const res = await apiFetch(`/v1/connectors/definitions/${connectorId}`) as { connector?: { id: string; name: string; actions: { id: string; name: string }[] } };
      const conn = res?.connector;
      setConnectorDefDetail(conn ? { id: conn.id, name: conn.name, actions: conn.actions ?? [] } : null);
    } catch {
      setConnectorDefDetail(null);
    }
  }, [apiFetch]);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);

  useEffect(() => {
    if (selectedNodeId && selectedNode?.type === 'connector_action') {
      loadConnectors();
    }
  }, [selectedNodeId, selectedNode?.type, loadConnectors]);

  // Auto-load SF objects when a salesforce node with an org_id is selected
  useEffect(() => {
    if (selectedNode?.type === 'salesforce' && selectedNode.config.org_id) {
      loadSfObjects(selectedNode.config.org_id);
    } else if (selectedNode?.type !== 'salesforce') {
      setSfObjects([]);
    }
  }, [selectedNode?.type, selectedNode?.config?.org_id, loadSfObjects]);

  useEffect(() => {
    const instanceId = selectedNode?.type === 'connector_action' ? (selectedNode.config?.instance_id ?? '') : '';
    const inst = connectorInstances.find((i) => i.id === instanceId);
    if (inst) loadConnectorDef(inst.connectorId);
    else setConnectorDefDetail(null);
  }, [selectedNode?.config?.instance_id, connectorInstances, selectedNode?.type, loadConnectorDef]);

  useEffect(() => {
    loadWorkflows();
  }, [loadWorkflows]);

  useEffect(() => {
    loadAgents();
  }, [loadAgents]);

  useEffect(() => {
    loadDataSources();
  }, [loadDataSources]);

  useEffect(() => {
    loadSfOrgs();
  }, [loadSfOrgs]);

  useEffect(() => {
    const id = searchParams.get('id');
    if (id) setSelectedWorkflowId(id);
  }, [searchParams]);

  const selectedWorkflow = workflows.find((w) => w.id === selectedWorkflowId);

  useEffect(() => {
    if (selectedWorkflow) {
      setWorkflowName(selectedWorkflow.name);
      setWorkflowDesc(selectedWorkflow.description || '');
      setWfScheduleType(selectedWorkflow.schedule_type || 'none');
      setWfScheduleTime(selectedWorkflow.schedule_time || '09:00');
      setWfErrorWorkflowId(selectedWorkflow.error_workflow_id || null);
      setWfWebhookEnabled(!!selectedWorkflow.webhook_enabled);
      setWfWebhookUrl('');
      setWfWebhookSecret('');
      try {
        const steps = JSON.parse(selectedWorkflow.steps || '[]');
        setNodes(
          steps.map((s: any, i: number) => ({
            id: s.id || uuid(),     // use saved ID so canvas edges reconstruct correctly
            type: (s.type || 'search') as CanvasStepType,
            label: s.label || STEP_META[s.type as StepType]?.label || `Step ${i + 1}`,
            config: { ...DEFAULT_CONFIG[(s.type || 'search') as CanvasStepType], ...(s.config || {}) },
            position: s.position,   // restore saved canvas position (user's layout)
          }))
        );
      } catch {
        setNodes([]);
      }
    } else {
      setWorkflowName('');
      setWorkflowDesc('');
      setNodes([]);
      setWfScheduleType('none');
      setWfScheduleTime('09:00');
      setWfErrorWorkflowId(null);
      setWfWebhookEnabled(false);
    }
    setSelectedNodeId(null);
  }, [selectedWorkflowId, selectedWorkflow?.id]);

  useEffect(() => {
    if (scheduleDialogOpen && selectedWorkflowId && isReady) {
      setSchedulesLoading(true);
      apiFetch(`/v1/workflows/${selectedWorkflowId}/schedules`)
        .then((data: { schedules?: typeof schedules }) => setSchedules(data.schedules || []))
        .catch(() => setSchedules([]))
        .finally(() => setSchedulesLoading(false));
    }
  }, [scheduleDialogOpen, selectedWorkflowId, isReady, apiFetch]);

  const getCronExpr = () => {
    if (cronPreset === 'custom') return cronCustom;
    if (cronPreset === 'hourly') return '0 * * * *';
    if (cronPreset === 'daily') return `0 9 * * *`;
    if (cronPreset === 'weekly') return '0 9 * * 1';
    return '0 9 * * *';
  };

  const handleAddCronSchedule = async () => {
    if (!selectedWorkflowId) return;
    setAddCronLoading(true);
    try {
      const data = await apiFetch(`/v1/workflows/${selectedWorkflowId}/schedules`, {
        method: 'POST',
        body: JSON.stringify({ triggerType: 'cron', cronExpr: getCronExpr(), cronTimezone: cronTimezone }),
      });
      setSchedules((prev) => [...prev, { ...data.schedule, webhookUrl: null, webhookToken: undefined }]);
    } catch (e: any) {
      console.error('Add cron schedule failed', e);
    } finally {
      setAddCronLoading(false);
    }
  };

  const handleAddWebhookSchedule = async () => {
    if (!selectedWorkflowId) return;
    setAddWebhookLoading(true);
    setNewWebhookToken(null);
    try {
      const data = await apiFetch(`/v1/workflows/${selectedWorkflowId}/schedules`, {
        method: 'POST',
        body: JSON.stringify({ triggerType: 'webhook' }),
      });
      setSchedules((prev) => [...prev, { ...data.schedule, webhookToken: data.schedule?.webhookToken }]);
      if (data.schedule?.webhookToken) setNewWebhookToken(data.schedule.webhookToken);
    } catch (e: any) {
      console.error('Add webhook schedule failed', e);
    } finally {
      setAddWebhookLoading(false);
    }
  };

  const handleDeleteSchedule = async (scheduleId: string) => {
    if (!selectedWorkflowId) return;
    try {
      await apiFetch(`/v1/workflows/${selectedWorkflowId}/schedules/${scheduleId}`, { method: 'DELETE' });
      setSchedules((prev) => prev.filter((s) => s.id !== scheduleId));
    } catch (e) {
      console.error('Delete schedule failed', e);
    }
  };

  const handleRegenerateWebhook = async (scheduleId: string) => {
    if (!selectedWorkflowId) return;
    try {
      const data = await apiFetch(`/v1/workflows/${selectedWorkflowId}/schedules/${scheduleId}/regenerate-webhook`, {
        method: 'POST',
      });
      setNewWebhookToken(data.webhookToken || null);
      setSchedules((prev) => prev.map((s) => (s.id === scheduleId ? { ...s, webhookUrl: data.webhookUrl, webhookToken: data.webhookToken } : s)));
    } catch (e) {
      console.error('Regenerate webhook failed', e);
    }
  };

  const addNode = (type: CanvasStepType) => {
    const meta = STEP_META[type];
    setNodes((prev) => [
      ...prev,
      {
        id: uuid(),
        type,
        label: meta?.label ?? type,
        config: { ...DEFAULT_CONFIG[type] },
      },
    ]);
  };

  const updateNode = (id: string, updates: Partial<CanvasStep>) => {
    setNodes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, ...updates } : n))
    );
  };

  const removeNode = (id: string) => {
    setNodes((prev) => prev.filter((n) => n.id !== id));
    if (selectedNodeId === id) setSelectedNodeId(null);
  };

  const moveNode = (id: string, dir: 'up' | 'down') => {
    setNodes((prev) => {
      const i = prev.findIndex((n) => n.id === id);
      if (i === -1) return prev;
      const j = dir === 'up' ? Math.max(0, i - 1) : Math.min(prev.length - 1, i + 1);
      const arr = [...prev];
      [arr[i], arr[j]] = [arr[j], arr[i]];
      return arr;
    });
  };

  const handleWebhookToggle = async (enable: boolean) => {
    if (!selectedWorkflowId) return;
    setWebhookLoading(true);
    try {
      const data = await apiFetch(`/api/orbit/workflows/${selectedWorkflowId}/webhook`, {
        method: 'PATCH',
        body: JSON.stringify(enable ? { enable: true, regenerate: true } : { enable: false }),
      });
      setWfWebhookEnabled(!!data.webhook_enabled);
      if (data.webhook_enabled) {
        setWfWebhookUrl(data.webhook_url || '');
        setWfWebhookSecret(data.webhook_secret || '');
      } else {
        setWfWebhookUrl(''); setWfWebhookSecret('');
      }
      await loadWorkflows();
    } catch (e) { console.error('Webhook toggle failed', e); }
    finally { setWebhookLoading(false); }
  };

  const toApiSteps = () =>
    nodes.map((n) => ({
      id: n.id,           // persist ID so edges reconstruct on reload
      type: n.type,
      label: n.label,
      config: n.config,
      position: n.position, // persist canvas position so layout is restored on reload
    }));

  const validateStepsForRun = (steps: { type: string; label: string; config: Record<string, string> }[]): string | null => {
    if (!steps.length) return 'Add at least one step.';
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      const label = s.label || s.type || `Step ${i + 1}`;
      const cfg = s.config || {};
      if (s.type === 'search' && !String(cfg.query || '').trim()) return `${label}: enter a search query.`;
      if (s.type === 'transform' && !String(cfg.prompt || '').trim()) return `${label}: enter a prompt.`;
      if (s.type === 'agent' && !String(cfg.agent_id || '').trim() && !String(cfg.instructions || '').trim()) return `${label}: select an agent or add instructions.`;
      if (s.type === 'condition' && !String(cfg.expression || '').trim()) return `${label}: enter an expression.`;
      if (s.type === 'loop' && !String(cfg.array_expression || '').trim()) return `${label}: enter an array expression.`;
      if (s.type === 'workflow' && !String(cfg.workflow_id || '').trim()) return `${label}: select a workflow.`;
      if (s.type === 'webhook' && !String(cfg.url || '').trim()) return `${label}: enter a URL.`;
      if (s.type === 'http' && !String(cfg.url || '').trim()) return `${label}: enter a URL.`;
      if (s.type === 'graphql' && !String(cfg.url || '').trim()) return `${label}: enter a GraphQL endpoint URL.`;
      if (s.type === 'postgres' && !String(cfg.connection_string || '').trim()) return `${label}: enter a PostgreSQL connection string.`;
      if (s.type === 'mongodb' && !String(cfg.connection_string || '').trim()) return `${label}: enter a MongoDB connection string.`;
      if (s.type === 'send_email' && !String(cfg.to || '').trim()) return `${label}: enter recipient.`;
      if (s.type === 'send_slack' && !String(cfg.channel || '').trim()) return `${label}: enter channel.`;
    }
    return null;
  };

  const handleSave = async () => {
    setSaveError(null);
    if (!workflowName.trim()) {
      setSaveError('Add a workflow name first.');
      return;
    }
    setSaving(true);
    try {
      if (selectedWorkflowId) {
        await apiFetch(`/api/orbit/workflows/${selectedWorkflowId}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: workflowName.trim(),
            description: workflowDesc.trim(),
            steps: toApiSteps(),
            schedule_type: wfScheduleType,
            schedule_time: wfScheduleType !== 'none' ? wfScheduleTime : undefined,
            error_workflow_id: wfErrorWorkflowId || null,
          }),
        });
      } else {
        const data = await apiFetch('/api/orbit/workflows', {
          method: 'POST',
          body: JSON.stringify({
            name: workflowName.trim(),
            description: workflowDesc.trim(),
            steps: toApiSteps(),
            trigger_type: 'manual',
          }),
        });
        setSelectedWorkflowId(data.workflow?.id);
      }
      await loadWorkflows();
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2500);
    } catch (e: any) {
      setSaveError(e?.message || 'Save failed — check connection.');
      console.error('Save failed', e);
    } finally {
      setSaving(false);
    }
  };

  const handleRun = async () => {
    setRunError(null);
    if (nodes.length === 0) return;
    const steps = toApiSteps();
    const validationError = validateStepsForRun(steps);
    if (validationError) {
      setRunError(validationError);
      return;
    }
    // Auto-save / auto-create before opening the input modal
    try {
      let wfId = selectedWorkflowId;
      if (!wfId) {
        if (!workflowName.trim()) {
          setRunError('Name the workflow first, then Run.');
          return;
        }
        const created = await apiFetch('/api/orbit/workflows', {
          method: 'POST',
          body: JSON.stringify({
            name: workflowName.trim(),
            description: workflowDesc.trim(),
            steps: toApiSteps(),
            trigger_type: 'manual',
          }),
        });
        wfId = created.workflow?.id;
        setSelectedWorkflowId(wfId);
        await loadWorkflows();
      } else {
        await apiFetch(`/api/orbit/workflows/${wfId}`, {
          method: 'PUT',
          body: JSON.stringify({ steps: toApiSteps() }),
        });
      }
    } catch (e: any) {
      setRunError(`Save failed: ${e?.message || 'check connection'}`);
      return;
    }
    setRunTriggerInput('');
    setRunModalOpen(true);
  };

  const handleRunConfirm = async () => {
    const inputCopy = runTriggerInput;
    setRunModalOpen(false);
    setRunning(true);
    setRunOutput(null);
    setExpandedLogId(null);

    // Initialise all steps as 'pending' — each turns 'running' when its __starting event fires
    const initialResults: StepRunResult[] = nodes.map((node) => ({
      step_id: node.id,
      step_label: node.label || node.type,
      step_type: node.type,
      input: '',
      output: '',
      status: 'pending',
    }));
    setRunResults(initialResults);
    setLastRunInput(inputCopy);

    try {
      const stepOutputsFromServer: any[] = [];

      for await (const evt of apiStream(`/api/orbit/workflows/${selectedWorkflowId}/run/stream`, {
        method: 'POST',
        body: JSON.stringify({ input: inputCopy }),
      })) {
        if (evt.__run_id) {
          // First event — run_id received, nothing to update yet
          continue;
        }

        if (evt.__starting) {
          // A step is starting — mark it as 'running'
          const startIdx: number = evt.step ?? -1;
          setRunResults((prev) =>
            (prev ?? []).map((r, i) =>
              i === startIdx
                ? { ...r, status: 'running', output: '' }
                : r
            )
          );
          // Yield to the browser so React renders the spinner before processing the next event
          await new Promise<void>((resolve) => setTimeout(resolve, 30));
          continue;
        }

        if (evt.__done) {
          setRunOutput(String(evt.final_output ?? ''));
          continue;
        }

        if (evt.__error) {
          setRunOutput(`Run failed: ${evt.__error}`);
          continue;
        }

        // Regular step completion event from the server
        const serverIdx: number = evt.step ?? -1;
        if (serverIdx >= 0) {
          stepOutputsFromServer[serverIdx] = evt;
          const rawOut = String(evt.output ?? '');
          const skipped = rawOut.startsWith('(skipped') || rawOut === '' || rawOut === 'null';
          const stepInput =
            serverIdx === 0
              ? (inputCopy || '(no trigger input)')
              : String(stepOutputsFromServer[serverIdx - 1]?.output ?? '');

          setRunResults((prev) =>
            (prev ?? []).map((r, i) =>
              i === serverIdx
                ? { ...r, input: stepInput, output: rawOut, status: skipped ? 'skipped' : 'ran' }
                : r
            )
          );
          // Yield so React renders the green tick before next step's spinner appears
          await new Promise<void>((resolve) => setTimeout(resolve, 30));
        }
      }
    } catch (e: any) {
      setRunResults((prev) => (prev ?? []).map((r) => r.status === 'running' ? { ...r, status: 'skipped', output: '' } : r));
      setRunOutput(`Run failed: ${e?.message || 'check connection and try again'}`);
    } finally {
      setRunning(false);
      // Ensure no steps left in 'running' or 'pending' state after completion
      setRunResults((prev) =>
        (prev ?? []).map((r) => (r.status === 'running' || r.status === 'pending') ? { ...r, status: 'skipped' } : r)
      );
    }
  };

  const orderedSteps = useMemo(() => {
    return nodes.map((n) => ({ id: n.id, type: n.type, label: n.label, config: n.config || {} }));
  }, [nodes]);

  const connectionHints = useMemo(() => {
    const hints: { nodeId: string; type: 'condition' | 'loop'; message: string; label: string }[] = [];
    for (let i = 0; i < orderedSteps.length; i++) {
      const step = orderedSteps[i];
      const cfg = step.config || {};
      if (step.type === 'condition') {
        const nextSteps = orderedSteps.slice(i + 1);
        const untilNextBranch = nextSteps.slice(0, nextSteps.findIndex((s) => s.type === 'condition' || s.type === 'loop'));
        const hasRunIf = untilNextBranch.some((s) => String((s as any).config?.run_if ?? '').trim());
        const hasFalseBranch = untilNextBranch.some((s) => String((s as any).config?.run_if_branch ?? '').toLowerCase() === 'false');
        if (nextSteps.length === 0) {
          hints.push({ nodeId: step.id, type: 'condition', label: step.label || 'Condition', message: 'Add steps below and set "Run if" to use the condition result (e.g. {{steps.N.output}}).' });
        } else if (!hasFalseBranch && untilNextBranch.length !== 0) {
          hints.push({ nodeId: step.id, type: 'condition', label: step.label || 'Condition', message: 'Consider adding an else branch: add a step with "Run when false" so both True and False paths are defined.' });
        }
      }
      if (step.type === 'loop') {
        if (i === orderedSteps.length - 1) {
          hints.push({ nodeId: step.id, type: 'loop', label: step.label || 'Loop', message: 'Add at least one step after this loop — those steps form the loop body.' });
        }
      }
    }
    return hints;
  }, [orderedSteps]);

  const hintForSelectedNode = selectedNodeId ? connectionHints.find((h) => h.nodeId === selectedNodeId) : null;

  const conditionBranches = computeConditionBranches(orderedSteps, selectedNodeId, selectedNode);
  const loopBodySteps = computeLoopBodySteps(orderedSteps, selectedNodeId, selectedNode);

  function View() {
    return (
      <CanvasRoot>
        <div className="contents">
      <header className="flex items-center justify-between border-b border-border/60 px-3 py-1 shrink-0">
        <div className="flex items-center gap-2">
          <Link href="/orbit?tab=workflows" className="text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex items-center gap-1.5">
            <Zap className="h-4 w-4 text-amber-500" />
            <h1 className="text-sm font-semibold">Workflow Canvas</h1>
          </div>
          <Select
            value={selectedWorkflowId || '__new__'}
            onValueChange={(v) => setSelectedWorkflowId(v === '__new__' ? null : v)}
          >
            <SelectTrigger className="w-44 h-7 text-xs">
              <SelectValue placeholder="Select workflow…" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__new__">+ New workflow</SelectItem>
              {workflows.map((w) => (
                <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-1.5">
          <Input
            placeholder="Workflow name"
            value={workflowName}
            onChange={(e) => setWorkflowName(e.target.value)}
            className="w-40 h-7 text-xs"
          />
          {selectedWorkflowId && (
            <div className="relative" ref={triggerRef}>
              <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); setTriggerExpanded(!triggerExpanded); }} className="gap-1">
                <Clock className="h-3.5 w-3.5" />
                Trigger
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${triggerExpanded ? 'rotate-180' : ''}`} />
              </Button>
              {triggerExpanded && (
                <div className="absolute top-full right-0 mt-1 z-50 w-72 rounded-lg border bg-background p-3 shadow-lg space-y-3">
                  <div>
                    <label className="text-xs font-medium text-muted-foreground">Schedule</label>
                    <div className="flex gap-2 mt-1">
                      <Select value={wfScheduleType} onValueChange={setWfScheduleType}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Manual only</SelectItem>
                          <SelectItem value="hourly">Hourly</SelectItem>
                          <SelectItem value="daily">Daily</SelectItem>
                          <SelectItem value="weekly">Weekly</SelectItem>
                        </SelectContent>
                      </Select>
                      {wfScheduleType !== 'none' && (
                        <Input type="time" value={wfScheduleTime} onChange={(e) => setWfScheduleTime(e.target.value)} className="h-8 w-24 text-xs" />
                      )}
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-muted-foreground">Webhook</label>
                    <div className="mt-1 flex gap-2">
                      {wfWebhookEnabled ? (
                        <>
                          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handleWebhookToggle(false)} disabled={webhookLoading}>
                            Disable
                          </Button>
                          {wfWebhookUrl && (
                            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => navigator.clipboard?.writeText(wfWebhookUrl)}>
                              <Copy className="h-3 w-3 mr-1" />Copy URL
                            </Button>
                          )}
                        </>
                      ) : (
                        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handleWebhookToggle(true)} disabled={webhookLoading}>
                          {webhookLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Webhook className="h-3 w-3 mr-1" />}
                          Enable webhook
                        </Button>
                      )}
                    </div>
                    {wfWebhookEnabled && wfWebhookSecret && (
                      <p className="mt-1 text-[10px] text-amber-600 dark:text-amber-500">Save the secret — it won&apos;t be shown again. Send as X-Webhook-Secret header.</p>
                    )}
                  </div>
                  <div>
                    <label className="text-xs font-medium text-muted-foreground">On error, run workflow</label>
                    <Select value={wfErrorWorkflowId || 'none'} onValueChange={(v) => setWfErrorWorkflowId(v === 'none' ? null : v)}>
                      <SelectTrigger className="h-8 text-xs mt-1"><SelectValue placeholder="None" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        {workflows.filter((w) => w.id !== selectedWorkflowId).map((w) => (
                          <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[10px] text-muted-foreground mt-0.5">Triggered on failure; receives error JSON as input.</p>
                  </div>
                  <p className="text-[10px] text-muted-foreground">Save workflow to apply schedule.</p>
                </div>
              )}
            </div>
          )}
          {saveError && (
            <span className="text-xs text-destructive max-w-[140px] truncate" title={saveError}>
              {saveError}
            </span>
          )}
          {justSaved && !saveError && (
            <span className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" /> Saved
            </span>
          )}
          <Button variant="outline" size="sm" onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Save
          </Button>
          {runError && (
            <span className="text-xs text-destructive max-w-[200px] truncate" title={runError}>
              {runError}
            </span>
          )}
          <Button size="sm" onClick={handleRun} disabled={running || nodes.length === 0 || (!selectedWorkflowId && !workflowName.trim())}>
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            Run
          </Button>
          {selectedWorkflowId && (
            <Button variant="outline" size="sm" onClick={() => setScheduleDialogOpen(true)}>
              <CalendarClock className="h-4 w-4" />
              Schedule
            </Button>
          )}
        </div>
      </header>
      <div className="flex flex-1 min-h-0 relative">
        {/* Left: Node palette — collapsible */}
        <div className={`flex flex-col shrink-0 border-r border-border/60 bg-background transition-all duration-200 overflow-hidden ${paletteOpen ? 'w-52' : 'w-0'}`}>
          <OrbitNodePalette onAddStep={addNode} />
        </div>

        {/* Toggle button for left panel */}
        <button
          onClick={() => setPaletteOpen((v) => !v)}
          className="absolute left-0 top-1/2 -translate-y-1/2 z-20 flex items-center justify-center h-12 w-5 bg-background border border-border/60 border-l-0 rounded-r-md shadow-sm hover:bg-muted transition-colors"
          style={{ left: paletteOpen ? '208px' : '0px', transition: 'left 0.2s' }}
          title={paletteOpen ? 'Hide nodes panel' : 'Show nodes panel'}
        >
          {paletteOpen ? <PanelLeftClose className="h-3 w-3 text-muted-foreground" /> : <PanelLeftOpen className="h-3 w-3 text-muted-foreground" />}
        </button>

        {/* Canvas - React Flow */}
        <main className="flex-1 min-h-0 flex flex-col relative">
          <WorkflowFlowCanvas
            steps={nodes}
            onStepsChange={onCanvasStepsChange}
            onNodeSelect={(id) => { setSelectedNodeId(id); if (id) setConfigOpen(true); }}
            selectedNodeId={selectedNodeId}
            readOnly={false}
            runResults={runResults ?? undefined}
          />
          {nodes.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <p className="text-sm text-muted-foreground">Click a node on the left to add steps, or drag them onto the canvas.</p>
            </div>
          )}
        </main>

        {/* Toggle button for right config panel */}
        <button
          onClick={() => setConfigOpen((v) => !v)}
          className="absolute right-0 top-1/2 -translate-y-1/2 z-20 flex items-center justify-center h-12 w-5 bg-background border border-border/60 border-r-0 rounded-l-md shadow-sm hover:bg-muted transition-colors"
          style={{ right: configOpen ? '256px' : '0px', transition: 'right 0.2s' }}
          title={configOpen ? 'Hide config panel' : 'Show config panel'}
        >
          {configOpen ? <PanelRightClose className="h-3 w-3 text-muted-foreground" /> : <PanelRightOpen className="h-3 w-3 text-muted-foreground" />}
        </button>

        {/* Right: Config panel — collapsible */}
        <aside
          ref={configPanelRef}
          className={`shrink-0 border-l border-border/60 overflow-y-auto bg-background transition-all duration-200 ${configOpen ? 'w-64' : 'w-0 overflow-hidden'}`}
          onScroll={(e) => { configScrollRef.current = e.currentTarget.scrollTop; }}
        >
          {connectionHints.length > 0 && !selectedNodeId && (
            <div className="p-3 border-b border-amber-500/30 bg-amber-500/5">
              <p className="text-xs font-medium text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />Connection hints
              </p>
              <ul className="mt-1.5 text-xs text-muted-foreground space-y-1">
                {connectionHints.slice(0, 3).map((h) => (
                  <li key={h.nodeId}>• {h.label}: {h.message.slice(0, 60)}{h.message.length > 60 ? '…' : ''}</li>
                ))}
              </ul>
              <p className="text-[10px] text-muted-foreground mt-1">Select a condition or loop node to see details.</p>
            </div>
          )}
          {selectedNode ? (
            <div className="p-3 space-y-3 text-xs">
              {hintForSelectedNode && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
                  <p className="font-medium text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />Connection hint
                  </p>
                  <p className="text-muted-foreground mt-1">{hintForSelectedNode.message}</p>
                </div>
              )}
              <NodeInputsOutputs node={selectedNode} steps={nodes} />
              <AvailableVariablesPanel steps={nodes} />
              <div className="flex items-center justify-between">
                <h3 className="font-medium flex items-center gap-2">
                  <Settings2 className="h-4 w-4" />
                  {selectedNode.label}
                </h3>
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => moveNode(selectedNode.id, 'up')} title="Move up">
                    ↑
                  </Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => moveNode(selectedNode.id, 'down')} title="Move down">
                    ↓
                  </Button>
                </div>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Label</label>
                <Input
                  value={selectedNode.label}
                  onChange={(e) => updateNode(selectedNode.id, { label: e.target.value })}
                  className="mt-1 h-8"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Run if (optional)</label>
                <Input
                  value={selectedNode.config.run_if ?? ''}
                  onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, run_if: e.target.value } })}
                  placeholder="{{steps.0.output}} or leave empty"
                  className="mt-1 h-8 text-xs"
                />
                <VarPicker
                  currentStepId={selectedNode.id}
                  steps={nodes}
                  onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, run_if: (selectedNode.config.run_if ?? '') + v } })}
                />
                {(selectedNode.config.run_if ?? '').trim() && (
                  <Select
                    value={selectedNode.config.run_if_branch ?? 'true'}
                    onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, run_if_branch: v } })}
                  >
                    <SelectTrigger className="h-8 text-xs mt-1.5 w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="true">Run when expression is true</SelectItem>
                      <SelectItem value="false">Run when expression is false (else branch)</SelectItem>
                    </SelectContent>
                  </Select>
                )}
                <p className="text-[10px] text-muted-foreground mt-0.5">Use {"{{steps.N.output}}"} for condition steps. Set &quot;Run when false&quot; for else branch.</p>
              </div>
              {selectedNode.type === 'condition' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Expression</label>
                    <Input
                      value={selectedNode.config.expression ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, expression: e.target.value } })}
                      placeholder="{{steps.0.output}}"
                      className="mt-1 h-8 text-xs"
                    />
                    <VarPicker
                      currentStepId={selectedNode.id}
                      steps={nodes}
                      onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, expression: (selectedNode.config.expression ?? '') + v } })}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Operator</label>
                    <Select
                      value={selectedNode.config.operator ?? 'not_empty'}
                      onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, operator: v } })}
                    >
                      <SelectTrigger className="h-8 text-xs mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="not_empty">Not empty</SelectItem>
                        <SelectItem value="contains">Contains</SelectItem>
                        <SelectItem value="equals">Equals</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {(selectedNode.config.operator === 'contains' || selectedNode.config.operator === 'equals') && (
                    <div>
                      <label className="text-xs text-muted-foreground">Value</label>
                      <Input
                        value={selectedNode.config.value ?? ''}
                        onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, value: e.target.value } })}
                        placeholder="text to compare"
                        className="mt-1 h-8 text-xs"
                      />
                    </div>
                  )}
                  <p className="text-[10px] text-muted-foreground">Outputs "true" or "false". Use Run if on the next step: {"{{steps.N.output}}"}</p>
                  {conditionBranches && (
                    <div className="mt-3 pt-3 border-t border-border/60 space-y-3">
                      <p className="text-xs font-medium text-muted-foreground">Branch assignment</p>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 p-2">
                          <p className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 mb-1">True branch</p>
                          {conditionBranches.trueSteps.length === 0 ? (
                            <p className="text-[10px] text-muted-foreground">No steps — add a step and set Run if + &quot;Run when true&quot;</p>
                          ) : (
                            <ul className="space-y-0.5">
                              {conditionBranches.trueSteps.map((s, i) => (
                                <li key={i} className="text-xs truncate flex items-center gap-1">
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                                  {s.label}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div className="rounded-md border border-red-500/30 bg-red-500/5 p-2">
                          <p className="text-[10px] font-medium text-red-700 dark:text-red-400 mb-1">False branch</p>
                          {conditionBranches.falseSteps.length === 0 ? (
                            <p className="text-[10px] text-muted-foreground">No steps — set Run if + &quot;Run when false&quot;</p>
                          ) : (
                            <ul className="space-y-0.5">
                              {conditionBranches.falseSteps.map((s, i) => (
                                <li key={i} className="text-xs truncate flex items-center gap-1">
                                  <span className="h-1.5 w-1.5 rounded-full bg-red-500 shrink-0" />
                                  {s.label}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                      {conditionBranches.unassigned.length > 0 && (
                        <p className="text-[10px] text-amber-600 dark:text-amber-500">
                          {conditionBranches.unassigned.length} step(s) without Run if — they run in sequence; set Run if to assign to True/False.
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
              {selectedNode.type === 'loop' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Array expression</label>
                    <Input
                      value={selectedNode.config.array_expression ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, array_expression: e.target.value } })}
                      placeholder="{{steps.0.output}}"
                      className="mt-1 h-8 text-xs"
                    />
                    <VarPicker
                      currentStepId={selectedNode.id}
                      steps={nodes}
                      onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, array_expression: (selectedNode.config.array_expression ?? '') + v } })}
                    />
                    <p className="text-[10px] text-muted-foreground mt-0.5">JSON array or expression that returns an array. Each item will be passed as {"{{item}}"}</p>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Item variable name</label>
                    <Input
                      value={selectedNode.config.item_variable ?? 'item'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, item_variable: e.target.value } })}
                      placeholder="item"
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                  <p className="text-[10px] text-muted-foreground">Loop steps run after this node. Output will be an array of results.</p>
                  {loopBodySteps && (
                    <div className="mt-3 pt-3 border-t border-border/60">
                      <p className="text-xs font-medium text-muted-foreground mb-2">Loop body (steps run per item)</p>
                      {loopBodySteps.length === 0 ? (
                        <p className="text-[10px] text-muted-foreground">No steps after this loop — add steps below; they will run once per item.</p>
                      ) : (
                        <ul className="space-y-1.5 rounded-md border border-pink-500/30 bg-pink-500/5 p-2">
                          {loopBodySteps.map((s, i) => (
                            <li key={i} className="text-xs flex items-center gap-2">
                              <span className="h-1.5 w-1.5 rounded-full bg-pink-500 shrink-0" />
                              <span className="truncate font-medium">{s.label}</span>
                              <Badge variant="outline" className="text-[9px] px-1 py-0 shrink-0">{s.type}</Badge>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </>
              )}
              {selectedNode.type === 'workflow' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Workflow</label>
                    <Select
                      value={selectedNode.config.workflow_id ?? ''}
                      onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, workflow_id: v } })}
                    >
                      <SelectTrigger className="h-8 text-xs mt-1 w-full"><SelectValue placeholder="Select a workflow" /></SelectTrigger>
                      <SelectContent>
                        {workflows.filter((w) => w.id !== selectedWorkflowId).map((w) => (
                          <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
                        ))}
                        {workflows.filter((w) => w.id !== selectedWorkflowId).length === 0 && (
                          <SelectItem value="" disabled>No other workflows</SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Trigger input (optional)</label>
                    <Input
                      value={selectedNode.config.trigger_input ?? '{{input}}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, trigger_input: e.target.value } })}
                      placeholder="{{input}}"
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                  <p className="text-[10px] text-muted-foreground">Runs the selected workflow. Use {"{{input}}"} or {"{{steps.N.output}}"} to pass data.</p>
                </>
              )}
              {selectedNode.type === 'search' && (() => {
                // Helper: parse source_ids from JSON string stored in config
                const parseIds = (v: string): string[] => {
                  if (!v) return [];
                  try { return JSON.parse(v); } catch { return []; }
                };
                const selectedIds = parseIds(selectedNode.config.source_ids ?? '');
                const toggleSource = (id: string) => {
                  const next = selectedIds.includes(id)
                    ? selectedIds.filter((x) => x !== id)
                    : [...selectedIds, id];
                  updateNode(selectedNode.id, { config: { ...selectedNode.config, source_ids: JSON.stringify(next) } });
                };
                return (
                  <>
                    <div>
                      <label className="text-xs text-muted-foreground">Query</label>
                      <Input
                        value={selectedNode.config.query ?? ''}
                        onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, query: e.target.value } })}
                        placeholder="{{input}}"
                        className="mt-1 h-8 text-xs"
                      />
                      <VarPicker
                        currentStepId={selectedNode.id}
                        steps={nodes}
                        onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, query: (selectedNode.config.query ?? '') + v } })}
                      />
                    </div>

                    {/* Data Source selector — leave blank to search all */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs text-muted-foreground">Data Sources</label>
                        {selectedIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => updateNode(selectedNode.id, { config: { ...selectedNode.config, source_ids: '' } })}
                            className="text-[9px] text-muted-foreground hover:text-foreground underline"
                          >
                            clear ({selectedIds.length} selected)
                          </button>
                        )}
                      </div>
                      {dataSources.length === 0 ? (
                        <p className="text-[10px] text-muted-foreground bg-muted/30 rounded px-2 py-1.5">
                          No data sources found. Add them in Connect Vector.
                        </p>
                      ) : (
                        <div className="border border-border/50 rounded-md divide-y divide-border/30 max-h-36 overflow-y-auto [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-thumb]:bg-border/60 [&::-webkit-scrollbar-thumb]:rounded-full">
                          {selectedIds.length === 0 && (
                            <div className="px-2 py-1.5 bg-muted/20">
                              <p className="text-[10px] text-muted-foreground italic">Searching all sources — select specific ones to filter</p>
                            </div>
                          )}
                          {dataSources.map((ds) => {
                            const checked = selectedIds.includes(ds.id);
                            return (
                              <label
                                key={ds.id}
                                className={`flex items-center gap-2 px-2 py-1.5 cursor-pointer transition-colors select-none ${checked ? 'bg-primary/5' : 'hover:bg-muted/40'}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSource(ds.id)}
                                  className="h-3 w-3 shrink-0 accent-primary"
                                />
                                <div className="flex-1 min-w-0">
                                  <p className="text-[11px] font-medium truncate leading-tight">{ds.name}</p>
                                  <p className="text-[9px] text-muted-foreground">
                                    {ds.source_type}
                                    {ds.status === 'indexed' ? ` · ${ds.document_count || 0} docs` : ` · ${ds.status}`}
                                  </p>
                                </div>
                                {ds.status === 'indexed'
                                  ? <span className="text-[8px] text-emerald-600 shrink-0">ready</span>
                                  : <span className="text-[8px] text-amber-500 shrink-0">{ds.status}</span>}
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="text-xs text-muted-foreground">Limit</label>
                      <Input
                        type="number"
                        value={selectedNode.config.limit ?? '5'}
                        onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, limit: e.target.value } })}
                        className="mt-1 h-8 text-xs"
                      />
                    </div>
                  </>
                );
              })()}
              {selectedNode.type === 'agent' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Agent</label>
                    <Select
                      value={selectedNode.config.agent_id ?? '__none__'}
                      onValueChange={(v) =>
                        updateNode(selectedNode.id, {
                          config: { ...selectedNode.config, agent_id: v === '__none__' ? '' : v },
                        })
                      }
                    >
                      <SelectTrigger className="h-8 text-xs mt-1">
                        <SelectValue placeholder="Use inline instructions" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Inline instructions</SelectItem>
                        {agents.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[10px] text-muted-foreground mt-0.5">
                      Choose an agent to reuse its system instructions.
                    </p>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Message</label>
                    <Input
                      value={selectedNode.config.message ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, message: e.target.value } })}
                      placeholder="{{input}}"
                      className="mt-1 h-8 text-xs"
                    />
                    <VarPicker
                      currentStepId={selectedNode.id}
                      steps={nodes}
                      onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, message: (selectedNode.config.message ?? '') + v } })}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Instructions</label>
                    <textarea
                      value={selectedNode.config.instructions ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, instructions: e.target.value } })}
                      className="mt-1 w-full min-h-16 rounded border border-input bg-background px-2 py-1.5 text-xs"
                      placeholder="Optional system instructions"
                    />
                  </div>
                </>
              )}
              {selectedNode.type === 'transform' && (
                <div>
                  <label className="text-xs text-muted-foreground">Prompt</label>
                  <textarea
                    value={selectedNode.config.prompt ?? ''}
                    onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, prompt: e.target.value } })}
                    className="mt-1 w-full min-h-20 rounded border border-input bg-background px-2 py-1.5 text-xs"
                    placeholder="Summarize: {{steps.0.output}}"
                  />
                  <VarPicker
                    currentStepId={selectedNode.id}
                    steps={nodes}
                    onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, prompt: (selectedNode.config.prompt ?? '') + v } })}
                  />
                </div>
              )}
              {selectedNode.type === 'embeddings' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Input (text or JSON array of texts)</label>
                    <Input
                      value={selectedNode.config.input ?? '{{steps.0.output}}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: e.target.value } })}
                      className="mt-1 h-8 text-xs font-mono"
                      placeholder="{{steps.0.output}}"
                    />
                    <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: (selectedNode.config.input ?? '') + v } })} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Model (optional)</label>
                    <Input
                      value={selectedNode.config.model ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, model: e.target.value } })}
                      className="mt-1 h-8 text-xs"
                      placeholder="text-embedding-3-small"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Vector size (optional)</label>
                    <Input
                      type="number"
                      value={selectedNode.config.vector_size ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, vector_size: e.target.value } })}
                      className="mt-1 h-8 text-xs"
                      placeholder="1536"
                    />
                  </div>
                  <p className="text-[10px] text-muted-foreground">Outputs JSON array of vectors. Uses OpenAI embedding model.</p>
                </>
              )}
              {selectedNode.type === 'text_moderation' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Input text</label>
                    <textarea
                      value={selectedNode.config.input ?? '{{steps.0.output}}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: e.target.value } })}
                      className="mt-1 w-full min-h-16 rounded border border-input bg-background px-2 py-1.5 text-xs"
                      placeholder="{{steps.0.output}}"
                    />
                    <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: (selectedNode.config.input ?? '') + v } })} />
                  </div>
                  <p className="text-[10px] text-muted-foreground">Uses OpenAI Moderation API. Returns flagged categories and scores.</p>
                </>
              )}
              {selectedNode.type === 'graphql' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">GraphQL endpoint URL</label>
                    <Input
                      value={selectedNode.config.url ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, url: e.target.value } })}
                      placeholder="https://api.example.com/graphql"
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Query</label>
                    <textarea
                      value={selectedNode.config.query ?? 'query { }'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, query: e.target.value } })}
                      className="mt-1 w-full min-h-24 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono"
                      placeholder="query { user(id: 1) { name } }"
                    />
                    <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, query: (selectedNode.config.query ?? '') + v } })} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Variables (JSON)</label>
                    <textarea
                      value={selectedNode.config.variables ?? '{}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, variables: e.target.value } })}
                      className="mt-1 w-full min-h-16 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono"
                      placeholder='{"id": 1}'
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Headers (JSON)</label>
                    <Input
                      value={selectedNode.config.headers ?? '{}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, headers: e.target.value } })}
                      className="mt-1 h-8 text-xs font-mono"
                      placeholder='{"Authorization": "Bearer ..."}'
                    />
                  </div>
                  <p className="text-[10px] text-muted-foreground">POSTs query + variables to the endpoint. Supports {"{{steps.N.output}}"} expressions.</p>
                </>
              )}
              {selectedNode.type === 'postgres' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Connection string</label>
                    <Input
                      value={selectedNode.config.connection_string ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, connection_string: e.target.value } })}
                      placeholder="postgresql://user:pass@host:5432/dbname"
                      className="mt-1 h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Operation</label>
                    <Select
                      value={selectedNode.config.operation ?? 'query'}
                      onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, operation: v } })}
                    >
                      <SelectTrigger className="h-8 text-xs mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="query">Query (SELECT)</SelectItem>
                        <SelectItem value="insert">Insert</SelectItem>
                        <SelectItem value="update">Update</SelectItem>
                        <SelectItem value="delete">Delete</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">SQL (use $1, $2 for params)</label>
                    <textarea
                      value={selectedNode.config.query ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, query: e.target.value } })}
                      className="mt-1 w-full min-h-20 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono"
                      placeholder="SELECT * FROM users WHERE id = $1"
                    />
                    <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, query: (selectedNode.config.query ?? '') + v } })} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Params (JSON array)</label>
                    <Input
                      value={selectedNode.config.params ?? '[]'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, params: e.target.value } })}
                      className="mt-1 h-8 text-xs font-mono"
                      placeholder='[1, "value"]'
                    />
                  </div>
                  <p className="text-[10px] text-muted-foreground">Parameterized queries only. Use $1, $2 for placeholders.</p>
                </>
              )}
              {selectedNode.type === 'redis' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Connection URL</label>
                    <Input
                      value={selectedNode.config.connection_url ?? 'redis://localhost:6379'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, connection_url: e.target.value } })}
                      placeholder="redis://localhost:6379"
                      className="mt-1 h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Operation</label>
                    <Select
                      value={selectedNode.config.operation ?? 'get'}
                      onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, operation: v } })}
                    >
                      <SelectTrigger className="h-8 text-xs mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="get">Get</SelectItem>
                        <SelectItem value="set">Set</SelectItem>
                        <SelectItem value="delete">Delete</SelectItem>
                        <SelectItem value="keys">Keys (pattern)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {(selectedNode.config.operation === 'get' || selectedNode.config.operation === 'set' || selectedNode.config.operation === 'delete') && (
                    <div>
                      <label className="text-xs text-muted-foreground">Key</label>
                      <Input
                        value={selectedNode.config.key ?? ''}
                        onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, key: e.target.value } })}
                        className="mt-1 h-8 text-xs font-mono"
                        placeholder="mykey"
                      />
                      <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, key: (selectedNode.config.key ?? '') + v } })} />
                    </div>
                  )}
                  {selectedNode.config.operation === 'set' && (
                    <div>
                      <label className="text-xs text-muted-foreground">Value</label>
                      <Input
                        value={selectedNode.config.value ?? ''}
                        onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, value: e.target.value } })}
                        className="mt-1 h-8 text-xs font-mono"
                        placeholder="{{steps.0.output}}"
                      />
                      <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, value: (selectedNode.config.value ?? '') + v } })} />
                    </div>
                  )}
                  {selectedNode.config.operation === 'keys' && (
                    <div>
                      <label className="text-xs text-muted-foreground">Pattern</label>
                      <Input
                        value={selectedNode.config.pattern ?? '*'}
                        onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, pattern: e.target.value } })}
                        className="mt-1 h-8 text-xs font-mono"
                        placeholder="*"
                      />
                    </div>
                  )}
                  <p className="text-[10px] text-muted-foreground">Get returns value; Set returns OK; Keys returns array of matching keys.</p>
                </>
              )}
              {selectedNode.type === 'edit_fields' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Input</label>
                    <Input value={selectedNode.config.input ?? '{{steps.0.output}}'} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: e.target.value } })} className="mt-1 h-8 text-xs font-mono" placeholder="{{steps.0.output}}" />
                    <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: (selectedNode.config.input ?? '') + v } })} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Operations (JSON array)</label>
                    <textarea value={selectedNode.config.operations ?? '[]'} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, operations: e.target.value } })} className="mt-1 w-full min-h-20 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono" placeholder='[{"op":"add","key":"x","value":"{{steps.0.output}}"},{"op":"rename","old":"a","new":"b"},{"op":"remove","key":"c"}]' />
                  </div>
                  <p className="text-[10px] text-muted-foreground">ops: add, rename, remove. For arrays, applies to each item.</p>
                </>
              )}
              {selectedNode.type === 'date_time' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Input (date string or {"{{steps.N.output}}"})</label>
                    <Input value={selectedNode.config.input ?? '{{steps.0.output}}'} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: e.target.value } })} className="mt-1 h-8 text-xs font-mono" />
                    <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: (selectedNode.config.input ?? '') + v } })} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Operation</label>
                    <Select value={selectedNode.config.operation ?? 'format'} onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, operation: v } })}>
                      <SelectTrigger className="h-8 text-xs mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="format">Format</SelectItem>
                        <SelectItem value="parse">Parse</SelectItem>
                        <SelectItem value="add_duration">Add Duration</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Format (e.g. yyyy-MM-dd, ISO)</label>
                    <Input value={selectedNode.config.format ?? 'yyyy-MM-dd'} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, format: e.target.value } })} className="mt-1 h-8 text-xs" />
                  </div>
                  {selectedNode.config.operation === 'add_duration' && (
                    <div>
                      <label className="text-xs text-muted-foreground">Duration (e.g. P1D, PT1H, P7D)</label>
                      <Input value={selectedNode.config.duration ?? 'P1D'} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, duration: e.target.value } })} className="mt-1 h-8 text-xs" placeholder="P1D = 1 day" />
                    </div>
                  )}
                  <p className="text-[10px] text-muted-foreground">ISO 8601 duration: P1D, PT1H, P7D.</p>
                </>
              )}
              {selectedNode.type === 'split_in_batches' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Input</label>
                    <Input value={selectedNode.config.input ?? '{{steps.0.output}}'} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: e.target.value } })} className="mt-1 h-8 text-xs font-mono" />
                    <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: (selectedNode.config.input ?? '') + v } })} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Path (if object)</label>
                    <Input value={selectedNode.config.path ?? ''} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, path: e.target.value } })} className="mt-1 h-8 text-xs" placeholder="items" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Batch size</label>
                    <Input type="number" value={selectedNode.config.batch_size ?? '10'} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, batch_size: e.target.value } })} className="mt-1 h-8 text-xs" />
                  </div>
                  <p className="text-[10px] text-muted-foreground">Outputs batches of the array. Use loop for per-batch processing.</p>
                </>
              )}
              {selectedNode.type === 'function_item' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Input (array)</label>
                    <Input value={selectedNode.config.input ?? '{{steps.0.output}}'} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: e.target.value } })} className="mt-1 h-8 text-xs font-mono" />
                    <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: (selectedNode.config.input ?? '') + v } })} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Path (if object)</label>
                    <Input value={selectedNode.config.path ?? ''} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, path: e.target.value } })} className="mt-1 h-8 text-xs" placeholder="items" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Expression (Python, item = current)</label>
                    <Input value={selectedNode.config.expression ?? 'item'} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, expression: e.target.value } })} className="mt-1 h-8 text-xs font-mono" placeholder="item.get(&quot;x&quot;, 0) * 2" />
                  </div>
                  <p className="text-[10px] text-muted-foreground">Safe Python expr with &quot;item&quot;. Use item.get(), str(), int().</p>
                </>
              )}
              {selectedNode.type === 'mongodb' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Connection string</label>
                    <Input value={selectedNode.config.connection_string ?? ''} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, connection_string: e.target.value } })} className="mt-1 h-8 text-xs font-mono" placeholder="mongodb://localhost:27017" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Database</label>
                    <Input value={selectedNode.config.database ?? ''} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, database: e.target.value } })} className="mt-1 h-8 text-xs" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Collection</label>
                    <Input value={selectedNode.config.collection ?? ''} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, collection: e.target.value } })} className="mt-1 h-8 text-xs" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Operation</label>
                    <Select value={selectedNode.config.operation ?? 'find'} onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, operation: v } })}>
                      <SelectTrigger className="h-8 text-xs mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="find">Find</SelectItem>
                        <SelectItem value="insert_one">Insert One</SelectItem>
                        <SelectItem value="update_one">Update One</SelectItem>
                        <SelectItem value="delete_one">Delete One</SelectItem>
                        <SelectItem value="count">Count</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Query / Filter (JSON)</label>
                    <textarea value={selectedNode.config.query ?? '{}'} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, query: e.target.value } })} className="mt-1 w-full min-h-12 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono" placeholder='{"_id": "..."}' />
                  </div>
                  {(selectedNode.config.operation === 'find') && (
                    <div>
                      <label className="text-xs text-muted-foreground">Projection (JSON)</label>
                      <Input value={selectedNode.config.projection ?? '{}'} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, projection: e.target.value } })} className="mt-1 h-8 text-xs font-mono" placeholder='{"name": 1}' />
                    </div>
                  )}
                  {(selectedNode.config.operation === 'insert_one' || selectedNode.config.operation === 'update_one') && (
                    <div>
                      <label className="text-xs text-muted-foreground">Document (JSON)</label>
                      <textarea value={selectedNode.config.document ?? '{}'} onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, document: e.target.value } })} className="mt-1 w-full min-h-12 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono" />
                      <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, document: (selectedNode.config.document ?? '') + v } })} />
                    </div>
                  )}
                  <p className="text-[10px] text-muted-foreground">Supports {"{{steps.N.output}}"} in query/document.</p>
                </>
              )}
              {(selectedNode.type === 'webhook' || selectedNode.type === 'http') && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">URL</label>
                    <Input
                      value={selectedNode.config.url ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, url: e.target.value } })}
                      placeholder="https://api.example.com"
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Method</label>
                    <Select
                      value={selectedNode.config.method ?? 'POST'}
                      onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, method: v } })}
                    >
                      <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="GET">GET</SelectItem>
                        <SelectItem value="POST">POST</SelectItem>
                        <SelectItem value="PUT">PUT</SelectItem>
                        <SelectItem value="PATCH">PATCH</SelectItem>
                        <SelectItem value="DELETE">DELETE</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Body (JSON)</label>
                    <textarea
                      value={selectedNode.config.payload ?? '{}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, payload: e.target.value } })}
                      className="mt-1 w-full min-h-16 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono"
                    />
                  </div>
                  {selectedNode.type === 'http' && (
                    <>
                      <p className="text-[10px] text-muted-foreground font-medium mt-2">OAuth2 (optional)</p>
                      <div>
                        <label className="text-xs text-muted-foreground">Token URL</label>
                        <Input
                          value={selectedNode.config.oauth2_token_url ?? ''}
                          onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, oauth2_token_url: e.target.value } })}
                          placeholder="https://auth.example.com/oauth/token"
                          className="mt-1 h-8 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-muted-foreground">Client ID</label>
                        <Input
                          value={selectedNode.config.oauth2_client_id ?? ''}
                          onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, oauth2_client_id: e.target.value } })}
                          placeholder="client_id or {{steps.N.output}}"
                          className="mt-1 h-8 text-xs"
                          type="password"
                          autoComplete="off"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-muted-foreground">Client Secret</label>
                        <Input
                          value={selectedNode.config.oauth2_client_secret ?? ''}
                          onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, oauth2_client_secret: e.target.value } })}
                          placeholder="secret or {{steps.N.output}}"
                          className="mt-1 h-8 text-xs"
                          type="password"
                          autoComplete="off"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-muted-foreground">Scope (optional)</label>
                        <Input
                          value={selectedNode.config.oauth2_scope ?? ''}
                          onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, oauth2_scope: e.target.value } })}
                          placeholder="read write"
                          className="mt-1 h-8 text-xs"
                        />
                      </div>
                      <p className="text-[10px] text-muted-foreground">Uses client_credentials grant. Supports {"{{steps.N.output}}"} for credentials.</p>
                    </>
                  )}
                </>
              )}
              {selectedNode.type === 'salesforce' && (
                <>
                  {/* Connected Salesforce Org selector */}
                  <div>
                    <label className="text-xs text-muted-foreground">Salesforce Org</label>
                    {sfOrgs.length > 0 ? (
                      <Select
                        value={selectedNode.config.org_id ?? ''}
                        onValueChange={(v) => {
                          updateNode(selectedNode.id, { config: { ...selectedNode.config, org_id: v } });
                          loadSfObjects(v);
                        }}
                      >
                        <SelectTrigger className="mt-1 h-8 text-xs"><SelectValue placeholder="Select connected org" /></SelectTrigger>
                        <SelectContent>
                          {sfOrgs.map((org) => (
                            <SelectItem key={org.id} value={org.id}>
                              {org.org_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <p className="mt-1 text-[10px] text-amber-500">No connected orgs. Connect Salesforce in Connectors first.</p>
                    )}
                  </div>
                  {/* Action */}
                  <div>
                    <label className="text-xs text-muted-foreground">Action</label>
                    <Select
                      value={selectedNode.config.action ?? 'query'}
                      onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, action: v } })}
                    >
                      <SelectTrigger className="mt-1 h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="query">Query (SOQL)</SelectItem>
                        <SelectItem value="get">Get Single Record</SelectItem>
                        <SelectItem value="create">Create Record</SelectItem>
                        <SelectItem value="update">Update Record</SelectItem>
                        <SelectItem value="update_batch">Update Batch (from prev step)</SelectItem>
                        <SelectItem value="delete">Delete Record</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {/* Object */}
                  <div>
                    <label className="text-xs text-muted-foreground">Object</label>
                    {sfObjects.length > 0 ? (
                      <Select
                        value={selectedNode.config.object ?? ''}
                        onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, object: v } })}
                      >
                        <SelectTrigger className="mt-1 h-8 text-xs"><SelectValue placeholder="Select object" /></SelectTrigger>
                        <SelectContent className="max-h-48 overflow-auto">
                          {sfObjects.map((o) => (
                            <SelectItem key={o} value={o}>{o}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Input
                        value={selectedNode.config.object ?? 'Lead'}
                        onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, object: e.target.value } })}
                        placeholder="Lead, Account, Contact…"
                        className="mt-1 h-8 text-xs"
                      />
                    )}
                    {sfObjectsLoading && <p className="text-[10px] text-muted-foreground mt-0.5">Loading objects…</p>}
                  </div>
                  {/* SOQL — shown for query action */}
                  {(selectedNode.config.action ?? 'query') === 'query' && (
                    <div>
                      <label className="text-xs text-muted-foreground">SOQL Query</label>
                      <textarea
                        value={selectedNode.config.soql ?? ''}
                        onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, soql: e.target.value } })}
                        placeholder={`SELECT Id, Name FROM ${selectedNode.config.object || 'Lead'} WHERE IsConverted = false LIMIT 20`}
                        className="mt-1 w-full min-h-16 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono"
                      />
                      <p className="text-[10px] text-muted-foreground mt-0.5">Supports {'{{steps.N.output}}'} interpolation.</p>
                    </div>
                  )}
                  {/* Record ID — shown for get / update / delete */}
                  {['get', 'update', 'delete'].includes(selectedNode.config.action ?? 'query') && (
                    <div>
                      <label className="text-xs text-muted-foreground">Record ID</label>
                      <Input
                        value={selectedNode.config.record_id ?? ''}
                        onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, record_id: e.target.value } })}
                        placeholder="00QBg00000Ig0quMAB or {{steps.0.id}}"
                        className="mt-1 h-8 text-xs font-mono"
                      />
                    </div>
                  )}
                  {/* Data JSON — shown for create / update */}
                  {['create', 'update'].includes(selectedNode.config.action ?? 'query') && (
                    <div>
                      <label className="text-xs text-muted-foreground">Field Data (JSON)</label>
                      <textarea
                        value={selectedNode.config.data ?? '{}'}
                        onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, data: e.target.value } })}
                        placeholder='{"Status": "Working", "Rating": "Hot"}'
                        className="mt-1 w-full min-h-16 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono"
                      />
                      <p className="text-[10px] text-muted-foreground mt-0.5">Supports {'{{steps.N.output}}'} for dynamic values.</p>
                    </div>
                  )}
                  {/* update_batch hint */}
                  {selectedNode.config.action === 'update_batch' && (
                    <p className="text-[10px] text-muted-foreground bg-muted rounded p-2">
                      Reads the previous step&apos;s output (a JSON array with <code className="text-xs">id</code> and <code className="text-xs">score</code> fields).
                      Sets <strong>Status=Working</strong> for Hot+Warm leads, and <strong>Rating=Hot</strong> for Hot leads.
                    </p>
                  )}
                </>
              )}
              {selectedNode.type === 'code' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Code (JS, return output)</label>
                    <textarea
                      value={selectedNode.config.code ?? 'return input;'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, code: e.target.value } })}
                      className="mt-1 w-full min-h-24 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono"
                      placeholder="return input;"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Timeout (sec)</label>
                    <Input
                      type="number"
                      value={selectedNode.config.timeout ?? '30'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, timeout: e.target.value } })}
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                </>
              )}
              {selectedNode.type === 'set' && (
                <div>
                  <label className="text-xs text-muted-foreground">Fields (JSON key→expression)</label>
                  <textarea
                    value={selectedNode.config.fields ?? '{}'}
                    onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, fields: e.target.value } })}
                    className="mt-1 w-full min-h-16 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono"
                    placeholder='{"key": "{{steps.0.output}}"}'
                  />
                  <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, fields: (selectedNode.config.fields ?? '') + v } })} />
                </div>
              )}
              {selectedNode.type === 'wait' && (
                <div>
                  <label className="text-xs text-muted-foreground">Duration (ms)</label>
                  <Input
                    type="number"
                    value={selectedNode.config.duration_ms ?? '1000'}
                    onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, duration_ms: e.target.value } })}
                    className="mt-1 h-8 text-xs"
                    placeholder="1000"
                  />
                </div>
              )}
              {selectedNode.type === 'switch' && (
                <SwitchConfig
                  key={selectedNode.id}
                  cfg={selectedNode.config}
                  nodeId={selectedNode.id}
                  onUpdate={updateNode}
                />
              )}
              {selectedNode.type === 'merge' && (
                <div className="space-y-2">
                  <div>
                    <label className="text-xs text-muted-foreground">Mode</label>
                    <Select
                      value={selectedNode.config.mode ?? 'append'}
                      onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, mode: v } })}
                    >
                      <SelectTrigger className="h-8 text-xs mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="append">Append (arrays)</SelectItem>
                        <SelectItem value="merge">Merge (objects)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Input A</label>
                    <Input
                      ref={mergeInputARef}
                      value={selectedNode.config.input_a ?? '{{steps.0.output}}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input_a: e.target.value } })}
                      className="mt-1 h-8 text-xs font-mono"
                    />
                    <VarPicker
                      currentStepId={selectedNode.id}
                      steps={nodes}
                      onSelect={(v) => {
                        const el = mergeInputARef.current;
                        const cur = selectedNode.config.input_a ?? '';
                        if (el && typeof el.selectionStart === 'number') {
                          const start = el.selectionStart;
                          const end = el.selectionEnd ?? start;
                          const next = cur.slice(0, start) + v + cur.slice(end);
                          updateNode(selectedNode.id, { config: { ...selectedNode.config, input_a: next } });
                          requestAnimationFrame(() => { el.focus(); const pos = start + v.length; el.setSelectionRange(pos, pos); });
                        } else {
                          updateNode(selectedNode.id, { config: { ...selectedNode.config, input_a: cur + v } });
                        }
                      }}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Input B</label>
                    <Input
                      ref={mergeInputBRef}
                      value={selectedNode.config.input_b ?? '{{steps.1.output}}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input_b: e.target.value } })}
                      className="mt-1 h-8 text-xs font-mono"
                    />
                    <VarPicker
                      currentStepId={selectedNode.id}
                      steps={nodes}
                      onSelect={(v) => {
                        const el = mergeInputBRef.current;
                        const cur = selectedNode.config.input_b ?? '';
                        if (el && typeof el.selectionStart === 'number') {
                          const start = el.selectionStart;
                          const end = el.selectionEnd ?? start;
                          const next = cur.slice(0, start) + v + cur.slice(end);
                          updateNode(selectedNode.id, { config: { ...selectedNode.config, input_b: next } });
                          requestAnimationFrame(() => { el.focus(); const pos = start + v.length; el.setSelectionRange(pos, pos); });
                        } else {
                          updateNode(selectedNode.id, { config: { ...selectedNode.config, input_b: cur + v } });
                        }
                      }}
                    />
                  </div>
                </div>
              )}
              {selectedNode.type === 'send_email' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">To</label>
                    <Input
                      value={selectedNode.config.to ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, to: e.target.value } })}
                      className="mt-1 h-8 text-xs"
                      placeholder="user@example.com"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Subject</label>
                    <Input
                      value={selectedNode.config.subject ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, subject: e.target.value } })}
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Body</label>
                    <textarea
                      ref={sendEmailBodyRef}
                      value={selectedNode.config.body ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, body: e.target.value } })}
                      className="mt-1 w-full min-h-16 rounded border border-input bg-background px-2 py-1.5 text-xs"
                    />
                    <VarPicker
                      currentStepId={selectedNode.id}
                      steps={nodes}
                      onSelect={(v) => {
                        const el = sendEmailBodyRef.current;
                        const cur = selectedNode.config.body ?? '';
                        if (el && typeof el.selectionStart === 'number') {
                          const start = el.selectionStart;
                          const end = el.selectionEnd ?? start;
                          const next = cur.slice(0, start) + v + cur.slice(end);
                          updateNode(selectedNode.id, { config: { ...selectedNode.config, body: next } });
                          requestAnimationFrame(() => { el.focus(); const pos = start + v.length; el.setSelectionRange(pos, pos); });
                        } else {
                          updateNode(selectedNode.id, { config: { ...selectedNode.config, body: cur + v } });
                        }
                      }}
                    />
                  </div>
                </>
              )}
              {selectedNode.type === 'send_slack' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Channel</label>
                    <Input
                      value={selectedNode.config.channel ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, channel: e.target.value } })}
                      className="mt-1 h-8 text-xs"
                      placeholder="#general"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Message</label>
                    <textarea
                      ref={sendSlackMessageRef}
                      value={selectedNode.config.message ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, message: e.target.value } })}
                      className="mt-1 w-full min-h-16 rounded border border-input bg-background px-2 py-1.5 text-xs"
                    />
                    <VarPicker
                      currentStepId={selectedNode.id}
                      steps={nodes}
                      onSelect={(v) => {
                        const el = sendSlackMessageRef.current;
                        const cur = selectedNode.config.message ?? '';
                        if (el && typeof el.selectionStart === 'number') {
                          const start = el.selectionStart;
                          const end = el.selectionEnd ?? start;
                          const next = cur.slice(0, start) + v + cur.slice(end);
                          updateNode(selectedNode.id, { config: { ...selectedNode.config, message: next } });
                          requestAnimationFrame(() => { el.focus(); const pos = start + v.length; el.setSelectionRange(pos, pos); });
                        } else {
                          updateNode(selectedNode.id, { config: { ...selectedNode.config, message: cur + v } });
                        }
                      }}
                    />
                  </div>
                </>
              )}
              {selectedNode.type === 'connector_action' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Connector instance</label>
                    {loadingConnectors ? (
                      <p className="text-xs text-muted-foreground mt-1">Loading…</p>
                    ) : (
                      <Select
                        value={selectedNode.config.instance_id ?? '__none__'}
                        onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, instance_id: v && v !== '__none__' ? v : '', action_id: '' } })}
                      >
                        <SelectTrigger className="h-8 text-xs mt-1"><SelectValue placeholder="Select instance…" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">Select instance…</SelectItem>
                          {connectorInstances.filter((i) => i.isActive).map((i) => (
                            <SelectItem key={i.id} value={i.id}>{i.name} ({i.connectorName ?? i.connectorId})</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                  {selectedNode.config.instance_id && connectorDefDetail && (
                    <div>
                      <label className="text-xs text-muted-foreground">Action</label>
                      <Select
                        value={selectedNode.config.action_id ?? '__none__'}
                        onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, action_id: v && v !== '__none__' ? v : '' } })}
                      >
                        <SelectTrigger className="h-8 text-xs mt-1"><SelectValue placeholder="Select action…" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">Select action…</SelectItem>
                          {connectorDefDetail.actions.map((a) => (
                            <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  <div>
                    <label className="text-xs text-muted-foreground">Inputs (JSON)</label>
                    <textarea
                      ref={connectorInputsRef}
                      value={selectedNode.config.inputs ?? '{}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, inputs: e.target.value } })}
                      className="mt-1 w-full min-h-20 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono"
                      placeholder='{"jql": "order by updated DESC", "maxResults": 20}'
                    />
                    <VarPicker
                      currentStepId={selectedNode.id}
                      steps={nodes}
                      onSelect={(v) => {
                        const el = connectorInputsRef.current;
                        const cur = selectedNode.config.inputs ?? '{}';
                        if (el && typeof el.selectionStart === 'number') {
                          const start = el.selectionStart;
                          const end = el.selectionEnd ?? start;
                          const next = cur.slice(0, start) + v + cur.slice(end);
                          updateNode(selectedNode.id, { config: { ...selectedNode.config, inputs: next } });
                          requestAnimationFrame(() => {
                            el.focus();
                            const pos = start + v.length;
                            el.setSelectionRange(pos, pos);
                          });
                        } else {
                          updateNode(selectedNode.id, { config: { ...selectedNode.config, inputs: cur + v } });
                        }
                      }}
                    />
                    <p className="text-[10px] text-muted-foreground mt-0.5">Use {"{{input}}"} or {"{{steps.N.output}}"} for variable values.</p>
                  </div>
                </>
              )}
              {selectedNode.type === 'sort' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Array expression</label>
                    <Input
                      value={selectedNode.config.array_expression ?? '{{steps.0.output}}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, array_expression: e.target.value } })}
                      className="mt-1 h-8 text-xs font-mono"
                      placeholder="{{steps.0.output}}"
                    />
                    <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, array_expression: (selectedNode.config.array_expression ?? '') + v } })} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Path (if input is object)</label>
                    <Input
                      value={selectedNode.config.path ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, path: e.target.value } })}
                      className="mt-1 h-8 text-xs"
                      placeholder="arr, items — leave empty if input is array"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Sort by field</label>
                    <Input
                      value={selectedNode.config.field ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, field: e.target.value } })}
                      className="mt-1 h-8 text-xs"
                      placeholder="name, date, id"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Direction</label>
                    <Select
                      value={selectedNode.config.direction ?? 'asc'}
                      onValueChange={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, direction: v } })}
                    >
                      <SelectTrigger className="h-8 text-xs mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="asc">Ascending</SelectItem>
                        <SelectItem value="desc">Descending</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <p className="text-[10px] text-muted-foreground">Sorts array of objects by field. Empty field = string sort.</p>
                </>
              )}
              {selectedNode.type === 'rename_keys' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Input</label>
                    <Input
                      value={selectedNode.config.input ?? '{{steps.0.output}}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: e.target.value } })}
                      className="mt-1 h-8 text-xs font-mono"
                      placeholder="{{steps.0.output}}"
                    />
                    <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: (selectedNode.config.input ?? '') + v } })} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Mappings (JSON old_key → new_key)</label>
                    <textarea
                      value={selectedNode.config.mappings ?? '{}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, mappings: e.target.value } })}
                      className="mt-1 w-full min-h-16 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono"
                      placeholder='{"oldName": "newName", "id": "identifier"}'
                    />
                  </div>
                  <p className="text-[10px] text-muted-foreground">Renames object keys. For arrays, maps each item.</p>
                </>
              )}
              {selectedNode.type === 'remove_duplicates' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Input</label>
                    <Input
                      value={selectedNode.config.input ?? '{{steps.0.output}}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: e.target.value } })}
                      className="mt-1 h-8 text-xs font-mono"
                      placeholder="{{steps.0.output}}"
                    />
                    <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: (selectedNode.config.input ?? '') + v } })} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Path (if input is object)</label>
                    <Input
                      value={selectedNode.config.path ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, path: e.target.value } })}
                      className="mt-1 h-8 text-xs"
                      placeholder="arr, items — leave empty if input is array"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Key field</label>
                    <Input
                      value={selectedNode.config.key_field ?? 'id'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, key_field: e.target.value } })}
                      className="mt-1 h-8 text-xs"
                      placeholder="id"
                    />
                  </div>
                  <p className="text-[10px] text-muted-foreground">Removes duplicates from array by key. Keeps first occurrence.</p>
                </>
              )}
              {selectedNode.type === 'aggregate' && (
                <>
                  <div>
                    <label className="text-xs text-muted-foreground">Input (array)</label>
                    <Input
                      value={selectedNode.config.input ?? '{{steps.0.output}}'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: e.target.value } })}
                      className="mt-1 h-8 text-xs font-mono"
                      placeholder="{{steps.0.output}}"
                    />
                    <VarPicker currentStepId={selectedNode.id} steps={nodes} onSelect={(v) => updateNode(selectedNode.id, { config: { ...selectedNode.config, input: (selectedNode.config.input ?? '') + v } })} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Path (if input is object)</label>
                    <Input
                      value={selectedNode.config.path ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, path: e.target.value } })}
                      className="mt-1 h-8 text-xs"
                      placeholder="items — leave empty if input is array"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Group by field</label>
                    <Input
                      value={selectedNode.config.group_by ?? ''}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, group_by: e.target.value } })}
                      className="mt-1 h-8 text-xs"
                      placeholder="category, status"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Aggregations (JSON array)</label>
                    <textarea
                      value={selectedNode.config.aggregations ?? '[]'}
                      onChange={(e) => updateNode(selectedNode.id, { config: { ...selectedNode.config, aggregations: e.target.value } })}
                      className="mt-1 w-full min-h-16 rounded border border-input bg-background px-2 py-1.5 text-xs font-mono"
                      placeholder='[{"op": "count", "as": "total"}, {"op": "sum", "field": "amount", "as": "sum_amount"}]'
                    />
                  </div>
                  <p className="text-[10px] text-muted-foreground">ops: count, sum, avg. field required for sum/avg. as = output key.</p>
                </>
              )}
            </div>
          ) : (
            <div className="p-6 text-center text-sm text-muted-foreground">
              Select a node to configure
            </div>
          )}

          {runResults !== null && (
            <div className="border-t border-border/60">
              {/* Run log header */}
              <div className="px-3 py-2 flex items-center justify-between border-b border-border/40 bg-muted/20">
                <p className="text-xs font-medium flex items-center gap-1.5">
                  Run log
                  {running && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
                </p>
                <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                    {runResults.filter((r) => r.status === 'ran').length} ran
                  </span>
                  <span>·</span>
                  <span>{runResults.filter((r) => r.status === 'skipped').length} skipped</span>
                  {runResults.some((r) => r.status === 'running' || r.status === 'pending') && (
                    <>
                      <span>·</span>
                      <span className="text-blue-500 font-medium flex items-center gap-1">
                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                        {runResults.filter((r) => r.status === 'running').length} running
                      </span>
                    </>
                  )}
                </div>
              </div>
              {/* Step rows */}
              <div className="px-2 py-1.5 space-y-px overflow-y-auto max-h-[420px] [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-border/60 [&::-webkit-scrollbar-thumb]:rounded-full">
                {/* Trigger row */}
                {(() => {
                  const isOpen = expandedLogId === '__trigger__';
                  return (
                    <div>
                      <button
                        type="button"
                        onClick={() => setExpandedLogId(isOpen ? null : '__trigger__')}
                        className="w-full flex items-center gap-2 px-1.5 py-1.5 rounded hover:bg-muted/40 transition-colors text-left"
                      >
                        <div className="h-4 w-4 rounded-full bg-emerald-500/20 flex items-center justify-center shrink-0">
                          <Play className="h-2 w-2 text-emerald-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] font-medium leading-tight">Trigger</p>
                          <p className="text-[10px] text-muted-foreground truncate">{lastRunInput || '(no input)'}</p>
                        </div>
                        <span className="text-[9px] text-emerald-600 shrink-0">ran</span>
                        <span className="text-[9px] text-muted-foreground shrink-0">{isOpen ? '▲' : '▼'}</span>
                      </button>
                      {isOpen && (
                        <div className="ml-6 mr-1 mb-1 rounded-md bg-muted/30 border border-border/40 divide-y divide-border/30 text-[10px]">
                          <div className="px-2 py-1.5">
                            <p className="text-muted-foreground font-medium mb-1">Process</p>
                            <p className="text-foreground">Workflow start — receives the trigger input</p>
                          </div>
                          <div className="px-2 py-1.5">
                            <p className="text-muted-foreground font-medium mb-1">Input</p>
                            <pre className="whitespace-pre-wrap break-words bg-muted/60 rounded p-1.5 max-h-24 overflow-auto">{lastRunInput || '(no input)'}</pre>
                          </div>
                          <div className="px-2 py-1.5">
                            <p className="text-muted-foreground font-medium mb-1">Output</p>
                            <pre className="whitespace-pre-wrap break-words bg-muted/60 rounded p-1.5 max-h-24 overflow-auto">{lastRunInput || '(passed through)'}</pre>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
                {/* Per-step rows */}
                {runResults.map((r) => {
                  const isOpen = expandedLogId === r.step_id;
                  const cleanOutput = r.output.replace(/^\(skipped[^)]*\)\s*[-—]*\s*/i, '');
                  const processDesc: Record<string, string> = {
                    search:     'Searched the knowledge base using the query and returned matching documents',
                    transform:  'Sent the input to an LLM and generated a transformed text response',
                    agent:      'Ran an AI agent that processed the input and produced a response',
                    condition:  'Evaluated the condition expression to decide which branch to follow',
                    loop:       'Iterated over each item in the array and ran sub-steps per item',
                    http:       'Made an HTTP request to the configured URL and returned the response',
                    webhook:    'Sent an HTTP request to the webhook URL',
                    salesforce: 'Queried or updated Salesforce records via the API',
                    workflow:   'Ran a nested sub-workflow with the provided input',
                    code:       'Executed JavaScript code in a sandbox and returned the result',
                    set:        'Set fields from expressions and output the resulting object',
                    wait:       'Delayed execution for the specified duration',
                    switch:     'Evaluated rules and output the matching branch',
                    merge:      'Combined two inputs using the configured mode',
                    send_email: 'Sent an email to the specified recipient',
                    send_slack: 'Sent a message to the specified Slack channel',
                    connector_action: 'Ran connector action',
                    sort: 'Sorted the array by the configured field',
                    rename_keys: 'Renamed object keys using the mappings',
                    remove_duplicates: 'Removed duplicate items by key field',
                    aggregate: 'Grouped and aggregated data by field',
                    graphql: 'Executed GraphQL query and returned the response',
                    postgres: 'Executed SQL query or operation on PostgreSQL',
                    redis: 'Performed Redis get/set/delete/keys operation',
                    embeddings: 'Generated embedding vectors for the input text',
                    text_moderation: 'Ran content safety moderation check',
                    edit_fields: 'Applied add/rename/remove field operations',
                    date_time: 'Parsed, formatted, or added duration to date',
                    split_in_batches: 'Split array into batches',
                    function_item: 'Applied expression to each array item',
                    mongodb: 'Executed MongoDB operation',
                  };
                  return (
                    <div key={r.step_id}>
                      <button
                        type="button"
                        onClick={() => r.status === 'ran' || r.status === 'skipped' ? setExpandedLogId(isOpen ? null : r.step_id) : undefined}
                        className={`w-full flex items-center gap-2 px-1.5 py-1.5 rounded transition-colors text-left ${
                          r.status === 'ran' ? 'hover:bg-muted/40' : r.status === 'running' ? 'bg-blue-500/5' : 'opacity-40'
                        }`}
                      >
                        <div className={`h-4 w-4 rounded-full flex items-center justify-center shrink-0 ${
                          r.status === 'ran' ? 'bg-emerald-500/20' : r.status === 'running' ? 'bg-blue-500/20' : 'bg-muted'
                        }`}>
                          {r.status === 'ran'
                            ? <CheckCircle2 className="h-2.5 w-2.5 text-emerald-600" />
                            : r.status === 'running'
                            ? <Loader2 className="h-2.5 w-2.5 text-blue-500 animate-spin" />
                            : r.status === 'pending'
                            ? <div className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40" />
                            : <MinusCircle className="h-2.5 w-2.5 text-muted-foreground" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] font-medium leading-tight truncate">{r.step_label}</p>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {r.status === 'ran' ? (cleanOutput || r.output).slice(0, 60) : r.status === 'running' ? 'executing…' : r.status === 'pending' ? 'waiting…' : '(skipped)'}
                          </p>
                        </div>
                        <span className={`text-[9px] shrink-0 ${
                          r.status === 'ran' ? 'text-emerald-600' : r.status === 'running' ? 'text-blue-500' : 'text-muted-foreground'
                        }`}>
                          {r.status === 'pending' ? '' : r.status}
                        </span>
                        {(r.status === 'ran' || r.status === 'skipped') && <span className="text-[9px] text-muted-foreground shrink-0">{isOpen ? '▲' : '▼'}</span>}
                      </button>
                      {isOpen && (
                        <div className="ml-6 mr-1 mb-1 rounded-md bg-muted/30 border border-border/40 divide-y divide-border/30 text-[10px]">
                          <div className="px-2 py-1.5">
                            <p className="text-muted-foreground font-medium mb-1">Process</p>
                            <p className="text-foreground">{processDesc[r.step_type] ?? r.step_type}</p>
                          </div>
                          <div className="px-2 py-1.5">
                            <p className="text-muted-foreground font-medium mb-1">Input</p>
                            <pre className="whitespace-pre-wrap break-words bg-muted/60 rounded p-1.5 max-h-24 overflow-auto">
                              {r.input || '(none)'}
                            </pre>
                          </div>
                          <div className="px-2 py-1.5">
                            <p className="text-muted-foreground font-medium mb-1">Output</p>
                            <pre className="whitespace-pre-wrap break-words bg-muted/60 rounded p-1.5 max-h-24 overflow-auto">
                              {r.status === 'ran' ? (cleanOutput || r.output) : '(skipped — condition not met)'}
                            </pre>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {/* Final output or run error */}
              {runOutput && (
                <div className="mx-2 mb-2 mt-1">
                  <details open={runOutput.startsWith('Run failed')}>
                    <summary className="text-[10px] cursor-pointer select-none px-1.5 py-1 flex items-center gap-1.5">
                      {runOutput.startsWith('Run failed')
                        ? <span className="text-destructive font-medium">Run error ▾</span>
                        : <span className="text-muted-foreground hover:text-foreground">Final output ▾</span>}
                    </summary>
                    <pre className={`text-[10px] rounded p-2 mt-1 overflow-auto max-h-40 whitespace-pre-wrap break-words ${runOutput.startsWith('Run failed') ? 'bg-destructive/10 text-destructive' : 'bg-muted/50'}`}>
                      {runOutput}
                    </pre>
                  </details>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Schedule dialog */}
      <Dialog open={scheduleDialogOpen} onOpenChange={setScheduleDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Schedule: {workflowName || 'Workflow'}</DialogTitle>
          </DialogHeader>
          <Tabs defaultValue="manual" className="w-full">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="manual">Manual</TabsTrigger>
              <TabsTrigger value="cron">Cron</TabsTrigger>
              <TabsTrigger value="webhook">Webhook</TabsTrigger>
            </TabsList>
            <TabsContent value="manual" className="pt-3">
              <p className="text-sm text-muted-foreground">
                Use the <strong>Run</strong> button above to run this workflow manually. Optional trigger input can be provided in the run modal.
              </p>
            </TabsContent>
            <TabsContent value="cron" className="pt-3 space-y-4">
              {schedulesLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading…
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    {schedules.filter((s) => s.triggerType === 'cron').map((s) => (
                      <div key={s.id} className="flex items-center justify-between rounded-lg border border-border/60 p-2 text-sm">
                        <span className="font-mono text-xs">{s.cronExpr}</span>
                        <span className="text-muted-foreground text-xs">{s.nextRunAt ? `Next: ${new Date(s.nextRunAt).toLocaleString()}` : ''}</span>
                        <Button variant="ghost" size="sm" className="h-7 text-destructive" onClick={() => handleDeleteSchedule(s.id)}>Remove</Button>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-border/60">
                    <Select value={cronPreset} onValueChange={setCronPreset}>
                      <SelectTrigger className="w-[160px] h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="hourly">Every hour</SelectItem>
                        <SelectItem value="daily">Every day at 9:00</SelectItem>
                        <SelectItem value="weekly">Every Monday 9:00</SelectItem>
                        <SelectItem value="custom">Custom expression</SelectItem>
                      </SelectContent>
                    </Select>
                    {cronPreset === 'custom' && (
                      <Input
                        placeholder="0 9 * * *"
                        value={cronCustom}
                        onChange={(e) => setCronCustom(e.target.value)}
                        className="h-9 w-36 font-mono text-xs"
                      />
                    )}
                    <Input
                      placeholder="UTC"
                      value={cronTimezone}
                      onChange={(e) => setCronTimezone(e.target.value)}
                      className="h-9 w-24"
                    />
                    <Button size="sm" onClick={handleAddCronSchedule} disabled={addCronLoading}>
                      {addCronLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Add schedule
                    </Button>
                  </div>
                </>
              )}
            </TabsContent>
            <TabsContent value="webhook" className="pt-3 space-y-4">
              {schedulesLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading…
                </div>
              ) : (
                <>
                  {newWebhookToken && (
                    <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
                      <p className="font-medium text-amber-700 dark:text-amber-400">Save this token — it won’t be shown again.</p>
                      <code className="mt-1 block break-all text-xs font-mono">{newWebhookToken}</code>
                      <Button size="sm" variant="outline" className="mt-2 h-8" onClick={() => { navigator.clipboard.writeText(newWebhookToken); setNewWebhookToken(null); }}>
                        <Copy className="h-3 w-3 mr-1" /> Copy & dismiss
                      </Button>
                    </div>
                  )}
                  <div className="space-y-2">
                    {schedules.filter((s) => s.triggerType === 'webhook').map((s) => (
                      <div key={s.id} className="rounded-lg border border-border/60 p-3 text-sm space-y-2">
                        <p className="text-muted-foreground text-xs">Webhook URL (POST with optional body {`{ "input": "..." }`})</p>
                        <div className="flex items-center gap-2">
                          <Input readOnly value={s.webhookUrl || ''} className="font-mono text-xs flex-1" />
                          <Button variant="outline" size="sm" className="shrink-0 h-8" onClick={() => s.webhookUrl && navigator.clipboard.writeText(s.webhookUrl)}>
                            <Copy className="h-3 w-3" />
                          </Button>
                          <Button variant="outline" size="sm" className="shrink-0 h-8" onClick={() => handleRegenerateWebhook(s.id)}>
                            Regenerate
                          </Button>
                          <Button variant="ghost" size="sm" className="shrink-0 h-8 text-destructive" onClick={() => handleDeleteSchedule(s.id)}>Remove</Button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <Button size="sm" onClick={handleAddWebhookSchedule} disabled={addWebhookLoading}>
                    {addWebhookLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Add webhook
                  </Button>
                </>
              )}
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      {/* Run input modal */}
      {runModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-background border border-border rounded-lg shadow-lg w-full max-w-md p-6">
            <h2 className="text-base font-semibold mb-1">Run: {workflowName}</h2>
            <p className="text-sm text-muted-foreground mb-4">
              Provide an optional input value. Use{' '}
              <code className="text-xs bg-muted px-1 rounded">{'{{input}}'}</code>{' '}
              in your steps to reference it.
            </p>
            <label className="text-sm font-medium">
              Trigger Input <span className="text-muted-foreground font-normal">(optional)</span>
            </label>
            <Input
              className="mt-1"
              placeholder="Enter trigger input..."
              value={runTriggerInput}
              onChange={(e) => setRunTriggerInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleRunConfirm()}
              autoFocus
            />
            <div className="flex justify-end gap-2 mt-4">
              <Button variant="outline" onClick={() => setRunModalOpen(false)}>
                Close
              </Button>
              <Button onClick={handleRunConfirm} className="gap-1.5">
                <Play className="h-4 w-4" /> Run
              </Button>
            </div>
          </div>
        </div>
      )}
        </div>
      </CanvasRoot>
    );
  };
  return View();
}
