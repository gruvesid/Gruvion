'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Plus,
  Rocket,
  Loader2,
  CheckCircle2,
  XCircle,
  FileEdit,
  Clock,
  AlertTriangle,
  Database,
  FileCode,
  MoreHorizontal,
  Trash2,
  ChevronRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useApi } from '@/hooks/useApi';
import { OrbitLoader } from '@/components/orbit-loader';
import { formatInTimezone } from '@/lib/timezone';

interface Plan {
  id: string;
  orgId: string;
  name: string;
  description: string | null;
  status: string;
  totalItems: number;
  completedItems: number;
  failedItems: number;
  deployedAt: string | null;
  durationMs: number | null;
  createdAt: string;
  updatedAt: string;
  schemaCount: number;
  codeCount: number;
}

const STATUS_CONFIG: Record<string, { label: string; icon: any; color: string; bg: string }> = {
  draft: { label: 'Draft', icon: FileEdit, color: 'text-blue-500', bg: 'bg-blue-500/10' },
  deploying: { label: 'Deploying', icon: Loader2, color: 'text-amber-500', bg: 'bg-amber-500/10' },
  completed: { label: 'Completed', icon: CheckCircle2, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
  partial: { label: 'Partial', icon: AlertTriangle, color: 'text-amber-500', bg: 'bg-amber-500/10' },
  failed: { label: 'Failed', icon: XCircle, color: 'text-red-500', bg: 'bg-red-500/10' },
};

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}m ${remainingSeconds}s`;
}


export default function DeploymentHubPage() {
  const params = useParams();
  const router = useRouter();
  const orgId = params.orgId as string;
  const { apiFetch, isReady } = useApi();

  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchPlans = useCallback(async () => {
    try {
      const data = await apiFetch(`/api/orgs/${orgId}/plans`);
      setPlans(data.plans || []);
    } catch (err) {
      console.error('Failed to fetch plans:', err);
    }
  }, [apiFetch, orgId]);

  useEffect(() => {
    if (!isReady) return;
    fetchPlans().then(() => setLoading(false));
  }, [isReady, fetchPlans]);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const data = await apiFetch(`/api/orgs/${orgId}/plans`, {
        method: 'POST',
        body: JSON.stringify({ name: newName.trim(), description: newDesc.trim() || undefined }),
      });
      setShowCreate(false);
      setNewName('');
      setNewDesc('');
      router.push(`/orgs/${orgId}/deployments/${data.plan.id}`);
    } catch (err: any) {
      alert(err.message || 'Failed to create plan');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (planId: string, planName: string) => {
    if (!confirm(`Delete deployment plan "${planName}"? This cannot be undone.`)) return;
    setDeletingId(planId);
    try {
      await apiFetch(`/api/orgs/${orgId}/plans/${planId}`, { method: 'DELETE' });
      setPlans((prev) => prev.filter((p) => p.id !== planId));
    } catch (err: any) {
      alert(err.message || 'Failed to delete plan');
    } finally {
      setDeletingId(null);
    }
  };

  // Compute stats
  const totalPlans = plans.length;
  const completedPlans = plans.filter((p) => p.status === 'completed').length;
  const draftPlans = plans.filter((p) => p.status === 'draft').length;
  const failedPlans = plans.filter((p) => ['failed', 'partial'].includes(p.status)).length;

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <OrbitLoader size="md" text="Loading deployment plans..." />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6">
      {/* Back Link */}
      <Link
        href={`/orgs/${orgId}`}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-5"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Org
      </Link>

      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
            <Rocket className="h-6 w-6 text-primary" />
            Deployment Plans
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Create, manage, and execute deployment plans for your migration
          </p>
        </div>
        <Button onClick={() => setShowCreate(true)} size="sm">
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          New Plan
        </Button>
      </div>

      {/* Stats */}
      {plans.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          {[
            { label: 'Total', value: totalPlans, color: 'text-foreground', bg: 'bg-muted' },
            { label: 'Completed', value: completedPlans, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
            { label: 'Draft', value: draftPlans, color: 'text-blue-500', bg: 'bg-blue-500/10' },
            { label: 'Failed', value: failedPlans, color: 'text-red-500', bg: 'bg-red-500/10' },
          ].map((stat) => (
            <Card key={stat.label} className="border-border/60">
              <CardContent className="p-4 text-center">
                <p className={cn('text-2xl font-bold tabular-nums', stat.color)}>{stat.value}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{stat.label}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Plan List */}
      {plans.length === 0 ? (
        <Card className="border-border/60 border-dashed">
          <CardContent className="py-16 text-center">
            <Rocket className="h-10 w-10 mx-auto text-muted-foreground/50 mb-3" />
            <h3 className="text-sm font-medium mb-1">No deployment plans yet</h3>
            <p className="text-xs text-muted-foreground mb-4">
              Create a plan to organize and deploy your migration components
            </p>
            <Button size="sm" onClick={() => setShowCreate(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Create First Plan
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {plans.map((plan) => {
            const statusCfg = STATUS_CONFIG[plan.status] || STATUS_CONFIG.draft;
            const StatusIcon = statusCfg.icon;
            const isDeleting = deletingId === plan.id;

            return (
              <Card
                key={plan.id}
                className="group border-border/60 transition-colors hover:bg-muted/60 hover:border-primary/30"
              >
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-4">
                    {/* Left - clickable link to plan */}
                    <Link
                      href={`/orgs/${orgId}/deployments/${plan.id}`}
                      className="flex-1 min-w-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 rounded-md -m-1 p-1"
                      aria-label={`Open plan ${plan.name}`}
                    >
                      <div className="flex items-center gap-2.5 mb-1">
                        <div className={cn('flex items-center justify-center h-7 w-7 rounded-md shrink-0', statusCfg.bg)}>
                          <StatusIcon className={cn('h-3.5 w-3.5', statusCfg.color, plan.status === 'deploying' && 'animate-spin')} />
                        </div>
                        <h3 className="font-semibold text-sm truncate group-hover:text-primary transition-colors">{plan.name}</h3>
                        <Badge variant="outline" className="text-[10px] shrink-0">
                          {statusCfg.label}
                        </Badge>
                        <span className="flex items-center gap-1 text-xs text-muted-foreground group-hover:text-primary shrink-0 transition-colors ml-auto" aria-hidden>
                          <span className="hidden sm:inline">View details</span>
                          <ChevronRight className="h-4 w-4" />
                        </span>
                      </div>

                      {plan.description && (
                        <p className="text-xs text-muted-foreground ml-9.5 mb-2 line-clamp-1">{plan.description}</p>
                      )}

                      <div className="flex items-center gap-3 ml-9.5 text-xs text-muted-foreground">
                        {plan.schemaCount > 0 && (
                          <span className="flex items-center gap-1">
                            <Database className="h-3 w-3" />
                            {plan.schemaCount} schema
                          </span>
                        )}
                        {plan.codeCount > 0 && (
                          <span className="flex items-center gap-1">
                            <FileCode className="h-3 w-3" />
                            {plan.codeCount} code
                          </span>
                        )}
                        {plan.totalItems === 0 && (
                          <span className="text-muted-foreground/60">No items yet</span>
                        )}
                        <span className="text-border">|</span>
                        {plan.deployedAt ? (
                          <>
                            <span>{formatInTimezone(plan.deployedAt, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                            {plan.durationMs && (
                              <>
                                <span className="text-border">·</span>
                                <span className="flex items-center gap-1">
                                  <Clock className="h-3 w-3" />
                                  {formatDuration(plan.durationMs)}
                                </span>
                              </>
                            )}
                          </>
                        ) : (
                          <span>Created {formatInTimezone(plan.createdAt, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                        )}
                      </div>
                    </Link>

                    {/* Right - Menu */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0 opacity-0 group-hover:opacity-100 transition-opacity">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          disabled={isDeleting || plan.status === 'deploying'}
                          onClick={() => handleDelete(plan.id, plan.name)}
                        >
                          {isDeleting ? (
                            <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5 mr-2" />
                          )}
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Rocket className="h-5 w-5 text-primary" />
              Create Deployment Plan
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="plan-name">Plan Name</Label>
              <Input
                id="plan-name"
                placeholder="e.g., Q1 Account Migration"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="plan-desc">Description (optional)</Label>
              <Textarea
                id="plan-desc"
                placeholder="Describe what this deployment covers..."
                rows={3}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)} disabled={creating}>
              Cancel
            </Button>
            <Button onClick={handleCreate} disabled={!newName.trim() || creating}>
              {creating ? (
                <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Creating...</>
              ) : (
                <><Plus className="mr-1.5 h-3.5 w-3.5" /> Create Plan</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
