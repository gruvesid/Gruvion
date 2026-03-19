'use client';

import { useCallback, useEffect } from 'react';
import {
  ReactFlow,
  Node,
  Edge,
  Controls,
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
} from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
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
  | 'workflow';

export interface WorkflowStepData extends Record<string, unknown> {
  type: StepType;
  label: string;
  config: Record<string, string>;
}

const STEP_META: Record<
  StepType,
  { label: string; icon: typeof Search; color: string }
> = {
  search: { label: 'Knowledge Search', icon: Search, color: 'bg-blue-500' },
  transform: { label: 'LLM Transform', icon: Sparkles, color: 'bg-violet-500' },
  agent: { label: 'Agent Step', icon: Bot, color: 'bg-emerald-500' },
  condition: { label: 'Condition (if/else)', icon: Zap, color: 'bg-orange-500' },
  loop: { label: 'Loop (for each)', icon: IterationCw, color: 'bg-pink-500' },
  workflow: { label: 'Run workflow', icon: GitBranch, color: 'bg-indigo-500' },
  webhook: { label: 'Webhook', icon: Webhook, color: 'bg-amber-500' },
  http: { label: 'HTTP Request', icon: Globe, color: 'bg-sky-500' },
  salesforce: { label: 'Salesforce', icon: Cloud, color: 'bg-cyan-500' },
};

