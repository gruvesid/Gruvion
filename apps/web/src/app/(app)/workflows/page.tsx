'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Workflow,
  MoreVertical,
  Trash2,
  Copy,
  Play,
  Pause,
  Calendar,
  Webhook,
  RefreshCw,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useApi } from '@/lib/api';
import { OrbitLoader } from '@/components/orbit-loader';
import { toast } from 'sonner';

interface WorkflowSummary {
  id: string;
  name: string;
  description?: string;
  triggerType: string;
  isActive: boolean;
  version: number;
  nodeCount: number;
  createdAt: string;
  updatedAt: string;
}

function TriggerIcon({ type }: { type: string }) {
  switch (type) {
    case 'webhook':
      return <Webhook className="h-4 w-4" />;
    case 'schedule':
      return <Calendar className="h-4 w-4" />;
    default:
      return <Play className="h-4 w-4" />;
  }
}

export default function WorkflowsPage() {
  const api = useApi();
  const apiRef = useRef(api);
  apiRef.current = api;

  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [deleteWorkflowId, setDeleteWorkflowId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newWorkflow, setNewWorkflow] = useState({
    name: '',
    description: '',
    triggerType: 'manual',
  });

  const fetchWorkflows = useCallback(async () => {
    try {
      const res = await apiRef.current.get('/v1/workflows');
      if (res.ok) {
        const data = await res.json();
        setWorkflows(data.workflows || []);
      }
    } catch (e) {
      console.error('Failed to fetch workflows:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (api.isReady) {
      fetchWorkflows();
    }
  }, [api.isReady, fetchWorkflows]);

  const handleCreate = async () => {
    if (!newWorkflow.name.trim()) {
      toast.error('Name is required');
      return;
    }

    setCreating(true);
    try {
      const res = await apiRef.current.post('/v1/workflows', {
        name: newWorkflow.name,
        description: newWorkflow.description,
        triggerType: newWorkflow.triggerType,
        definition: {
          nodes: [
            {
              id: 'trigger_1',
              name: 'Start',
              type: `trigger_${newWorkflow.triggerType}`,
              position: { x: 250, y: 50 },
              config: {},
            },
          ],
          edges: [],
        },
      });

      if (res.ok) {
        const data = await res.json();
        toast.success('Workflow created');
        setShowCreateDialog(false);
        setNewWorkflow({ name: '', description: '', triggerType: 'manual' });
        router.push(`/workflows/${data.workflow.id}`);
      } else {
        const err = await res.json();
        toast.error(err.error || 'Failed to create workflow');
      }
    } catch (e) {
      toast.error('Failed to create workflow');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteWorkflowId) return;

    try {
      const res = await apiRef.current.delete(`/v1/workflows/${deleteWorkflowId}`);
      if (res.ok) {
        toast.success('Workflow deleted');
        setWorkflows((wfs) => wfs.filter((w) => w.id !== deleteWorkflowId));
      } else {
        toast.error('Failed to delete workflow');
      }
    } catch (e) {
      toast.error('Failed to delete workflow');
    }
    setDeleteWorkflowId(null);
  };

  const handleDuplicate = async (workflowId: string) => {
    try {
      const res = await apiRef.current.post(`/v1/workflows/${workflowId}/duplicate`, {});
      if (res.ok) {
        toast.success('Workflow duplicated');
        fetchWorkflows();
      } else {
        toast.error('Failed to duplicate workflow');
      }
    } catch (e) {
      toast.error('Failed to duplicate workflow');
    }
  };

  const handleToggleActive = async (workflowId: string, isActive: boolean) => {
    try {
      const res = await apiRef.current.put(`/v1/workflows/${workflowId}`, { isActive: !isActive });
      if (res.ok) {
        toast.success(isActive ? 'Workflow deactivated' : 'Workflow activated');
        setWorkflows((wfs) =>
          wfs.map((w) => (w.id === workflowId ? { ...w, isActive: !isActive } : w))
        );
      }
    } catch (e) {
      toast.error('Failed to update workflow');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <OrbitLoader size="lg" />
      </div>
    );
  }

  return (
    <div className="container max-w-6xl py-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Workflow className="h-6 w-6" />
            Workflows
          </h1>
          <p className="text-sm text-muted-foreground">Build and automate workflows with a visual canvas</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={fetchWorkflows}>
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Button onClick={() => setShowCreateDialog(true)}>
            <Plus className="h-4 w-4 mr-2" />
            New Workflow
          </Button>
        </div>
      </div>

      {workflows.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Workflow className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-semibold mb-2">No workflows yet</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Create your first workflow to start automating tasks
            </p>
            <Button onClick={() => setShowCreateDialog(true)}>
              <Plus className="h-4 w-4 mr-2" />
              Create Workflow
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {workflows.map((workflow) => (
            <Card
              key={workflow.id}
              className="hover:border-primary/50 transition-colors cursor-pointer group"
            >
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between">
                  <Link href={`/workflows/${workflow.id}`} className="flex-1">
                    <CardTitle className="text-base group-hover:text-primary transition-colors">
                      {workflow.name}
                    </CardTitle>
                  </Link>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8 -mt-1 -mr-2">
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem asChild>
                        <Link href={`/workflows/${workflow.id}`}>Edit</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleDuplicate(workflow.id)}>
                        <Copy className="h-4 w-4 mr-2" />
                        Duplicate
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleToggleActive(workflow.id, workflow.isActive)}>
                        {workflow.isActive ? (
                          <>
                            <Pause className="h-4 w-4 mr-2" />
                            Deactivate
                          </>
                        ) : (
                          <>
                            <Play className="h-4 w-4 mr-2" />
                            Activate
                          </>
                        )}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive"
                        onClick={() => setDeleteWorkflowId(workflow.id)}
                      >
                        <Trash2 className="h-4 w-4 mr-2" />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                {workflow.description && (
                  <CardDescription className="line-clamp-2">{workflow.description}</CardDescription>
                )}
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={workflow.isActive ? 'default' : 'secondary'}>
                    {workflow.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                  <Badge variant="outline" className="flex items-center gap-1">
                    <TriggerIcon type={workflow.triggerType} />
                    {workflow.triggerType}
                  </Badge>
                  <Badge variant="outline">{workflow.nodeCount} nodes</Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-3">
                  Updated {new Date(workflow.updatedAt).toLocaleDateString()}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Workflow</DialogTitle>
            <DialogDescription>Set up a new workflow with a trigger type</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input
                value={newWorkflow.name}
                onChange={(e) => setNewWorkflow({ ...newWorkflow, name: e.target.value })}
                placeholder="My Workflow"
              />
            </div>
            <div className="space-y-2">
              <Label>Description</Label>
              <Textarea
                value={newWorkflow.description}
                onChange={(e) => setNewWorkflow({ ...newWorkflow, description: e.target.value })}
                placeholder="What does this workflow do?"
                rows={2}
              />
            </div>
            <div className="space-y-2">
              <Label>Trigger Type</Label>
              <Select
                value={newWorkflow.triggerType}
                onValueChange={(v) => setNewWorkflow({ ...newWorkflow, triggerType: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="manual">
                    <div className="flex items-center gap-2">
                      <Play className="h-4 w-4" />
                      Manual
                    </div>
                  </SelectItem>
                  <SelectItem value="webhook">
                    <div className="flex items-center gap-2">
                      <Webhook className="h-4 w-4" />
                      Webhook
                    </div>
                  </SelectItem>
                  <SelectItem value="schedule">
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4" />
                      Schedule
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreateDialog(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreate} disabled={creating}>
              {creating ? 'Creating...' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteWorkflowId} onOpenChange={() => setDeleteWorkflowId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Workflow?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete the workflow and all its run history. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
