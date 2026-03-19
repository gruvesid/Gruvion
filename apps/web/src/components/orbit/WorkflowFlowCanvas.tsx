'use client';

import { useCallback, useEffect, useRef } from 'react';
import {
  ReactFlow,
  Node,
  Edge,
  Background,
  BackgroundVariant,
  useNodesState,
  useEdgesState,
  addEdge,
  Connection,
  ConnectionMode,
  NodeTypes,
  Handle,
  Position,
  Panel,
  EdgeProps,
  getSmoothStepPath,
  BaseEdge,
  EdgeLabelRenderer,
  EdgeTypes,
  useReactFlow,
  ReactFlowProvider,
  MiniMap,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  Search,
  Sparkles,
  Bot,
  Webhook,
  Globe,
  Cloud,
  Zap,
  Play,
  GripVertical,
  X,
  IterationCw,
  GitBranch,
  GitMerge,
  Plus,
  Minus,
  Maximize2,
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
import { Badge } from '@/components/ui/badge';

export type StepType =
  | 'search'
  | 'transform'
  | 'agent'
  | 'webhook'
  | 'http'
  | 'salesforce'
  | 'condition'
  | 'loop'
  | 'workflow'
  | 'code'
  | 'set'
  | 'wait'
  | 'switch'
  | 'merge'
  | 'send_email'
  | 'send_slack'
  | 'sort'
  | 'rename_keys'
  | 'remove_duplicates'
  | 'aggregate'
  | 'graphql'
  | 'postgres'
  | 'redis'
  | 'embeddings'
  | 'text_moderation'
  | 'edit_fields'
  | 'date_time'
  | 'split_in_batches'
  | 'function_item'
  | 'mongodb'
  | 'connector_action';

export interface WorkflowStepData {
  type: StepType;
  label: string;
  config: Record<string, string>;
}

const STEP_META: Record<StepType, { label: string; icon: typeof Search; color: string; bg: string }> = {
  search:     { label: 'Knowledge Search',    icon: Search,       color: 'text-blue-500',    bg: 'bg-blue-500' },
  transform:  { label: 'LLM Transform',       icon: Sparkles,     color: 'text-violet-500',  bg: 'bg-violet-500' },
  agent:      { label: 'Agent Step',          icon: Bot,          color: 'text-emerald-500', bg: 'bg-emerald-500' },
  condition:  { label: 'Condition (if/else)', icon: Zap,          color: 'text-orange-500',  bg: 'bg-orange-500' },
  loop:       { label: 'Loop (for each)',     icon: IterationCw,  color: 'text-pink-500',    bg: 'bg-pink-500' },
  workflow:   { label: 'Run workflow',        icon: GitBranch,    color: 'text-indigo-500',  bg: 'bg-indigo-500' },
  webhook:    { label: 'Webhook',             icon: Webhook,      color: 'text-amber-500',   bg: 'bg-amber-500' },
  http:       { label: 'HTTP Request',        icon: Globe,        color: 'text-sky-500',     bg: 'bg-sky-500' },
  salesforce: { label: 'Salesforce',          icon: Cloud,        color: 'text-cyan-500',    bg: 'bg-cyan-500' },
  code:       { label: 'Code',                icon: Code,         color: 'text-slate-600',   bg: 'bg-slate-600' },
  set:        { label: 'Set',                 icon: Variable,     color: 'text-indigo-500',  bg: 'bg-indigo-500' },
  wait:       { label: 'Wait',                icon: Timer,        color: 'text-slate-400',   bg: 'bg-slate-400' },
  switch:     { label: 'Switch',              icon: GitMerge,     color: 'text-amber-600',   bg: 'bg-amber-600' },
  merge:      { label: 'Merge',               icon: Combine,      color: 'text-slate-500',   bg: 'bg-slate-500' },
  send_email: { label: 'Send Email',          icon: Mail,         color: 'text-blue-600',    bg: 'bg-blue-600' },
  send_slack: { label: 'Send Slack',          icon: MessageCircle, color: 'text-purple-500', bg: 'bg-purple-500' },
  sort:            { label: 'Sort',           icon: ArrowUpDown,  color: 'text-teal-600',   bg: 'bg-teal-500' },
  rename_keys:     { label: 'Rename Keys',    icon: KeyRound,     color: 'text-cyan-600',   bg: 'bg-cyan-500' },
  remove_duplicates: { label: 'Remove Duplicates', icon: Layers,  color: 'text-rose-600',   bg: 'bg-rose-500' },
  aggregate:       { label: 'Aggregate',      icon: Calculator,   color: 'text-orange-600', bg: 'bg-orange-500' },
  graphql:         { label: 'GraphQL',        icon: Globe,        color: 'text-pink-600',   bg: 'bg-pink-500' },
  postgres:        { label: 'PostgreSQL',     icon: Database,     color: 'text-blue-700',   bg: 'bg-blue-700' },
  redis:           { label: 'Redis',          icon: Box,          color: 'text-red-600',    bg: 'bg-red-500' },
  embeddings:      { label: 'Embeddings',     icon: Sparkles,     color: 'text-violet-600', bg: 'bg-violet-500' },
  text_moderation: { label: 'Text Moderation', icon: Shield,      color: 'text-amber-600',  bg: 'bg-amber-500' },
  edit_fields:     { label: 'Edit Fields',    icon: Variable,    color: 'text-indigo-600', bg: 'bg-indigo-500' },
  date_time:       { label: 'Date & Time',    icon: Timer,       color: 'text-cyan-600',   bg: 'bg-cyan-500' },
  split_in_batches:{ label: 'Split In Batches', icon: Layers,    color: 'text-rose-600',   bg: 'bg-rose-500' },
  function_item:   { label: 'Function Item',  icon: Calculator,  color: 'text-orange-600', bg: 'bg-orange-500' },
  mongodb:         { label: 'MongoDB',        icon: Database,    color: 'text-green-600',  bg: 'bg-green-500' },
  connector_action:{ label: 'Connector',      icon: Plug,        color: 'text-fuchsia-600', bg: 'bg-fuchsia-500' },
};

// ---------- Compact Step Node ----------

function StepNode({
  id,
  data,
  selected,
}: {
  id: string;
  data: WorkflowStepData & { onRemove?: (id: string) => void };
  selected?: boolean;
}) {
  const meta = STEP_META[data.type] ?? STEP_META.search;
  const Icon = meta.icon;
  const isCondition = data.type === 'condition';
  const isSwitch = data.type === 'switch';
  const isMerge = data.type === 'merge';

  return (
    <div
      className={`rounded-md border bg-card shadow-sm transition-all select-none cursor-default ${
        selected
          ? 'ring-2 ring-primary border-primary shadow-md'
          : 'border-border/70 hover:border-primary/60 hover:shadow'
      }`}
      style={{ minWidth: 180, maxWidth: 240 }}
    >
      {/* Target handle(s) — top: single center, or merge has two (a, b) */}
      {isMerge ? (
        <div className="relative pt-2 pb-0">
          <Handle type="target" position={Position.Top} id="a" style={{ left: '30%' }} className="!w-3.5 !h-3.5 !bg-primary/80 hover:!bg-primary !border-2 !border-background !rounded-full" />
          <Handle type="target" position={Position.Top} id="b" style={{ left: '70%' }} className="!w-3.5 !h-3.5 !bg-primary/80 hover:!bg-primary !border-2 !border-background !rounded-full" />
        </div>
      ) : (
        <Handle
          type="target"
          position={Position.Top}
          className="!w-3.5 !h-3.5 !bg-primary/80 hover:!bg-primary !border-2 !border-background !rounded-full"
        />
      )}

      {/* Header row */}
      <div className="flex items-center gap-2 px-3 pt-2.5 pb-1.5">
        <GripVertical className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0 cursor-grab active:cursor-grabbing" />
        <div className={`h-7 w-7 rounded-md flex items-center justify-center shrink-0 ${meta.bg} text-white`}>
          <Icon className="h-3.5 w-3.5" />
        </div>
        <span className="text-[13px] font-semibold truncate flex-1 leading-tight">{data.label}</span>
        {data.onRemove && (
          <button
            onClick={(e) => { e.stopPropagation(); data.onRemove?.(id); }}
            className="text-muted-foreground/50 hover:text-destructive shrink-0 transition-colors"
            aria-label="Remove node"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Type badge */}
      <div className="px-3 pb-2">
        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 font-normal">{data.type}</Badge>
      </div>

      {/* Source handles — bottom */}
      {isCondition ? (
        /* Condition: two labelled branch handles */
        <div className="relative border-t border-border/40 pt-1 pb-4">
          <div className="flex justify-around px-4">
            <span className="text-[9px] text-emerald-600 font-medium">True</span>
            <span className="text-[9px] text-red-600 font-medium">False</span>
          </div>
          <Handle type="source" position={Position.Bottom} id="true" style={{ left: '30%' }} className="!w-3 !h-3 !bg-emerald-500 !border-2 !border-background !rounded-full" />
          <Handle type="source" position={Position.Bottom} id="false" style={{ left: '70%' }} className="!w-3 !h-3 !bg-red-500 !border-2 !border-background !rounded-full" />
        </div>
      ) : isSwitch ? (
        /* Switch: dynamic outputs based on configured rules + default */
        (() => {
          const cfg = (data as any).config || {};
          const ruleCount = Math.max(
            1,
            Object.keys(cfg).filter((k: string) => /^rule\d+_expression$/.test(k)).length
          );
          const total = ruleCount + 1; // numbered + default slot
          return (
            <div className="relative border-t border-border/40 pt-1 pb-4">
              <div className="flex justify-around px-2">
                {Array.from({ length: ruleCount }, (_, i) => (
                  <span key={i + 1} className="text-[9px] text-amber-600 font-medium">{i + 1}</span>
                ))}
                <span className="text-[9px] text-muted-foreground font-medium">def</span>
              </div>
              {Array.from({ length: ruleCount }, (_, i) => (
                <Handle
                  key={i + 1}
                  type="source"
                  position={Position.Bottom}
                  id={String(i + 1)}
                  style={{ left: `${((i + 1) / (total + 1)) * 100}%` }}
                  className="!w-3 !h-3 !bg-amber-500 !border-2 !border-background !rounded-full"
                />
              ))}
              <Handle
                type="source"
                position={Position.Bottom}
                id="default"
                style={{ left: `${(total / (total + 1)) * 100}%` }}
                className="!w-3 !h-3 !bg-slate-500 !border-2 !border-background !rounded-full"
              />
            </div>
          );
        })()
      ) : (
        <Handle
          type="source"
          position={Position.Bottom}
          className="!w-3 !h-3 !bg-primary/80 hover:!bg-primary !border-2 !border-background !rounded-full"
        />
      )}
    </div>
  );
}

// ---------- Compact Trigger Node ----------

function TriggerNode({ selected }: { selected?: boolean }) {
  return (
    <div
      className={`rounded-md bg-card border-2 shadow-sm select-none cursor-default transition-all ${
        selected ? 'border-emerald-500 ring-2 ring-emerald-500/30 shadow-md' : 'border-emerald-500/60'
      }`}
      style={{ minWidth: 110 }}
    >
      <div className="flex items-center gap-2 px-2.5 py-2">
        <div className="h-5 w-5 rounded-full bg-emerald-500/20 flex items-center justify-center border border-emerald-500/60 shrink-0">
          <Play className="h-2.5 w-2.5 text-emerald-600" />
        </div>
        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Trigger</span>
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        className="!w-3 !h-3 !bg-emerald-500 !border-2 !border-background !rounded-full"
      />
    </div>
  );
}

// ---------- Deletable Edge (X button when selected) ----------

function DeletableEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  data,
}: EdgeProps) {
  const { setEdges } = useReactFlow();

  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const handleDelete = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      setEdges((eds) => eds.filter((edge) => edge.id !== id));
    },
    [id, setEdges]
  );

  const runStatus = (data as Record<string, unknown> | undefined)?.runStatus as
    | 'active'
    | 'inactive'
    | undefined;

  // Derive edge appearance from run status:
  //   active   → bright green solid line (path was taken)
  //   inactive → muted dashed line (path exists but was skipped)
  //   none     → soft white line at 40% opacity (white in dark mode, dark in light mode)
  const strokeColor =
    runStatus === 'active'   ? '#22c55e' :
    runStatus === 'inactive' ? 'hsl(var(--muted-foreground))' :
    selected                 ? 'hsl(var(--primary))' :
                               'hsl(var(--foreground))';
  const strokeOpacity =
    runStatus === 'inactive'             ? 0.5 :
    !runStatus && !selected              ? 0.4 :
                                          1;
  const strokeDash  = runStatus === 'inactive' ? '6 5' : undefined;
  const strokeWidth = runStatus === 'active' ? 2.5 : selected ? 2 : 1.5;

  return (
    <>
      <BaseEdge
        path={edgePath}
        style={{
          strokeWidth,
          stroke: strokeColor,
          opacity: strokeOpacity,
          strokeDasharray: strokeDash,
          transition: 'stroke 0.2s, stroke-width 0.2s, opacity 0.2s, stroke-dasharray 0.2s',
        }}
      />
      {selected && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'all',
              zIndex: 20,
            }}
            className="nodrag nopan"
          >
            <button
              onClick={handleDelete}
              className="h-4 w-4 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center hover:opacity-80 shadow border border-background"
              title="Remove connection (or press Delete)"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

