'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Rocket,
  Loader2,
  CheckCircle2,
  XCircle,
  FileEdit,
  Clock,
  AlertTriangle,
  Database,
  FileCode,
  Trash2,
  Play,
  ChevronDown,
  ChevronRight,
  Pencil,
  Check,
  X,
  Package,
  Zap,
  BarChart3,
  Plus,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useApi } from '@/hooks/useApi';
import { OrbitLoader } from '@/components/orbit-loader';
import { formatInTimezone } from '@/lib/timezone';

interface PlanItem {
  id: string;
  planId: string;
  itemType: string;
  itemName: string;
  itemKey: string;
  sortOrder: number;
  config: any;
  status: string;
  result: any;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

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
}

const ITEM_STATUS_CONFIG: Record<string, { label: string; icon: any; color: string; bg: string }> = {
  pending: { label: 'Pending', icon: Clock, color: 'text-muted-foreground', bg: 'bg-muted' },
  deploying: { label: 'Deploying', icon: Loader2, color: 'text-amber-500', bg: 'bg-amber-500/10' },
  success: { label: 'Success', icon: CheckCircle2, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
  failed: { label: 'Failed', icon: XCircle, color: 'text-red-500', bg: 'bg-red-500/10' },
  skipped: { label: 'Skipped', icon: AlertTriangle, color: 'text-muted-foreground', bg: 'bg-muted' },
};

const PLAN_STATUS_CONFIG: Record<string, { label: string; icon: any; color: string; bg: string }> = {
  draft: { label: 'Draft', icon: FileEdit, color: 'text-blue-500', bg: 'bg-blue-500/10' },
  deploying: { label: 'Deploying...', icon: Loader2, color: 'text-amber-500', bg: 'bg-amber-500/10' },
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


export default function PlanDetailPage() {
  const params = useParams();
  const router = useRouter();
  const orgId = params.orgId as string;
  const planId = params.planId as string;
  const { apiFetch, isReady } = useApi();

  const [plan, setPlan] = useState<Plan | null>(null);
  const [items, setItems] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [deploying, setDeploying] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set());
  const [editingName, setEditingName] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [removingItemId, setRemovingItemId] = useState<string | null>(null);

  const fetchPlan = useCallback(async () => {
    try {
      const data = await apiFetch(`/api/orgs/${orgId}/plans/${planId}`);
      setPlan(data.plan);
      setItems(data.items || []);
      return data.plan;
    } catch (err) {
      console.error('Failed to fetch plan:', err);
      return null;
    }
  }, [apiFetch, orgId, planId]);

  useEffect(() => {
    if (!isReady) return;
    fetchPlan().then(() => setLoading(false));
  }, [isReady, fetchPlan]);

  const toggleExpand = (itemId: string) => {
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const handleDeploy = async () => {
    if (!confirm('Deploy all items in this plan? This action will push changes to your D365 environment.')) return;
    setDeploying(true);
    try {
      const data = await apiFetch(`/api/orgs/${orgId}/plans/${planId}/deploy`, { method: 'POST' });
      setPlan(data.plan);
      setItems(data.items || []);
      // Auto-expand all items to show results
      setExpandedItems(new Set((data.items || []).map((i: PlanItem) => i.id)));
    } catch (err: any) {
      alert(err.message || 'Deployment failed');
    } finally {
      setDeploying(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm(`Delete deployment plan "${plan?.name}"? This cannot be undone.`)) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/orgs/${orgId}/plans/${planId}`, { method: 'DELETE' });
      router.push(`/orgs/${orgId}/deployments`);
    } catch (err: any) {
      alert(err.message || 'Failed to delete plan');
      setDeleting(false);
    }
  };

  const handleSaveName = async () => {
    setSavingName(true);
    try {
      const data = await apiFetch(`/api/orgs/${orgId}/plans/${planId}`, {
        method: 'PUT',
        body: JSON.stringify({ name: editName, description: editDesc }),
      });
      setPlan(data.plan);
      setEditingName(false);
    } catch (err: any) {
      alert(err.message || 'Failed to update plan');
    } finally {
      setSavingName(false);
    }
  };

  const handleRemoveItem = async (itemId: string) => {
    setRemovingItemId(itemId);
    try {
      await apiFetch(`/api/orgs/${orgId}/plans/${planId}/items/${itemId}`, { method: 'DELETE' });
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      setPlan((prev) => prev ? { ...prev, totalItems: prev.totalItems - 1 } : prev);
    } catch (err: any) {
      alert(err.message || 'Failed to remove item');
    } finally {
      setRemovingItemId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <OrbitLoader size="md" text="Loading plan..." />
      </div>
    );
  }

  if (!plan) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6">
        <Link href={`/orgs/${orgId}/deployments`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-5">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Plans
        </Link>
        <p className="text-center text-muted-foreground mt-12">Plan not found</p>
      </div>
    );
  }

  const statusCfg = PLAN_STATUS_CONFIG[plan.status] || PLAN_STATUS_CONFIG.draft;
  const StatusIcon = statusCfg.icon;
  const isDraft = plan.status === 'draft';
  const isDeployed = ['completed', 'partial', 'failed'].includes(plan.status);
  const schemaItems = items.filter((i) => i.itemType === 'schema');
  const codeItems = items.filter((i) => i.itemType === 'code');

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6">
      {/* Back Link */}
      <Link
        href={`/orgs/${orgId}/deployments`}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-5"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Plans
      </Link>

      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div className="flex-1 min-w-0">
          {editingName ? (
            <div className="space-y-2 max-w-md">
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="text-lg font-bold"
                autoFocus
                onKeyDown={(e) => e.key === 'Enter' && handleSaveName()}
              />
              <Input
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                placeholder="Description (optional)"
                className="text-sm"
              />
              <div className="flex items-center gap-2">
                <Button size="sm" onClick={handleSaveName} disabled={savingName || !editName.trim()}>
                  {savingName ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditingName(false)}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2.5">
                <h1 className="text-2xl font-bold tracking-tight">{plan.name}</h1>
                {isDraft && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    onClick={() => {
                      setEditName(plan.name);
                      setEditDesc(plan.description || '');
                      setEditingName(true);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
              {plan.description && (
                <p className="text-sm text-muted-foreground mt-1">{plan.description}</p>
              )}
              {isDeployed && plan.deployedAt && (
                <p className="text-xs text-muted-foreground mt-2">
                  Deployed {formatInTimezone(plan.deployedAt, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  {plan.durationMs != null && <> · Duration: {formatDuration(plan.durationMs)}</>}
                </p>
              )}
            </>
          )}
        </div>

        {/* Status Badge */}
        <div className={cn('flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium', statusCfg.bg, statusCfg.color)}>
          <StatusIcon className={cn('h-4 w-4', plan.status === 'deploying' && 'animate-spin')} />
          {statusCfg.label}
        </div>
      </div>

      {/* Results Summary (for deployed plans) */}
      {isDeployed && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          {[
            { label: 'Total Items', value: plan.totalItems, icon: Package, color: 'text-foreground', bg: 'bg-muted' },
            { label: 'Succeeded', value: plan.completedItems, icon: CheckCircle2, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
            { label: 'Failed', value: plan.failedItems, icon: XCircle, color: 'text-red-500', bg: 'bg-red-500/10' },
            { label: 'Duration', value: plan.durationMs ? formatDuration(plan.durationMs) : '—', icon: Clock, color: 'text-blue-500', bg: 'bg-blue-500/10' },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <Card key={stat.label} className="border-border/60">
                <CardContent className="p-4">
                  <div className="flex items-center gap-3">
                    <div className={cn('flex items-center justify-center h-9 w-9 rounded-lg shrink-0', stat.bg)}>
                      <Icon className={cn('h-4 w-4', stat.color)} />
                    </div>
                    <div>
                      <p className={cn('text-xl font-bold tabular-nums leading-none', stat.color)}>
                        {stat.value}
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-1">{stat.label}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Item Sections */}
      {items.length === 0 ? (
        <Card className="border-border/60 border-dashed mb-6">
          <CardContent className="py-16 text-center">
            <Package className="h-10 w-10 mx-auto text-muted-foreground/50 mb-3" />
            <h3 className="text-sm font-medium mb-1">No items in this plan</h3>
            <p className="text-xs text-muted-foreground mb-4">
              Add schema mappings or code conversions from the Code Converter
            </p>
            <Button size="sm" asChild>
              <Link href={`/orgs/${orgId}/convert?planId=${planId}`}>
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Items
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Schema Items */}
          {schemaItems.length > 0 && (
            <div className="mb-6">
              <h2 className="flex items-center gap-2 text-sm font-semibold mb-3">
                <Database className="h-4 w-4 text-blue-500" />
                Schema Items ({schemaItems.length})
              </h2>
              <div className="space-y-2">
                {schemaItems.map((item) => (
                  <ItemCard
                    key={item.id}
                    item={item}
                    isDraft={isDraft}
                    expanded={expandedItems.has(item.id)}
                    onToggle={() => toggleExpand(item.id)}
                    onRemove={() => handleRemoveItem(item.id)}
                    removing={removingItemId === item.id}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Code Items */}
          {codeItems.length > 0 && (
            <div className="mb-6">
              <h2 className="flex items-center gap-2 text-sm font-semibold mb-3">
                <FileCode className="h-4 w-4 text-violet-500" />
                Code Items ({codeItems.length})
              </h2>
              <div className="space-y-2">
                {codeItems.map((item) => (
                  <ItemCard
                    key={item.id}
                    item={item}
                    isDraft={isDraft}
                    expanded={expandedItems.has(item.id)}
                    onToggle={() => toggleExpand(item.id)}
                    onRemove={() => handleRemoveItem(item.id)}
                    removing={removingItemId === item.id}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Action Bar */}
      <Card className="border-border/60 sticky bottom-4">
        <CardContent className="p-4">
          <div className="flex items-center justify-between">
            <div className="text-sm text-muted-foreground">
              {items.length} item{items.length !== 1 ? 's' : ''} in plan
              {schemaItems.length > 0 && <> · {schemaItems.length} schema</>}
              {codeItems.length > 0 && <> · {codeItems.length} code</>}
            </div>
            <div className="flex items-center gap-2">
              {isDraft && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={handleDelete}
                    disabled={deleting}
                  >
                    {deleting ? (
                      <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Deleting...</>
                    ) : (
                      <><Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete Plan</>
                    )}
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/orgs/${orgId}/convert?planId=${planId}`}>
                      <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Items
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleDeploy}
                    disabled={deploying || items.length === 0}
                  >
                    {deploying ? (
                      <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Deploying...</>
                    ) : (
                      <><Rocket className="mr-1.5 h-3.5 w-3.5" /> Deploy All</>
                    )}
                  </Button>
                </>
              )}
              {isDeployed && (
                <Button size="sm" variant="outline" asChild>
                  <Link href={`/orgs/${orgId}/deployments`}>
                    <BarChart3 className="mr-1.5 h-3.5 w-3.5" /> View All Plans
                  </Link>
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/* ─── Item Card Component ─── */

function ItemCard({
  item,
  isDraft,
  expanded,
  onToggle,
  onRemove,
  removing,
}: {
  item: PlanItem;
  isDraft: boolean;
  expanded: boolean;
  onToggle: () => void;
  onRemove: () => void;
  removing: boolean;
}) {
  const statusCfg = ITEM_STATUS_CONFIG[item.status] || ITEM_STATUS_CONFIG.pending;
  const StatusIcon = statusCfg.icon;
  const isSchema = item.itemType === 'schema';
  const config = item.config;

  // Schema field counts
  const fieldCount = isSchema ? (config?.fields?.length || 0) : 0;
  const resultFieldsDeployed = item.result?.fieldsDeployed || item.result?.fields_deployed || 0;
  const resultFieldsErrored = item.result?.fieldsErrored || item.result?.fields_errored || 0;
  const resultFieldsSkipped = item.result?.fieldsSkipped || item.result?.fields_skipped || 0;

  // Code info
  const componentType = !isSchema ? (config?.componentType || 'Code') : '';
  const targetLanguage = !isSchema ? (config?.targetLanguage || 'C#') : '';

  return (
    <Card className="border-border/60">
      <CardContent className="p-0">
        {/* Main row */}
        <div
          className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-muted/30 transition-colors"
          onClick={onToggle}
        >
          {/* Expand chevron */}
          <div className="shrink-0">
            {expanded ? (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            )}
          </div>

          {/* Status icon */}
          <div className={cn('flex items-center justify-center h-7 w-7 rounded-md shrink-0', statusCfg.bg)}>
            <StatusIcon className={cn('h-3.5 w-3.5', statusCfg.color, item.status === 'deploying' && 'animate-spin')} />
          </div>

          {/* Item info */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-medium text-sm">{item.itemName}</span>
              {isSchema && config?.entityLogicalName && (
                <>
                  <span className="text-muted-foreground text-xs">→</span>
                  <span className="text-xs font-mono text-muted-foreground">{config.entityLogicalName}</span>
                </>
              )}
            </div>
          </div>

          {/* Meta info */}
          <div className="flex items-center gap-3 shrink-0 text-xs text-muted-foreground">
            {isSchema && (
              <span>{fieldCount} field{fieldCount !== 1 ? 's' : ''}</span>
            )}
            {!isSchema && (
              <span>{componentType} → {targetLanguage}</span>
            )}
            <Badge variant="outline" className={cn('text-[10px]', statusCfg.color)}>
              {statusCfg.label}
            </Badge>
          </div>

          {/* Remove button (draft only) */}
          {isDraft && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 shrink-0 text-muted-foreground hover:text-destructive"
              onClick={(e) => { e.stopPropagation(); onRemove(); }}
              disabled={removing}
            >
              {removing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            </Button>
          )}
        </div>

        {/* Expanded detail */}
        {expanded && (
          <div className="border-t border-border/60 px-4 py-3 bg-muted/20">
            {isSchema ? (
              <SchemaItemDetail
                item={item}
                config={config}
                fieldCount={fieldCount}
                resultFieldsDeployed={resultFieldsDeployed}
                resultFieldsErrored={resultFieldsErrored}
                resultFieldsSkipped={resultFieldsSkipped}
              />
            ) : (
              <CodeItemDetail item={item} config={config} />
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ─── Schema Item Detail ─── */

function SchemaItemDetail({
  item,
  config,
  fieldCount,
  resultFieldsDeployed,
  resultFieldsErrored,
  resultFieldsSkipped,
}: {
  item: PlanItem;
  config: any;
  fieldCount: number;
  resultFieldsDeployed: number;
  resultFieldsErrored: number;
  resultFieldsSkipped: number;
}) {
  const isDeployed = item.status === 'success' || item.status === 'failed';

  return (
    <div className="space-y-3">
      {/* Entity Info */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        <div>
          <span className="text-muted-foreground">Entity</span>
          <p className="font-mono font-medium mt-0.5">{config?.entityLogicalName || '—'}</p>
        </div>
        <div>
          <span className="text-muted-foreground">Display Name</span>
          <p className="font-medium mt-0.5">{config?.entityDisplayName || '—'}</p>
        </div>
        <div>
          <span className="text-muted-foreground">Custom Entity</span>
          <p className="font-medium mt-0.5">{config?.isCustomEntity ? 'Yes' : 'No'}</p>
        </div>
        <div>
          <span className="text-muted-foreground">Total Fields</span>
          <p className="font-medium mt-0.5">{fieldCount}</p>
        </div>
      </div>

      {/* Deployment Results */}
      {isDeployed && (
        <div className="flex items-center gap-4 pt-2 border-t border-border/40 text-xs">
          <span className="flex items-center gap-1 text-emerald-500">
            <CheckCircle2 className="h-3 w-3" />
            {resultFieldsDeployed} deployed
          </span>
          {resultFieldsErrored > 0 && (
            <span className="flex items-center gap-1 text-red-500">
              <XCircle className="h-3 w-3" />
              {resultFieldsErrored} errored
            </span>
          )}
          {resultFieldsSkipped > 0 && (
            <span className="flex items-center gap-1 text-muted-foreground">
              <AlertTriangle className="h-3 w-3" />
              {resultFieldsSkipped} skipped
            </span>
          )}
        </div>
      )}

      {/* Error message */}
      {item.errorMessage && (
        <div className="p-2.5 rounded-md bg-red-500/10 border border-red-500/20 text-xs text-red-500">
          {item.errorMessage}
        </div>
      )}

      {/* Field list */}
      {config?.fields && config.fields.length > 0 && (
        <div className="pt-2 border-t border-border/40">
          <p className="text-xs text-muted-foreground mb-2">Fields ({config.fields.length})</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-1 max-h-48 overflow-y-auto">
            {config.fields.map((field: any, idx: number) => (
              <div
                key={idx}
                className="flex items-center justify-between px-2 py-1 rounded text-xs bg-background"
              >
                <span className="font-mono truncate">{field.sfFieldName || field.logicalName || field.name || `Field ${idx + 1}`}</span>
                <span className="text-muted-foreground ml-2 shrink-0">{field.d365Type || field.type || ''}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── Code Item Detail ─── */

function CodeItemDetail({ item, config }: { item: PlanItem; config: any }) {
  return (
    <div className="space-y-3">
      {/* Code Info */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        <div>
          <span className="text-muted-foreground">Component</span>
          <p className="font-medium mt-0.5">{config?.componentName || item.itemName}</p>
        </div>
        <div>
          <span className="text-muted-foreground">Type</span>
          <p className="font-medium mt-0.5">{config?.componentType || 'Code'}</p>
        </div>
        <div>
          <span className="text-muted-foreground">Target Language</span>
          <p className="font-medium mt-0.5">{config?.targetLanguage || 'C#'}</p>
        </div>
        <div>
          <span className="text-muted-foreground">Status</span>
          <p className="font-medium mt-0.5 capitalize">{item.status}</p>
        </div>
      </div>

      {/* Result message */}
      {item.result?.message && (
        <div className={cn(
          'p-2.5 rounded-md text-xs border',
          item.status === 'success' ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400' : 'bg-red-500/10 border-red-500/20 text-red-500'
        )}>
          {item.result.message}
        </div>
      )}

      {/* Error message */}
      {item.errorMessage && (
        <div className="p-2.5 rounded-md bg-red-500/10 border border-red-500/20 text-xs text-red-500">
          {item.errorMessage}
        </div>
      )}

      {/* Source code preview */}
      {config?.sourceCode && (
        <div className="pt-2 border-t border-border/40">
          <p className="text-xs text-muted-foreground mb-2">Source Code Preview</p>
          <pre className="p-3 rounded-md bg-background text-xs font-mono overflow-x-auto max-h-36 border border-border/60">
            {config.sourceCode.substring(0, 500)}{config.sourceCode.length > 500 ? '...' : ''}
          </pre>
        </div>
      )}

      {/* Converted code preview */}
      {config?.convertedCode && (
        <div className="pt-2 border-t border-border/40">
          <p className="text-xs text-muted-foreground mb-2">Converted Code Preview</p>
          <pre className="p-3 rounded-md bg-background text-xs font-mono overflow-x-auto max-h-36 border border-border/60">
            {config.convertedCode.substring(0, 500)}{config.convertedCode.length > 500 ? '...' : ''}
          </pre>
        </div>
      )}
    </div>
  );
}
