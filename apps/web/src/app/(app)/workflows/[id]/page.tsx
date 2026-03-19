'use client';

import { useCallback, useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  ReactFlow,
  Controls,
  Background,
  MiniMap,
  useNodesState,
  useEdgesState,
  addEdge,
  Connection,
  Edge,
  Node,
  NodeTypes,
  BackgroundVariant,
  Panel,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowLeft,
  Save,
  Play,
  History,
  Settings,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { useApi } from '@/lib/api';
import { OrbitLoader } from '@/components/orbit-loader';
import { WorkflowNode, type WorkflowNodeData } from '@/components/workflow/WorkflowNode';
import { NodePalette } from '@/components/workflow/NodePalette';
import { NodeProperties } from '@/components/workflow/NodeProperties';
import { ExecutionViewer } from '@/components/workflow/ExecutionViewer';

const nodeTypes: NodeTypes = {
  workflowNode: WorkflowNode as any,
};

interface WorkflowData {
  id: string;
  name: string;
  description?: string;
  definition: {
    nodes: Array<{
      id: string;
      name: string;
      type: string;
      position: { x: number; y: number };
      config: Record<string, unknown>;
    }>;
    edges: Array<{
      id: string;
      source: string;
      target: string;
      sourceHandle?: string;
      targetHandle?: string;
    }>;
  };
  triggerType: string;
  webhookToken?: string;
  isActive: boolean;
}

interface WorkflowRun {
  id: string;
  status: string;
  startedAt: string;
  completedAt?: string;
  nodeStatuses: Array<{
    nodeId: string;
    nodeName: string;
    status: string;
    duration?: number;
    output?: unknown;
    error?: string;
  }>;
  finalOutput?: unknown;
  error?: string;
}

export default function WorkflowEditorPage() {
  const params = useParams();
  const router = useRouter();
  const api = useApi();
  const apiRef = useRef(api);
  apiRef.current = api;

  const workflowId = params.id as string;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [workflow, setWorkflow] = useState<WorkflowData | null>(null);
  const [workflowName, setWorkflowName] = useState('');

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<WorkflowNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [showExecutionViewer, setShowExecutionViewer] = useState(false);
  const [currentRun, setCurrentRun] = useState<WorkflowRun | null>(null);
  const [hasChanges, setHasChanges] = useState(false);

  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const hasFetched = useRef(false);

  const fetchWorkflow = useCallback(async () => {
    if (hasFetched.current) return;
    hasFetched.current = true;

    try {
      const res = await apiRef.current.get(`/v1/workflows/${workflowId}`);
      if (res.ok) {
        const data = await res.json();
        const wf = data.workflow as WorkflowData;
        setWorkflow(wf);
        setWorkflowName(wf.name);

        const flowNodes: Node<WorkflowNodeData>[] = (wf.definition?.nodes || []).map((n) => ({
          id: n.id,
          type: 'workflowNode',
          position: n.position,
          data: {
            label: n.name,
            type: n.type,
            config: n.config,
          },
        }));

        const flowEdges: Edge[] = (wf.definition?.edges || []).map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
          animated: false,
        }));

        setNodes(flowNodes);
        setEdges(flowEdges);
      } else {
        toast.error('Failed to load workflow');
        router.push('/workflows');
      }
    } catch (e) {
      toast.error('Failed to load workflow');
      router.push('/workflows');
    } finally {
      setLoading(false);
    }
  }, [workflowId, router, setNodes, setEdges]);

  useEffect(() => {
    if (api.isReady) {
      fetchWorkflow();
    }
  }, [api.isReady, fetchWorkflow]);

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((eds) => addEdge({ ...connection, animated: false }, eds));
      setHasChanges(true);
    },
    [setEdges]
  );

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    setSelectedNodeId(node.id);
    setShowExecutionViewer(false);
  }, []);

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null);
  }, []);

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();

      const nodeType = event.dataTransfer.getData('application/reactflow-type');
      const nodeName = event.dataTransfer.getData('application/reactflow-name');

      if (!nodeType || !reactFlowWrapper.current) return;

      const bounds = reactFlowWrapper.current.getBoundingClientRect();
      const position = {
        x: event.clientX - bounds.left - 90,
        y: event.clientY - bounds.top - 25,
      };

      const newNode: Node<WorkflowNodeData> = {
        id: `node_${Date.now()}`,
        type: 'workflowNode',
        position,
        data: {
          label: nodeName || nodeType.replace(/_/g, ' '),
          type: nodeType,
          config: {},
        },
      };

      setNodes((nds) => [...nds, newNode]);
      setHasChanges(true);
    },
    [setNodes]
  );

  const onDragStart = (event: React.DragEvent, nodeType: string, nodeName: string) => {
    event.dataTransfer.setData('application/reactflow-type', nodeType);
    event.dataTransfer.setData('application/reactflow-name', nodeName);
    event.dataTransfer.effectAllowed = 'move';
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const definition = {
        nodes: nodes.map((n) => ({
          id: n.id,
          name: n.data.label,
          type: n.data.type,
          position: n.position,
          config: n.data.config || {},
        })),
        edges: edges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
      };

      const res = await apiRef.current.put(`/v1/workflows/${workflowId}`, {
        name: workflowName,
        definition,
      });

      if (res.ok) {
        toast.success('Workflow saved');
        setHasChanges(false);
      } else {
        toast.error('Failed to save workflow');
      }
    } catch (e) {
      toast.error('Failed to save workflow');
    } finally {
      setSaving(false);
    }
  };

  const handleRun = async () => {
    setRunning(true);
    setShowExecutionViewer(true);
    setCurrentRun(null);

    try {
      const res = await apiRef.current.post(`/v1/workflows/${workflowId}/run`, { input: {} });
      if (res.ok) {
        const data = await res.json();
        setCurrentRun(data.run);

        setNodes((nds) =>
          nds.map((n) => {
            const nodeStatus = data.run.nodeStatuses.find((s: any) => s.nodeId === n.id);
            return {
              ...n,
              data: {
                ...n.data,
                status: nodeStatus?.status,
                error: nodeStatus?.error,
              },
            };
          })
        );

        if (data.run.status === 'completed') {
          toast.success('Workflow completed');
        } else if (data.run.status === 'failed') {
          toast.error('Workflow failed');
        }
      } else {
        const err = await res.json();
        toast.error(err.error || 'Failed to run workflow');
      }
    } catch (e) {
      toast.error('Failed to run workflow');
    } finally {
      setRunning(false);
    }
  };

  const handleNodeUpdate = (nodeId: string, updates: { name?: string; config?: Record<string, unknown> }) => {
    setNodes((nds) =>
      nds.map((n) => {
        if (n.id === nodeId) {
          return {
            ...n,
            data: {
              ...n.data,
              label: updates.name ?? n.data.label,
              config: updates.config ?? n.data.config,
            },
          };
        }
        return n;
      })
    );
    setHasChanges(true);
  };

  const handleNodeDelete = (nodeId: string) => {
    setNodes((nds) => nds.filter((n) => n.id !== nodeId));
    setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
    setSelectedNodeId(null);
    setHasChanges(true);
  };

  const handleNodeDuplicate = (nodeId: string) => {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return;

    const newNode: Node<WorkflowNodeData> = {
      ...node,
      id: `node_${Date.now()}`,
      position: { x: node.position.x + 50, y: node.position.y + 50 },
      data: { ...node.data, label: `${node.data.label} (Copy)` },
    };

    setNodes((nds) => [...nds, newNode]);
    setHasChanges(true);
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <OrbitLoader size="lg" />
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-background">
      <header className="h-14 border-b border-border flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/workflows">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <Input
            value={workflowName}
            onChange={(e) => {
              setWorkflowName(e.target.value);
              setHasChanges(true);
            }}
            className="w-64 h-9 font-medium"
          />
          {hasChanges && (
            <span className="text-xs text-amber-600 flex items-center gap-1">
              <AlertCircle className="h-3 w-3" />
              Unsaved
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowExecutionViewer(!showExecutionViewer)}
          >
            <History className="h-4 w-4 mr-1" />
            History
          </Button>
          <Button variant="outline" size="sm" onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}
            Save
          </Button>
          <Button size="sm" onClick={handleRun} disabled={running || nodes.length === 0}>
            {running ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Play className="h-4 w-4 mr-1" />}
            Run
          </Button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <NodePalette onDragStart={onDragStart} />

        <div className="flex-1" ref={reactFlowWrapper}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={onNodeClick}
            onPaneClick={onPaneClick}
            onDragOver={onDragOver}
            onDrop={onDrop}
            nodeTypes={nodeTypes}
            fitView
            snapToGrid
            snapGrid={[15, 15]}
            defaultEdgeOptions={{
              type: 'smoothstep',
              style: { strokeWidth: 2 },
            }}
          >
            <Controls />
            <MiniMap
              nodeStrokeWidth={3}
              zoomable
              pannable
              className="!bg-background !border-border"
            />
            <Background variant={BackgroundVariant.Dots} gap={15} size={1} />

            {nodes.length === 0 && (
              <Panel position="top-center" className="mt-20">
                <div className="bg-muted/80 rounded-lg p-6 text-center max-w-md">
                  <h3 className="font-semibold mb-2">Start building your workflow</h3>
                  <p className="text-sm text-muted-foreground">
                    Drag nodes from the palette on the left onto the canvas. Connect them to create your automation flow.
                  </p>
                </div>
              </Panel>
            )}
          </ReactFlow>
        </div>

        {selectedNode && !showExecutionViewer && (
          <NodeProperties
            nodeId={selectedNode.id}
            nodeName={selectedNode.data.label}
            nodeType={selectedNode.data.type}
            config={selectedNode.data.config || {}}
            onClose={() => setSelectedNodeId(null)}
            onUpdate={handleNodeUpdate}
            onDelete={handleNodeDelete}
            onDuplicate={handleNodeDuplicate}
          />
        )}

        {showExecutionViewer && (
          <ExecutionViewer
            run={currentRun as any}
            onClose={() => setShowExecutionViewer(false)}
            onNodeClick={(nodeId) => {
              setSelectedNodeId(nodeId);
              setShowExecutionViewer(false);
            }}
          />
        )}
      </div>
    </div>
  );
}