function StepNode({
  id,
  data,
  selected,
}: {
  id: string;
  data: WorkflowStepData & { onRemove?: (id: string) => void };
  selected?: boolean;
}) {
  const meta = STEP_META[data.type as StepType] ?? STEP_META.search;
  const Icon = meta.icon;
  const isCondition = data.type === 'condition';

  return (
    <Card
      className={`min-w-[180px] transition-all ${
        selected ? 'ring-2 ring-primary border-primary' : 'hover:border-primary/50'
      }`}
    >
      <Handle type="target" position={Position.Top} className="!bg-primary" />
      <CardHeader className="p-2 pb-0 flex flex-row items-center gap-1">
        <GripVertical className="h-3 w-3 text-muted-foreground cursor-grab" />
        <div
          className={`h-6 w-6 rounded flex items-center justify-center shrink-0 ${meta.color} text-white`}
        >
          <Icon className="h-3 w-3" />
        </div>
        <span className="text-xs font-medium truncate flex-1">{data.label}</span>
        {data.onRemove && (
          <button
            onClick={(e) => { e.stopPropagation(); data.onRemove?.(id); }}
            className="text-muted-foreground hover:text-destructive"
            aria-label="Remove"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </CardHeader>
      <CardContent className="p-2 pt-1">
        <Badge variant="outline" className="text-[10px]">
          {data.type}
        </Badge>
      </CardContent>
      {isCondition ? (
        <div className="relative flex justify-between px-4 pb-1 pt-1">
          <div className="flex flex-col items-center">
            <Handle type="source" position={Position.Bottom} id="true" className="!bg-emerald-500 !border-2 !static !translate-x-0 !translate-y-0" />
            <span className="text-[9px] text-emerald-600 mt-1">True</span>
          </div>
          <div className="flex flex-col items-center">
            <Handle type="source" position={Position.Bottom} id="false" className="!bg-red-500 !border-2 !static !translate-x-0 !translate-y-0" />
            <span className="text-[9px] text-red-600 mt-1">False</span>
          </div>
        </div>
      ) : (
        <Handle type="source" position={Position.Bottom} className="!bg-primary" />
      )}
    </Card>
  );
}

function TriggerNode() {
  return (
    <Card className="min-w-[140px] border-2 border-emerald-500/50 bg-emerald-500/5">
      <CardContent className="p-3 flex items-center gap-2">
        <div className="h-8 w-8 rounded-full bg-emerald-500/20 flex items-center justify-center border-2 border-emerald-500">
          <Play className="h-4 w-4 text-emerald-600" />
        </div>
        <span className="text-sm font-medium">Trigger</span>
      </CardContent>
      <Handle type="source" position={Position.Bottom} className="!bg-emerald-500" />
    </Card>
  );
}

const nodeTypes: NodeTypes = {
  step: StepNode,
  trigger: TriggerNode,
};

const NODE_WIDTH = 200;
const NODE_HEIGHT = 100;
const GAP = 80;

export interface WorkflowFlowCanvasProps {
  steps: { id: string; type: StepType; label: string; config: Record<string, string> }[];
  onStepsChange: (
    steps: { id?: string; type: StepType; label: string; config: Record<string, string> }[]
  ) => void;
  onNodeSelect?: (nodeId: string | null) => void;
  selectedNodeId?: string | null;
  readOnly?: boolean;
}

export function WorkflowFlowCanvas({
  steps,
  onStepsChange,
  onNodeSelect,
  selectedNodeId,
  readOnly = false,
}: WorkflowFlowCanvasProps) {
  const triggerId = 'trigger';
  const stepIds = steps.map((s) => s.id);

  const initialNodes: Node<WorkflowStepData>[] = [
    {
      id: triggerId,
      type: 'trigger',
      position: { x: 100, y: 20 },
      data: { type: 'search', label: 'Trigger', config: {} },
      draggable: false,
    },
    ...steps.map((s, i) => ({
      id: s.id,
      type: 'step' as const,
      position: { x: 100, y: 20 + (i + 1) * (NODE_HEIGHT + GAP) },
      data: {
        ...s,
        onRemove: readOnly ? undefined : (id: string) => handleRemoveNode(id),
      },
    })),
  ];

  const initialEdges: Edge[] = [
    ...(stepIds.length > 0
      ? [
          { id: `e-${triggerId}-${stepIds[0]}`, source: triggerId, target: stepIds[0] },
          ...stepIds.slice(0, -1).map((id, i) => ({
            id: `e-${id}-${stepIds[i + 1]}`,
            source: id,
            target: stepIds[i + 1],
          })),
        ]
      : []),
  ];

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  const handleRemoveNode = useCallback(
    (id: string) => {
      const newSteps = steps.filter((s) => s.id !== id);
      onStepsChange(
        newSteps.map((s) => ({ id: s.id, type: s.type, label: s.label, config: s.config }))
      );
    },
    [steps, onStepsChange]
  );

  const stepsKey = JSON.stringify(steps.map((s) => s.id));

  useEffect(() => {
    const newNodes: Node<WorkflowStepData>[] = [
      {
        id: triggerId,
        type: 'trigger',
        position: { x: 100, y: 20 },
        data: { type: 'search', label: 'Trigger', config: {} },
        draggable: false,
      },
      ...steps.map((s, i) => ({
        id: s.id,
        type: 'step' as const,
        position: { x: 100, y: 20 + (i + 1) * (NODE_HEIGHT + GAP) },
        data: {
          ...s,
          onRemove: readOnly ? undefined : (id: string) => handleRemoveNode(id),
        },
      })),
    ];
    const newEdges: Edge[] = [
      ...(stepIds.length > 0
        ? [
            { id: `e-${triggerId}-${stepIds[0]}`, source: triggerId, target: stepIds[0] },
            ...stepIds.slice(0, -1).map((id, i) => ({
              id: `e-${id}-${stepIds[i + 1]}`,
              source: id,
              target: stepIds[i + 1],
            })),
          ]
        : []),
    ];
    setNodes(newNodes);
    setEdges(newEdges);
  }, [stepsKey, readOnly, handleRemoveNode]);

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (readOnly || !conn.source || !conn.target) return;
      if (conn.source === triggerId && conn.target && !stepIds.includes(conn.target)) {
        return;
      }
      setEdges((eds) => addEdge(conn, eds));
    },
    [readOnly, stepIds, setEdges]
  );

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (node.id !== triggerId) {
        onNodeSelect?.(node.id);
      }
    },
    [onNodeSelect]
  );

  const onPaneClick = useCallback(() => {
    onNodeSelect?.(null);
  }, [onNodeSelect]);

  const onNodeDragStop = useCallback(
    (_: React.MouseEvent, draggedNode: Node) => {
      if (readOnly) return;
      const withNewPosition = nodes.map((n) =>
        n.id === draggedNode.id ? { ...n, position: draggedNode.position } : n
      );
      const stepNodes = withNewPosition
        .filter((n) => n.id !== triggerId && n.type === 'step')
        .sort((a, b) => (a.position.y ?? 0) - (b.position.y ?? 0));
      const orderedSteps = stepNodes
        .map((n) => steps.find((s) => s.id === n.id))
        .filter((s): s is NonNullable<typeof s> => !!s);
      if (orderedSteps.length === steps.length) {
        onStepsChange(orderedSteps.map((s) => ({ id: s.id, type: s.type, label: s.label, config: s.config })));
      }
    },
    [readOnly, nodes, steps, onStepsChange, triggerId]
  );

  return (
    <div className="w-full h-full min-h-[400px]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={handleConnect}
        onNodeClick={onNodeClick}
        onNodeDragStop={onNodeDragStop}
        onPaneClick={onPaneClick}
        nodeTypes={nodeTypes}
        connectionMode={ConnectionMode.Loose}
        fitView
        fitViewOptions={{ padding: 0.3 }}
        minZoom={0.2}
        maxZoom={1.5}
        defaultEdgeOptions={{ type: 'smoothstep' }}
        proOptions={{ hideAttribution: true }}
        nodesDraggable={!readOnly}
        nodesConnectable={!readOnly}
        elementsSelectable
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
        <Controls showInteractive={false} />
        <Panel position="bottom-left" className="text-xs text-muted-foreground">
          Scroll to zoom • Drag to pan • Drag nodes to reposition
        </Panel>
      </ReactFlow>
    </div>
  );
}