// ---------- Node / Edge type registrations ----------

const nodeTypes: NodeTypes = {
  step: StepNode as any,
  trigger: TriggerNode as any,
};

const edgeTypes: EdgeTypes = {
  deletable: DeletableEdge as any,
};

// ---------- Constants ----------

const TRIGGER_ID = 'trigger';
const NODE_H = 80;   // approx height of a step node
const GAP = 56;      // vertical gap between nodes

// ---------- Custom zoom controls (replaces broken ReactFlow default Controls) ----------

function CustomControls() {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const btnClass =
    'flex items-center justify-center w-7 h-7 rounded border border-border/60 bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shadow-sm';
  return (
    <Panel position="bottom-right" className="flex flex-col gap-1 mb-8 mr-2">
      <button onClick={() => zoomIn({ duration: 200 })} className={btnClass} title="Zoom in">
        <Plus className="h-3.5 w-3.5" />
      </button>
      <button onClick={() => zoomOut({ duration: 200 })} className={btnClass} title="Zoom out">
        <Minus className="h-3.5 w-3.5" />
      </button>
      <button
        onClick={() => fitView({ padding: 0.35, duration: 300 })}
        className={btnClass}
        title="Fit view"
      >
        <Maximize2 className="h-3.5 w-3.5" />
      </button>
    </Panel>
  );
}

