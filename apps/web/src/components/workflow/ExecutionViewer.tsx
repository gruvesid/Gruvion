'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  PlayCircle,
  SkipForward,
  ChevronDown,
  ChevronRight,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';

interface NodeExecutionStatus {
  nodeId: string;
  nodeName: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  startedAt?: string;
  completedAt?: string;
  duration?: number;
  output?: unknown;
  error?: string;
}

interface WorkflowRunStatus {
  id: string;
  workflowId: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  startedAt: string;
  completedAt?: string;
  nodeStatuses: NodeExecutionStatus[];
  finalOutput?: unknown;
  error?: string;
}

interface ExecutionViewerProps {
  run: WorkflowRunStatus | null;
  onClose: () => void;
  onNodeClick?: (nodeId: string) => void;
}

function StatusIcon({ status }: { status: string }) {
  switch (status) {
    case 'completed':
      return <CheckCircle2 className="h-4 w-4 text-emerald-500" />;
    case 'failed':
      return <XCircle className="h-4 w-4 text-red-500" />;
    case 'running':
      return <PlayCircle className="h-4 w-4 text-blue-500 animate-pulse" />;
    case 'skipped':
      return <SkipForward className="h-4 w-4 text-gray-400" />;
    default:
      return <Clock className="h-4 w-4 text-gray-400" />;
  }
}

function StatusBadge({ status }: { status: string }) {
  const variants: Record<string, string> = {
    completed: 'bg-emerald-100 text-emerald-700 border-emerald-200',
    failed: 'bg-red-100 text-red-700 border-red-200',
    running: 'bg-blue-100 text-blue-700 border-blue-200',
    cancelled: 'bg-gray-100 text-gray-700 border-gray-200',
    pending: 'bg-gray-100 text-gray-500 border-gray-200',
    skipped: 'bg-gray-100 text-gray-500 border-gray-200',
  };

  return (
    <Badge variant="outline" className={cn('capitalize', variants[status] || variants.pending)}>
      {status}
    </Badge>
  );
}

function formatDuration(ms?: number): string {
  if (!ms) return '-';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatTime(iso?: string): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleTimeString();
}

export function ExecutionViewer({ run, onClose, onNodeClick }: ExecutionViewerProps) {
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());

  if (!run) {
    return (
      <div className="w-96 bg-background border-l border-border flex flex-col h-full">
        <div className="flex items-center justify-between p-3 border-b border-border">
          <h3 className="text-sm font-semibold">Execution</h3>
          <Button variant="ghost" size="icon" onClick={onClose} className="h-8 w-8">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex-1 flex items-center justify-center text-muted-foreground">
          No execution selected
        </div>
      </div>
    );
  }

  const toggleNode = (nodeId: string) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  };

  const totalDuration = run.nodeStatuses.reduce((sum, n) => sum + (n.duration || 0), 0);

  return (
    <div className="w-96 bg-background border-l border-border flex flex-col h-full">
      <div className="flex items-center justify-between p-3 border-b border-border">
        <h3 className="text-sm font-semibold">Execution Details</h3>
        <Button variant="ghost" size="icon" onClick={onClose} className="h-8 w-8">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="p-3 border-b border-border space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Status</span>
          <StatusBadge status={run.status} />
        </div>
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Started</span>
          <span className="text-sm">{formatTime(run.startedAt)}</span>
        </div>
        {run.completedAt && (
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">Completed</span>
            <span className="text-sm">{formatTime(run.completedAt)}</span>
          </div>
        )}
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Duration</span>
          <span className="text-sm font-medium">{formatDuration(totalDuration)}</span>
        </div>
        {run.error && (
          <div className="mt-2 p-2 bg-red-50 border border-red-200 rounded text-sm text-red-700">
            {run.error}
          </div>
        )}
      </div>

      <ScrollArea className="flex-1">
        <div className="p-3 space-y-1">
          <h4 className="text-xs font-semibold text-muted-foreground uppercase mb-2">Node Execution</h4>

          {run.nodeStatuses.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">No nodes executed</p>
          ) : (
            run.nodeStatuses.map((node, index) => {
              const isExpanded = expandedNodes.has(node.nodeId);

              return (
                <div key={node.nodeId} className="border border-border rounded-md overflow-hidden">
                  <button
                    onClick={() => toggleNode(node.nodeId)}
                    className="w-full flex items-center gap-2 p-2 hover:bg-muted/50 transition-colors"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    )}
                    <StatusIcon status={node.status} />
                    <span className="text-sm font-medium flex-1 text-left truncate">{node.nodeName}</span>
                    <span className="text-xs text-muted-foreground">{formatDuration(node.duration)}</span>
                  </button>

                  {isExpanded && (
                    <div className="px-3 pb-3 pt-1 bg-muted/30 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Status</span>
                        <StatusBadge status={node.status} />
                      </div>

                      {node.startedAt && (
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">Started</span>
                          <span>{formatTime(node.startedAt)}</span>
                        </div>
                      )}

                      {node.error && (
                        <div className="p-2 bg-red-50 border border-red-200 rounded text-xs text-red-700 break-all">
                          {node.error}
                        </div>
                      )}

                      {node.output !== undefined && node.output !== null && (
                        <div className="space-y-1">
                          <span className="text-xs text-muted-foreground">Output</span>
                          <pre className="p-2 bg-background border border-border rounded text-xs overflow-x-auto max-h-32">
                            {JSON.stringify(node.output, null, 2)}
                          </pre>
                        </div>
                      )}

                      {onNodeClick && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-full mt-2"
                          onClick={() => onNodeClick(node.nodeId)}
                        >
                          View Node
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </ScrollArea>

      {run.finalOutput !== undefined && (
        <div className="p-3 border-t border-border">
          <h4 className="text-xs font-semibold text-muted-foreground uppercase mb-2">Final Output</h4>
          <pre className="p-2 bg-muted rounded text-xs overflow-x-auto max-h-32">
            {JSON.stringify(run.finalOutput, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}