// ---------- Main canvas component (inner, needs ReactFlow context) ----------

export interface WorkflowFlowCanvasProps {
  steps: { id: string; type: StepType; label: string; config: Record<string, string>; position?: { x: number; y: number } }[];
  onStepsChange: (
    steps: { id?: string; type: StepType; label: string; config: Record<string, string>; position?: { x: number; y: number } }[]
  ) => void;
  onNodeSelect?: (nodeId: string | null) => void;
  selectedNodeId?: string | null;
  readOnly?: boolean;
  /** Step-level run results — colors edges green (ran) or dim (skipped) */
  runResults?: { step_id: string; status: 'ran' | 'skipped' | 'error' }[];
}

function WorkflowFlowCanvasInner({
  steps,
  onStepsChange,
  onNodeSelect,
  readOnly = false,
  runResults,
}: WorkflowFlowCanvasProps) {
  // Keep a ref so callbacks always see latest steps without becoming stale
  const stepsRef = useRef(steps);
  useEffect(() => { stepsRef.current = steps; }, [steps]);

  // Stable remove handler (reads steps from ref)
  const handleRemoveNode = useCallback(
    (id: string) => {
      const next = stepsRef.current.filter((s) => s.id !== id);
      onStepsChange(next.map((s) => ({ id: s.id, type: s.type, label: s.label, config: s.config, position: s.position })));
    },
    [onStepsChange]
  );

  const makeNodeData = useCallback(
    (s: { id: string; type: StepType; label: string; config: Record<string, string> }) => ({
      ...s,
      onRemove: readOnly ? undefined : (nodeId: string) => handleRemoveNode(nodeId),
    }),
    [readOnly, handleRemoveNode]
  );

  // Build initial layout — uses saved positions if available, else default top-to-bottom stack
  const buildInitialNodes = (): Node[] => [
    {
      id: TRIGGER_ID,
      type: 'trigger',
      position: { x: 200, y: 40 },
      data: { type: 'search', label: 'Trigger', config: {} },
      draggable: true,
    },
    ...steps.map((s, i) => ({
      id: s.id,
      type: 'step' as const,
      position: s.position ?? { x: 200, y: 40 + (i + 1) * (NODE_H + GAP) },
      data: makeNodeData(s),
    })),
  ];

  /**
   * Build initial edges smart enough to reconstruct condition branches.
   *
   * The edge topology is encoded in each step's `run_if` / `run_if_branch` config:
   *   - run_if: "{{steps.N.output}}"  → this step is targeted by condition at index N
   *   - run_if_branch: "true"/"false" → which handle on that condition node to draw from
   *
   * Steps that are NOT condition-targets get a linear chain edge from the previous step.
   */
  const buildInitialEdges = (): Edge[] => {
    if (steps.length === 0) return [];
    const edges: Edge[] = [];

    // Trigger → first step always
    edges.push({
      id: `e-${TRIGGER_ID}-${steps[0].id}`,
      source: TRIGGER_ID,
      target: steps[0].id,
      type: 'deletable',
    });

    // Track steps already targeted by a branch handle so we don't also add a linear edge
    const branchTargets = new Set<string>();

    // First pass: derive condition-branch and switch-branch edges from step configs
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].type === 'condition') {
        for (let j = i + 1; j < steps.length; j++) {
          const target = steps[j];
          const cfg = target.config || {};
          const runIf = String(cfg.run_if ?? '');
          // "{{steps.i.output}}" means this step is wired from condition at index i
          if (runIf.includes(`{{steps.${i}.output}}`)) {
            const branch = String(cfg.run_if_branch ?? 'true');
            const sourceHandle = branch === 'false' ? 'false' : 'true';
            edges.push({
              id: `e-${steps[i].id}-${target.id}-${sourceHandle}`,
              source: steps[i].id,
              target: target.id,
              sourceHandle,
              type: 'deletable',
            });
            branchTargets.add(target.id);
          }
        }
      } else if (steps[i].type === 'switch') {
        // Find downstream steps wired to this switch's branches
        for (let j = i + 1; j < steps.length; j++) {
          const target = steps[j];
          const cfg = target.config || {};
          const runIf = String(cfg.run_if ?? '');
          const runIfBranch = String(cfg.run_if_branch ?? '');
          if (runIf === 'switch' && runIfBranch) {
            // Wire only to the nearest preceding switch node (steps[i])
            const nearestSwitch = [...steps.slice(0, j)].reverse().find((s) => s.type === 'switch');
            if (nearestSwitch && nearestSwitch.id === steps[i].id) {
              const sourceHandle = runIfBranch; // "1", "2", or "default"
              const branchLabel = sourceHandle === 'default' ? 'default' : `branch ${sourceHandle}`;
              edges.push({
                id: `e-${steps[i].id}-${target.id}-${sourceHandle}`,
                source: steps[i].id,
                target: target.id,
                sourceHandle,
                label: branchLabel,
                type: 'deletable',
              });
              branchTargets.add(target.id);
            }
          }
        }
      }
    }

    // Second pass: linear chain for non-branching, non-branch-target steps
    for (let i = 0; i < steps.length - 1; i++) {
      const cur = steps[i];
      const next = steps[i + 1];
      if (cur.type === 'condition') continue;        // condition has no default source handle
      if (cur.type === 'switch') continue;           // switch has no default source handle
      if (branchTargets.has(next.id)) continue;      // already wired by a branch edge
      edges.push({
        id: `e-${cur.id}-${next.id}`,
        source: cur.id,
        target: next.id,
        type: 'deletable',
      });
    }

    return edges;
  };

  const [nodes, setNodes, onNodesChange] = useNodesState(buildInitialNodes());
  const [edges, setEdges, onEdgesChange] = useEdgesState(buildInitialEdges());

  // Track which step IDs existed last render to detect add / remove
  const prevIdsRef = useRef<string[]>(steps.map((s) => s.id));
  const stepsKey = JSON.stringify(steps.map((s) => s.id));

  // fitView declared here so it's available inside the useEffects below
  const { fitView } = useReactFlow();

  useEffect(() => {
    const prev = prevIdsRef.current;
    const curr = steps.map((s) => s.id);
    const added = curr.filter((id) => !prev.includes(id));
    const removed = prev.filter((id) => !curr.includes(id));
    prevIdsRef.current = curr;

    // ── FULL LOAD / WORKFLOW SWITCH ────────────────────────────────────────────
    // When ALL previous steps are gone and new ones appear (initial async load
    // from DB, or user switches to a different workflow) we must do a full rebuild
    // using the smart buildInitialEdges() so condition True/False edges are restored.
    const isFullLoad = prev.length === 0 && curr.length > 0;
    const isWorkflowSwitch = removed.length === prev.length && prev.length > 0 && added.length > 0;

    if (isFullLoad || isWorkflowSwitch) {
      setNodes([
        {
          id: TRIGGER_ID,
          type: 'trigger',
          position: { x: 200, y: 40 },
          data: { type: 'search', label: 'Trigger', config: {} },
          draggable: true,
        },
        ...steps.map((s, i) => ({
          id: s.id,
          type: 'step' as const,
          // Restore saved position (user's custom layout) or fall back to linear stack
          position: s.position ?? { x: 200, y: 40 + (i + 1) * (NODE_H + GAP) },
          data: makeNodeData(s),
        })),
      ]);
      // buildInitialEdges() closes over current `steps` prop — correctly derives
      // condition True/False edges from run_if / run_if_branch configs
      setEdges(buildInitialEdges());
      setTimeout(() => fitView({ padding: 0.2, maxZoom: 1.25, duration: 200 }), 80);
      return;
    }

    // ── NO STRUCTURAL CHANGE ───────────────────────────────────────────────────
    if (added.length === 0 && removed.length === 0) {
      setNodes((existing) =>
        existing.map((n) => {
          if (n.type !== 'step') return n;
          const s = steps.find((x) => x.id === n.id);
          return s ? { ...n, data: makeNodeData(s) } : n;
        })
      );
      return;
    }

    // ── INCREMENTAL: USER REMOVED A STEP ──────────────────────────────────────
    if (removed.length > 0) {
      setNodes((existing) => existing.filter((n) => !removed.includes(n.id)));
      setEdges((existing) =>
        existing.filter((e) => !removed.includes(e.source) && !removed.includes(e.target))
      );
    }

    // ── INCREMENTAL: USER ADDED A STEP ────────────────────────────────────────
    if (added.length > 0) {
      setNodes((existing) => {
        const maxY = existing.reduce((m, n) => Math.max(m, n.position.y), 0);
        const refX = existing.find((n) => n.id !== TRIGGER_ID)?.position.x ?? existing[0]?.position.x ?? 200;
        const newNodes: Node[] = added.map((id, i) => {
          const s = steps.find((x) => x.id === id)!;
          return {
            id,
            type: 'step' as const,
            position: { x: refX, y: maxY + NODE_H + GAP + i * (NODE_H + GAP) },
            data: makeNodeData(s),
          };
        });
        const refreshed = existing.map((n) => {
          if (n.type !== 'step') return n;
          const s = steps.find((x) => x.id === n.id);
          return s ? { ...n, data: makeNodeData(s) } : n;
        });
        return [...refreshed, ...newNodes];
      });

      // No auto-connect on drop — user draws connections manually.
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepsKey]);

  // Color edges based on run results (green = both ends ran, dim = skipped path)
  useEffect(() => {
    if (!runResults || runResults.length === 0) {
      setEdges((eds) =>
        eds.map((e) => {
          if (!e.data?.runStatus) return e;
          return { ...e, data: { ...(e.data || {}), runStatus: undefined } };
        })
      );
      return;
    }
    setEdges((eds) =>
      eds.map((edge) => {
        const isFromTrigger = edge.source === TRIGGER_ID;
        const srcResult = isFromTrigger ? null : runResults.find((r) => r.step_id === edge.source);
        const tgtResult = runResults.find((r) => r.step_id === edge.target);
        const srcRan = isFromTrigger || srcResult?.status === 'ran';
        const tgtRan = tgtResult?.status === 'ran';
        return {
          ...edge,
          data: { ...(edge.data || {}), runStatus: srcRan && tgtRan ? 'active' : 'inactive' },
        };
      })
    );
  }, [runResults, setEdges]);

  // Manual connection (drag handle → handle).
  // Also updates the target step's run_if / run_if_branch config so the edge persists on save/reload.
  const handleConnect = useCallback(
    (conn: Connection) => {
      if (readOnly || !conn.source || !conn.target) return;
      setEdges((eds) =>
        addEdge({ ...conn, type: 'deletable', id: `e-${conn.source}-${conn.target}-${Date.now()}` }, eds)
      );
      // Sync step config so the connection survives save → reload
      const sourceStep = stepsRef.current.find((s) => s.id === conn.source);
      const targetStep = stepsRef.current.find((s) => s.id === conn.target);
      if (!targetStep) return;
      const newConfig: Record<string, string> = { ...targetStep.config };
      if (sourceStep?.type === 'switch') {
        newConfig.run_if = 'switch';
        newConfig.run_if_branch = conn.sourceHandle ?? 'default';
      } else if (sourceStep?.type === 'condition') {
        const srcIdx = stepsRef.current.findIndex((s) => s.id === conn.source);
        newConfig.run_if = `{{steps.${srcIdx}.output}}`;
        newConfig.run_if_branch = conn.sourceHandle ?? 'true';
      } else {
        // Plain connection — clear any leftover branch config
        delete newConfig.run_if;
        delete newConfig.run_if_branch;
      }
      onStepsChange(stepsRef.current.map((s) => (s.id === conn.target ? { ...s, config: newConfig } : s)));
    },
    [readOnly, setEdges, onStepsChange]
  );

  // When edges are deleted (Delete key or X button), clear run_if / run_if_branch on the target step
  // so the edge doesn't get reconstructed on next reload.
  const handleEdgesDelete = useCallback(
    (deleted: Edge[]) => {
      const branchSources = new Set<string>();
      stepsRef.current.forEach((s) => {
        if (s.type === 'switch' || s.type === 'condition') branchSources.add(s.id);
      });
      const affected = deleted.filter((e) => branchSources.has(e.source ?? '') || e.source === TRIGGER_ID);
      if (affected.length === 0) return;
      const targetIds = new Set(affected.map((e) => e.target));
      onStepsChange(
        stepsRef.current.map((s) => {
          if (!targetIds.has(s.id)) return s;
          const newConfig = { ...s.config };
          delete newConfig.run_if;
          delete newConfig.run_if_branch;
          return { ...s, config: newConfig };
        })
      );
    },
    [onStepsChange]
  );

  // On drag-stop: re-derive step order by Y position, notify parent (with positions so they persist on save)
  const onNodeDragStop = useCallback(
    (_: React.MouseEvent, _node: Node) => {
      if (readOnly) return;
      setNodes((current) => {
        const stepNodes = current
          .filter((n) => n.id !== TRIGGER_ID && n.type === 'step')
          .sort((a, b) => a.position.y - b.position.y);
        if (stepNodes.length === stepsRef.current.length) {
          onStepsChange(
            stepNodes.map((n) => {
              const s = stepsRef.current.find((x) => x.id === n.id)!;
              return { id: s.id, type: s.type, label: s.label, config: s.config, position: n.position };
            })
          );
        }
        return current; // don't mutate — just read positions
      });
    },
    [readOnly, onStepsChange]
  );

  // fitView is handled by the full-load path in the stepsKey useEffect.
  // onInit does nothing to prevent unwanted zoom during editing.
  const onInit = useCallback(() => {
    // intentionally empty
  }, []);

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (node.id !== TRIGGER_ID) onNodeSelect?.(node.id);
    },
    [onNodeSelect]
  );

  const onPaneClick = useCallback(() => {
    onNodeSelect?.(null);
  }, [onNodeSelect]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onEdgesDelete={handleEdgesDelete}
      onConnect={handleConnect}
      onNodeClick={onNodeClick}
      onNodeDragStop={onNodeDragStop}
      onPaneClick={onPaneClick}
      onInit={onInit}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      connectionMode={ConnectionMode.Loose}
      defaultViewport={{ x: 80, y: 60, zoom: 1.25 }}
      minZoom={0.15}
      maxZoom={2}
      defaultEdgeOptions={{ type: 'deletable' }}
      proOptions={{ hideAttribution: true }}
      nodesDraggable={!readOnly}
      nodesConnectable={!readOnly}
      elementsSelectable
      deleteKeyCode={['Backspace', 'Delete']}
      selectionOnDrag={false}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} className="opacity-30" />
      <MiniMap
        position="top-right"
        pannable
        zoomable
        nodeColor={(n) => {
          if (n.id === TRIGGER_ID) return 'hsl(142 71% 45%)';
          const t = (n.data as unknown as WorkflowStepData)?.type ?? 'search';
          const colors: Record<string, string> = {
            search: '#3b82f6', transform: '#8b5cf6', agent: '#10b981',
            condition: '#f97316', loop: '#ec4899', workflow: '#6366f1',
            webhook: '#f59e0b', http: '#0ea5e9', salesforce: '#06b6d4',
          };
          return colors[t] ?? '#64748b';
        }}
        style={{ borderRadius: 8, border: '1px solid hsl(var(--border) / 0.5)', background: 'hsl(var(--card) / 0.85)' }}
        maskColor="hsl(var(--muted) / 0.3)"
      />
      <CustomControls />
      <Panel position="bottom-left" className="text-[10px] text-muted-foreground/60 space-x-1.5 mb-2 ml-1">
        <span>Scroll to zoom</span>
        <span>·</span>
        <span>Drag to pan</span>
        <span>·</span>
        <span>Click edge + <kbd className="bg-muted px-0.5 rounded text-[9px]">Del</kbd> to remove</span>
      </Panel>
    </ReactFlow>
  );
}

// ---------- Exported wrapper (provides ReactFlow context) ----------

export function WorkflowFlowCanvas(props: WorkflowFlowCanvasProps) {
  return (
    <div className="w-full h-full min-h-[400px]">
      <ReactFlowProvider>
        <WorkflowFlowCanvasInner {...props} />
      </ReactFlowProvider>
    </div>
  );
}
