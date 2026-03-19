'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Bot,
  Database,
  Trash2,
  Loader2,
  Play,
  ExternalLink,
  ArrowRightLeft,
  Cloud,
  ArrowRight,
  FileDown,
  Eraser,
  Rocket,
  BarChart3,
  CheckCircle2,
  Clock,
  AlertCircle,
  Zap,
  FileCode,
  GitBranch,
  Workflow,
  ShieldCheck,
  Component,
  Flame,
  RefreshCw,
  Layers,
  HelpCircle,
  BookOpen,
  Map,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { cn } from '@/lib/utils';
import { useApi } from '@/hooks/useApi';
import { useApiToken } from '@/hooks/useApiToken';
import { useConnections } from '@/hooks/useConnections';
import { ExtractConfigPanel } from '@/components/extract-config-panel';
import { ConnectOrgForm } from '@/components/connect-org-form';
import { OrbitLoader } from '@/components/orbit-loader';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatInTimezone } from '@/lib/timezone';
import { toast } from 'sonner';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001';

const TARGET_CRM_LABELS: Record<string, string> = {
  dynamics365: 'Microsoft Dynamics 365',
  hubspot: 'HubSpot CRM',
  zoho: 'Zoho CRM',
  pipedrive: 'Pipedrive',
  freshsales: 'Freshsales',
};

interface OrgDetails {
  id: string;
  orgName: string;
  orgId: string;
  instanceUrl: string;
  connectionStatus: string;
  metadataStatus: string;
  lastSyncAt: string | null;
  targetCrmId: string | null;
  targetConnectionStatus: string | null;
  metadata?: {
    objectCount: number;
    fieldCount: number;
    apexClassCount: number;
    triggerCount: number;
    flowCount: number;
    validationRuleCount?: number;
    lwcCount?: number;
    auraCount?: number;
  };
}

// Metadata stat card config with help tooltips (Salesforce terminology)
const STAT_CONFIG = [
  { key: 'objectCount', label: 'Objects', icon: Database, color: 'text-blue-500', bg: 'bg-blue-500/10', help: 'Custom and standard Salesforce objects (e.g. Account, Contact) in this org.' },
  { key: 'fieldCount', label: 'Fields', icon: GitBranch, color: 'text-violet-500', bg: 'bg-violet-500/10', help: 'Total fields across all objects, including custom and standard.' },
  { key: 'apexClassCount', label: 'Apex Classes', icon: FileCode, color: 'text-sky-500', bg: 'bg-sky-500/10', help: "Custom code written in Apex, Salesforce's Java-like language for backend logic." },
  { key: 'triggerCount', label: 'Triggers', icon: Zap, color: 'text-amber-500', bg: 'bg-amber-500/10', help: 'Apex triggers that run automatically on record create, update, or delete.' },
  { key: 'flowCount', label: 'Flows', icon: Workflow, color: 'text-emerald-500', bg: 'bg-emerald-500/10', help: 'Automation flows (Screen, Record-Triggered, etc.) that guide users or automate processes.' },
  { key: 'validationRuleCount', label: 'Validation Rules', icon: ShieldCheck, color: 'text-rose-500', bg: 'bg-rose-500/10', help: 'Rules that prevent invalid data from being saved on a record.' },
  { key: 'lwcCount', label: 'LWC', icon: Component, color: 'text-purple-500', bg: 'bg-purple-500/10', help: 'Lightning Web Components — modern, standards-based UI components for Salesforce.' },
  { key: 'auraCount', label: 'Aura', icon: Flame, color: 'text-orange-500', bg: 'bg-orange-500/10', help: 'Aura components — older Salesforce UI framework; many apps still use them.' },
] as const;

function statusIcon(status: string) {
  switch (status) {
    case 'connected':
    case 'completed':
      return <CheckCircle2 className="h-4 w-4 text-emerald-500" />;
    case 'extracting':
      return <Loader2 className="h-4 w-4 text-blue-500 animate-spin" />;
    case 'error':
      return <AlertCircle className="h-4 w-4 text-destructive" />;
    default:
      return <Clock className="h-4 w-4 text-muted-foreground" />;
  }
}

function statusLabel(status: string) {
  switch (status) {
    case 'connected': return 'Connected';
    case 'completed': return 'Completed';
    case 'extracting': return 'Extracting...';
    case 'pending': return 'Pending';
    case 'error': return 'Error';
    default: return status;
  }
}

export default function OrgDetailsPage() {
  const params = useParams();
  const router = useRouter();
  const orgId = params.orgId as string;
  const { apiFetch, isReady } = useApi();
  const apiToken = useApiToken();
  const { hasLLM, hasVector, loading: connectionsLoading } = useConnections();
  const [org, setOrg] = useState<OrgDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [syncingData, setSyncingData] = useState(false);
  const [indexingQdrant, setIndexingQdrant] = useState(false);
  const [checkingQdrantStatus, setCheckingQdrantStatus] = useState(false);
  const [dataSyncStatus, setDataSyncStatus] = useState<{ status: string; lastSyncedAt: string | null; objectCount: number } | null>(null);
  const [extractionPhase, setExtractionPhase] = useState<string | null>(null);
  const [extractionProgress, setExtractionProgress] = useState<number | null>(null);
  const [showStuckBanner, setShowStuckBanner] = useState(false);
  const [stoppingExtraction, setStoppingExtraction] = useState(false);
  const [existingObjectNames, setExistingObjectNames] = useState<string[]>([]);
  const [reconnectModalOpen, setReconnectModalOpen] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stuckBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchOrg = useCallback(async () => {
    try {
      const data = await apiFetch(`/api/orgs/${orgId}`);
      setOrg(data);
      return data;
    } catch (error) {
      console.error('Failed to fetch org:', error);
      return null;
    }
  }, [apiFetch, orgId]);

  const fetchDataSyncStatus = useCallback(async () => {
    try {
      const data = await apiFetch(`/api/orgs/${orgId}/sync-status`);
      setDataSyncStatus({
        status: data.status || 'pending',
        lastSyncedAt: data.lastSyncedAt ?? null,
        objectCount: data.objectCount ?? 0,
      });
      return data;
    } catch {
      return null;
    }
  }, [apiFetch, orgId]);

  useEffect(() => {
    if (!isReady) return;
    fetchOrg().then((data) => {
      setLoading(false);
      if (data && data.metadataStatus === 'extracting') {
        startPolling();
      }
    });
    return () => stopPolling();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, fetchOrg]);

  useEffect(() => {
    if (!isReady || !orgId) return;
    fetchDataSyncStatus();
  }, [isReady, orgId, fetchDataSyncStatus]);

  // Load prior object names (for extract config object filter suggestions)
  useEffect(() => {
    if (!isReady || !orgId) return;
    apiFetch(`/api/orgs/${orgId}/object-names`)
      .then((d: any) => { if (Array.isArray(d?.objects)) setExistingObjectNames(d.objects); })
      .catch(() => {});
  }, [isReady, orgId]);

  const fetchStatus = useCallback(async () => {
    try {
      const statusData = await apiFetch(`/api/orgs/${orgId}/status`);
      if (statusData.extractionPhase != null) setExtractionPhase(statusData.extractionPhase);
      if (typeof statusData.extractionProgress === 'number') setExtractionProgress(statusData.extractionProgress);
      if (statusData.status !== 'extracting') {
        stopPolling();
        setExtracting(false);
        setExtractionPhase(null);
        setExtractionProgress(null);
        setShowStuckBanner(false);
        if (statusData.status === 'completed') {
          toast.success('Metadata extraction completed');
        } else if (statusData.status === 'error') {
          toast.error('Metadata extraction failed', {
            description: statusData.error || 'An error occurred during extraction.',
          });
        }
        fetchOrg();
      }
    } catch {
      stopPolling();
    }
  }, [apiFetch, orgId]);

  const EXTRACTION_STUCK_MS = 10 * 60 * 1000; // 10 minutes

  const startPolling = () => {
    if (pollRef.current) return;
    if (stuckBannerTimerRef.current) {
      clearTimeout(stuckBannerTimerRef.current);
      stuckBannerTimerRef.current = null;
    }
    stuckBannerTimerRef.current = setTimeout(() => setShowStuckBanner(true), EXTRACTION_STUCK_MS);
    fetchStatus(); // immediate first fetch for phase/progress
    pollRef.current = setInterval(fetchStatus, 3000);
  };

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (stuckBannerTimerRef.current) {
      clearTimeout(stuckBannerTimerRef.current);
      stuckBannerTimerRef.current = null;
    }
  };

  const handleExtract = async () => {
    setExtracting(true);
    setExtractionPhase(null);
    setExtractionProgress(null);
    try {
      await apiFetch(`/api/orgs/${orgId}/extract`, { method: 'POST' });
      setOrg((prev) => prev ? { ...prev, metadataStatus: 'extracting' } : prev);
      startPolling();
    } catch (error: any) {
      console.error('Failed to start extraction:', error);
      setExtracting(false);
      toast.error('Metadata extraction failed', {
        description: error?.message || 'Failed to start metadata extraction. Please try again.',
      });
    }
  };

  const handleStopExtraction = async () => {
    setStoppingExtraction(true);
    try {
      await apiFetch(`/api/orgs/${orgId}/extract/mark-failed`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Stopped by user (extraction appeared stuck).' }),
      });
      stopPolling();
      setExtracting(false);
      setExtractionPhase(null);
      setExtractionProgress(null);
      setShowStuckBanner(false);
      await fetchOrg();
      toast.error('Extraction stopped', {
        description: 'You marked the extraction as failed. You can try again with "Extract Metadata".',
      });
    } catch (error: any) {
      toast.error('Failed to stop extraction', {
        description: error?.message || 'Please try again.',
      });
    } finally {
      setStoppingExtraction(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm(`Delete "${org?.orgName || org?.orgId}"? This will remove all metadata and chat history.`)) {
      return;
    }
    setDeleting(true);
    try {
      await apiFetch(`/api/orgs/${orgId}`, { method: 'DELETE' });
      router.push('/dashboard');
    } catch (error) {
      console.error('Failed to delete org:', error);
      alert('Failed to delete org.');
      setDeleting(false);
    }
  };

  const handleGenerateReport = async () => {
    setGeneratingReport(true);
    try {
      const res = await fetch(`${API_URL}/api/orgs/${orgId}/report`, {
        headers: {
          Authorization: `Bearer ${apiToken}`,
        },
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Failed to generate report' }));
        throw new Error(err.error || 'Failed to generate report');
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Migration_Assessment_${(org?.orgName || org?.orgId || 'report').replace(/[^a-zA-Z0-9]/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (error: any) {
      console.error('Failed to generate report:', error);
      alert(error.message || 'Failed to generate report');
    } finally {
      setGeneratingReport(false);
    }
  };

  const handleClearMetadata = async () => {
    if (!confirm('Clear all extracted metadata? You will need to re-extract afterwards.')) return;
    setClearing(true);
    try {
      await apiFetch(`/api/orgs/${orgId}/metadata`, { method: 'DELETE' });
      await fetchOrg();
    } catch (error: any) {
      console.error('Failed to clear metadata:', error);
      alert(error.message || 'Failed to clear metadata');
    } finally {
      setClearing(false);
    }
  };

  const handleSyncDatabase = async () => {
    setSyncingData(true);
    try {
      await apiFetch(`/api/orgs/${orgId}/sync-data`, { method: 'POST' });
      await fetchDataSyncStatus();
      toast.success('Data sync completed');
    } catch (error: any) {
      console.error('Failed to sync database:', error);
      toast.error('Data sync failed', {
        description: error?.message || 'Failed to sync database.',
      });
    } finally {
      setSyncingData(false);
    }
  };

  const handleIndexToQdrant = async () => {
    setIndexingQdrant(true);
    try {
      const data = await apiFetch(`/api/orgs/${orgId}/index-qdrant`, { method: 'POST' });
      const duration = data.durationMs != null ? ` (${(data.durationMs / 1000).toFixed(1)}s)` : '';
      const names = data.collectionNames
        ? `${data.collectionNames.metadata}, ${data.collectionNames.wisdom}`
        : 'metadata_<org_slug>_<id>, wisdom_<org_slug>_<id>';
      // Only suppress 404/"not found" for delete errors (expected when collection doesn't exist yet).
      // Metadata and wisdom errors are always surfaced so the user sees a real diagnosis.
      const isHarmlessDelete = (e: string | null | undefined) =>
        e != null && (e.includes('404') || e.toLowerCase().includes('not found'));
      const errors = [
        isHarmlessDelete(data.deleteError) ? null : data.deleteError,
        data.metadataError,
        data.wisdomError,
      ].filter(Boolean) as string[];
      const hasSuccess = data.metadataIndexed || data.wisdomIndexed;
      const dashboardUrl = data.qdrantDashboardUrl || 'http://localhost:6333/dashboard';

      if (hasSuccess) {
        const verified = data.collectionsVerified === true;
        const hint = verified
          ? ` Open ${dashboardUrl} to view.`
          : ` Collections not found in Qdrant — start Qdrant first: \`docker compose -f docker/docker-compose.dev.yml up -d qdrant\`, then run Index again. Open ${dashboardUrl}.`;
        const emailNote = data.notificationSent ? ' A notification email was sent to your inbox.' : '';
        toast.success(verified ? 'Index to Vector completed' : 'Index to Vector completed (verify collections)', {
          description: `Metadata: ${data.metadataIndexed ? 'yes' : 'no'}, Sense objects: ${data.wisdomIndexed ?? 0}. Collections: ${names}.${hint}${emailNote}${errors.length ? ` (${errors.join('; ')})` : ''}`,
          duration: verified ? 5000 : 8000,
        });
      } else if (errors.length) {
        toast.error('Index to Vector had issues', {
          description: `${errors.join('; ')}. Expected collections: ${names}. Ensure AI service (port 8001) is running and your Connect Vector config is set (Settings → Connectors).`,
          duration: 6000,
        });
      } else {
        toast.info('No data to index', {
          description: data.hint || 'Run Extract Metadata and Sync Database for this org first, then run Index to Vector again. Set a default in Connect Vector if you have multiple configs.',
          duration: 5000,
        });
      }
    } catch (error: any) {
      console.error('Index to Vector failed:', error);
      const msg = error?.message || error?.error || 'Is the AI service running? Start it with pnpm dev:ai. Set up Connect Vector (Qdrant/Pinecone) and try again.';
      toast.error('Index to Vector failed', {
        description: msg,
        duration: 6000,
      });
    } finally {
      setIndexingQdrant(false);
    }
  };

  const handleCheckQdrantStatus = async () => {
    setCheckingQdrantStatus(true);
    try {
      const data = await apiFetch(`/api/orgs/${orgId}/qdrant-status`);
      const names = data.expectedCollectionNames
        ? `${data.expectedCollectionNames.metadata}, ${data.expectedCollectionNames.wisdom}`
        : 'metadata_<org_slug>_<id>, wisdom_<org_slug>_<id>';
      const dashboardUrl = data.qdrantDashboardUrl || 'http://localhost:6333/dashboard';
      if (data.aiServiceReachable) {
        const isUserVector = data.usedUserVector === true;
        const storeLabel = isUserVector ? 'your vector store (Connect Vector)' : 'Qdrant';
        if (data.collectionsExist) {
          toast.success('Vector status', {
            description: `AI service and ${storeLabel} OK. Collections: ${(data.actualCollections || []).join(', ')}. Open ${dashboardUrl}.`,
            duration: 5000,
          });
        } else if ((data.actualCollections || []).length === 0) {
          toast.warning('Vector status', {
            description: isUserVector
              ? `AI service reachable but ${storeLabel} has no collections yet. Run "Index to Vector" to create them. Open ${dashboardUrl}.`
              : `AI service reachable but ${storeLabel} has no collections. Start Qdrant (docker compose -f docker/docker-compose.dev.yml up -d qdrant) then run "Index to Vector". Open ${dashboardUrl}.`,
            duration: 8000,
          });
        } else {
          toast.info('Vector status', {
            description: `Expected: ${names}. Found: ${(data.actualCollections || []).join(', ')}. Run "Index to Vector" to create missing collections. Open ${dashboardUrl}.`,
            duration: 6000,
          });
        }
      } else {
        toast.error('Vector status', {
          description: data.message || `AI service not reachable. Start it with pnpm dev:ai. Expected collections: ${names}.`,
          duration: 6000,
        });
      }
    } catch (e: any) {
      toast.error('Vector status', { description: e?.message || 'Failed to check status.', duration: 4000 });
    } finally {
      setCheckingQdrantStatus(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <OrbitLoader size="md" text="Loading org..." />
      </div>
    );
  }

  if (!org) {
    return (
      <div className="p-4 sm:p-8 text-center">
        <p>Org not found</p>
      </div>
    );
  }

  const isExtracting = extracting || org.metadataStatus === 'extracting';

  return (
    <div>
      {/* Header band — Gruveon style */}
      <div className="orbit-page-header">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-5">
          <Link
            href="/shift"
            className="inline-flex items-center gap-1.5 text-sm text-orbit-emerald hover:text-orbit-teal transition-colors mb-4 min-h-[44px] items-center"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Shift
          </Link>
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="flex-1 min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight break-words">{org.orgName || org.orgId}</h1>
          <div className="flex items-center gap-3 mt-1.5 text-sm text-muted-foreground">
            {org.orgName && <span className="font-mono text-xs">{org.orgId}</span>}
            <span className="text-border">|</span>
            <a
              href={org.instanceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-orbit-emerald hover:text-orbit-teal transition-colors"
            >
              <ExternalLink className="h-3 w-3" />
              {org.instanceUrl.replace(/^https?:\/\//, '')}
            </a>
          </div>
          {/* Migration Flow */}
          {org.targetCrmId && (
            <div className="flex items-center gap-2 mt-3">
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 text-xs font-medium">
                <Cloud className="h-3 w-3" />
                Salesforce
              </div>
              <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-medium">
                <Zap className="h-3 w-3" />
                {TARGET_CRM_LABELS[org.targetCrmId] || org.targetCrmId}
              </div>
            </div>
          )}
        </div>

        {/* Danger Zone */}
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive hover:text-destructive hover:bg-destructive/10 min-h-[44px] sm:min-h-8 shrink-0"
          onClick={handleDelete}
          disabled={deleting}
        >
          {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
        </Button>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6">
      {/* ─── Status Cards (with help tooltips) ─── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Card className="border-border/60 cursor-help" title="Salesforce connection status for this org.">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Connection</span>
              {statusIcon(org.connectionStatus)}
            </div>
            <p className="text-sm font-semibold mt-2">{statusLabel(org.connectionStatus)}</p>
          </CardContent>
        </Card>
        <Card className="border-border/60 cursor-help" title="Whether metadata (objects, fields, code, etc.) has been extracted from Salesforce.">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Metadata</span>
              {statusIcon(isExtracting ? 'extracting' : org.metadataStatus)}
            </div>
            <p className="text-sm font-semibold mt-2">
              {statusLabel(isExtracting ? 'extracting' : org.metadataStatus)}
              {isExtracting && extractionProgress != null && (
                <span className="ml-1.5 font-medium tabular-nums text-muted-foreground">{extractionProgress}%</span>
              )}
            </p>
          </CardContent>
        </Card>
        <Card className="border-border/60 cursor-help" title="Target CRM system for migration (e.g. Dynamics 365). Connection status shown here.">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Target CRM</span>
              {org.targetConnectionStatus ? statusIcon(org.targetConnectionStatus) : <Clock className="h-4 w-4 text-muted-foreground" />}
            </div>
            <p className="text-sm font-semibold mt-2 truncate">
              {org.targetCrmId ? (TARGET_CRM_LABELS[org.targetCrmId] || org.targetCrmId) : 'Not configured'}
            </p>
          </CardContent>
        </Card>
        <Card className="border-border/60 cursor-help" title="When Salesforce data was last synced into the app database.">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Last Sync</span>
              <Clock className="h-4 w-4 text-muted-foreground" />
            </div>
            <p className="text-sm font-semibold mt-2">
              {formatInTimezone(org.lastSyncAt, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* ─── Reconnect banner (shown when Salesforce auth is broken) ─── */}
      {org.connectionStatus !== 'connected' && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Salesforce connection not established</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 mt-2">
            <span>Re-authorize this org to restore the Salesforce connection and enable metadata extraction.</span>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0 border-destructive/50 text-destructive hover:bg-destructive/10"
              onClick={() => setReconnectModalOpen(true)}
            >
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              Reconnect Salesforce
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Stuck extraction banner */}
      {isExtracting && showStuckBanner && (
        <Alert variant="destructive" className="mb-6">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Extraction is taking longer than usual</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 mt-2">
            <span>It may be stuck. You can stop and try again, or wait (extraction will auto-fail after 20 minutes).</span>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 border-destructive/50 text-destructive hover:bg-destructive/10"
              onClick={handleStopExtraction}
              disabled={stoppingExtraction}
            >
              {stoppingExtraction ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Stop extraction'}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* ─── Numbered Step Workflow ─── */}
      <div className="mb-6 space-y-3">

        {/* Step 1: Configure Extract Settings */}
        <Card className="border-border/60">
          <CardContent className="p-4">
            <div className="flex items-start gap-3">
              <span className="flex-shrink-0 inline-flex items-center justify-center h-6 w-6 rounded-full bg-primary text-primary-foreground text-xs font-bold">1</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold">Configure the Extract Settings</p>
                <p className="text-xs text-muted-foreground mt-0.5 mb-3">Choose which metadata types to extract from Salesforce. You can update this anytime.</p>
                <ExtractConfigPanel orgId={org.id} apiFetch={apiFetch} existingObjectNames={existingObjectNames} />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Step 2: Extract the Metadata */}
        <Card className="border-border/60">
          <CardContent className="p-4">
            <div className="flex items-start gap-3">
              <span className="flex-shrink-0 inline-flex items-center justify-center h-6 w-6 rounded-full bg-primary text-primary-foreground text-xs font-bold">2</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold">Extract the Metadata</p>
                <p className="text-xs text-muted-foreground mt-0.5 mb-3">Pull selected Salesforce metadata into the local database. Uses the configuration set in Step 1.</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant={isExtracting ? 'default' : org.metadataStatus === 'completed' ? 'outline' : 'default'}
                    onClick={handleExtract}
                    disabled={isExtracting || org.connectionStatus !== 'connected'}
                    title={org.connectionStatus !== 'connected' ? 'Salesforce is not connected. Click "Reconnect Salesforce" above to re-authorize.' : undefined}
                  >
                    {isExtracting ? (
                      <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin shrink-0" />Extracting{extractionProgress != null ? ` ${extractionProgress}%` : '...'}</>
                    ) : (
                      <><Play className="mr-1.5 h-3.5 w-3.5" />{org.metadataStatus === 'completed' ? 'Re-Extract' : 'Extract Metadata'}</>
                    )}
                  </Button>
                  {isExtracting && (
                    <Button size="sm" variant="outline" className="border-destructive/50 text-destructive hover:bg-destructive/10" onClick={handleStopExtraction} disabled={stoppingExtraction}>
                      {stoppingExtraction ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Stop extraction'}
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={handleClearMetadata} disabled={clearing || org.metadataStatus !== 'completed'}>
                    {clearing ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />Clearing...</> : <><Eraser className="mr-1.5 h-3.5 w-3.5" />Clear Metadata</>}
                  </Button>
                  <Button
                    size="sm"
                    variant={generatingReport ? 'default' : 'ghost'}
                    onClick={handleGenerateReport}
                    disabled={generatingReport || org.metadataStatus !== 'completed'}
                    title="Generate migration assessment PDF report"
                  >
                    {generatingReport ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />Generating...</> : <><FileDown className="mr-1.5 h-3.5 w-3.5" />Report</>}
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Step 3: Index the Metadata */}
        <Card className="border-border/60">
          <CardContent className="p-4">
            <div className="flex items-start gap-3">
              <span className="flex-shrink-0 inline-flex items-center justify-center h-6 w-6 rounded-full bg-primary text-primary-foreground text-xs font-bold">3</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold">Index the Metadata</p>
                <p className="text-xs text-muted-foreground mt-0.5 mb-3">Index extracted metadata into the vector store to enable semantic AI search and Agent Chat.</p>
                {!connectionsLoading && !hasVector && (
                  <Alert className="mb-2 py-2 border-amber-300 bg-amber-50/50 dark:bg-amber-900/10">
                    <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                    <AlertDescription className="text-xs text-amber-700 dark:text-amber-400">
                      <Link href="/vector" className="font-semibold underline">Connect a Vector database</Link> first to enable indexing.
                    </AlertDescription>
                  </Alert>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant={indexingQdrant ? 'default' : org.metadataStatus === 'completed' && hasVector ? 'default' : 'outline'}
                    onClick={handleIndexToQdrant}
                    disabled={indexingQdrant || org.metadataStatus !== 'completed' || !hasVector}
                    title={
                      org.metadataStatus !== 'completed'
                        ? 'Run "Extract Metadata" first to populate the metadata database.'
                        : !hasVector
                        ? 'No vector database configured. Go to Connect Vector to add a Qdrant or Pinecone config.'
                        : undefined
                    }
                  >
                    {indexingQdrant ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />Indexing...</> : <><Layers className="mr-1.5 h-3.5 w-3.5" />Index to Vector</>}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={handleCheckQdrantStatus} disabled={checkingQdrantStatus}>
                    {checkingQdrantStatus ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />Checking...</> : 'Vector status'}
                  </Button>
                  <Button size="sm" variant="outline" onClick={handleSyncDatabase} disabled={syncingData || org.metadataStatus !== 'completed' || org.connectionStatus !== 'connected'}>
                    {syncingData ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />Syncing...</> : <><RefreshCw className="mr-1.5 h-3.5 w-3.5" />Sync Database</>}
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Step 4: Field Mapping & Rulebook */}
        <Card className="border-border/60">
          <CardContent className="p-4">
            <div className="flex items-start gap-3">
              <span className="flex-shrink-0 inline-flex items-center justify-center h-6 w-6 rounded-full bg-primary text-primary-foreground text-xs font-bold">4</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold">Extract the Field Mapping &amp; Rulebook</p>
                <p className="text-xs text-muted-foreground mt-0.5 mb-3">Define Salesforce → target CRM field mappings and configure the LLM conversion rulebook used during code conversion.</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" asChild title="Define field mappings between Salesforce objects and target CRM fields. Used by the LLM during code conversion.">
                    <Link href={`/orgs/${orgId}/field-mapping`}>
                      <Map className="mr-1.5 h-3.5 w-3.5" />
                      Field Mapping
                    </Link>
                  </Button>
                  <Button size="sm" variant="outline" asChild title="Edit system prompts and conversion rules per component type (Apex, Trigger, Flow, LWC, Aura).">
                    <Link href={`/orgs/${orgId}/rulebook`}>
                      <BookOpen className="mr-1.5 h-3.5 w-3.5" />
                      Rulebook
                    </Link>
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Step 5: Agent & Code Converter */}
        <Card className="border-border/60">
          <CardContent className="p-4">
            <div className="flex items-start gap-3">
              <span className="flex-shrink-0 inline-flex items-center justify-center h-6 w-6 rounded-full bg-primary text-primary-foreground text-xs font-bold">5</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold">Use Agent &amp; Code Converter to Migrate Individual Components</p>
                <p className="text-xs text-muted-foreground mt-0.5 mb-3">Use Agent Chat to analyse and plan each component, then use the Code Converter to translate Apex, triggers, flows, and components to the target CRM.</p>
                {!connectionsLoading && !hasLLM && (
                  <Alert className="mb-2 py-2 border-amber-300 bg-amber-50/50 dark:bg-amber-900/10">
                    <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                    <AlertDescription className="text-xs text-amber-700 dark:text-amber-400">
                      <Link href="/llm" className="font-semibold underline">Connect an LLM</Link> to enable Agent Chat and Code Converter.
                    </AlertDescription>
                  </Alert>
                )}
                <div className="flex flex-wrap gap-2">
                  {hasLLM ? (
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/orgs/${orgId}/chat`}><Bot className="mr-1.5 h-3.5 w-3.5" />Agent Chat</Link>
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" disabled><Bot className="mr-1.5 h-3.5 w-3.5" />Agent Chat</Button>
                  )}
                  {hasLLM ? (
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/orgs/${orgId}/convert`}><ArrowRightLeft className="mr-1.5 h-3.5 w-3.5" />Code Converter</Link>
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" disabled><ArrowRightLeft className="mr-1.5 h-3.5 w-3.5" />Code Converter</Button>
                  )}
                  <Button size="sm" variant="ghost" asChild>
                    <Link href={`/orgs/${orgId}/llm-usage`}><BarChart3 className="mr-1.5 h-3.5 w-3.5" />LLM Usage</Link>
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Step 6: Deployment Plans */}
        <Card className="border-border/60">
          <CardContent className="p-4">
            <div className="flex items-start gap-3">
              <span className="flex-shrink-0 inline-flex items-center justify-center h-6 w-6 rounded-full bg-primary text-primary-foreground text-xs font-bold">6</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold">Plan the Deployment for Bulk Migration</p>
                <p className="text-xs text-muted-foreground mt-0.5 mb-3">Schedule and execute bulk migration of all converted components to your target CRM environment.</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="default" asChild>
                    <Link href={`/orgs/${orgId}/deployments`}><Rocket className="mr-1.5 h-3.5 w-3.5" />Deployment Plans</Link>
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

      </div>

      {/* ─── Metadata Summary (with help tooltips per term) ─── */}
      {org.metadata && (
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold mb-3">
            <Database className="h-4 w-4 text-muted-foreground" />
            Metadata Summary
            <span
              className="text-muted-foreground cursor-help"
              title="Counts of Salesforce metadata types extracted for this org. Hover each card for a short explanation of the term."
            >
              <HelpCircle className="h-4 w-4" />
            </span>
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-4 gap-3">
            {STAT_CONFIG.map((stat) => {
              const Icon = stat.icon;
              const value = (org.metadata as any)?.[stat.key] ?? 0;
              const helpText = stat.help;
              return (
                <Card
                  key={stat.key}
                  className="border-border/60 overflow-hidden cursor-help"
                  title={helpText}
                >
                  <CardContent className="p-4">
                    <div className="flex items-center gap-3">
                      <div className={cn("flex items-center justify-center h-9 w-9 rounded-lg shrink-0", stat.bg)}>
                        <Icon className={cn("h-4 w-4", stat.color)} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xl font-bold tabular-nums leading-none">{value}</p>
                        <p className="text-[11px] text-muted-foreground mt-1 truncate">{stat.label}</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
          {/* Hint when all code/automation counts are 0 after extraction */}
          {org.metadataStatus === 'completed' &&
            (org.metadata.apexClassCount ?? 0) === 0 &&
            (org.metadata.triggerCount ?? 0) === 0 &&
            (org.metadata.flowCount ?? 0) === 0 &&
            (org.metadata.lwcCount ?? 0) === 0 &&
            (org.metadata.auraCount ?? 0) === 0 && (
            <Alert className="mt-3 border-blue-200/60 bg-blue-50/40 dark:bg-blue-950/20 dark:border-blue-800/40">
              <AlertCircle className="h-4 w-4 text-blue-500" />
              <AlertTitle className="text-blue-700 dark:text-blue-400 text-sm">No Apex, Flows, or LWC found</AlertTitle>
              <AlertDescription className="text-blue-600/80 dark:text-blue-300/70 text-xs mt-1 space-y-1">
                <p>
                  This org has no custom Apex classes, triggers, flows, LWC, or Aura components — common for clean
                  sandbox or developer orgs without custom code.
                </p>
                <p>
                  If you expected results, verify in Salesforce Setup (Apex Classes, Flows, Lightning Components).
                  Also check the API server console for <span className="font-mono">&quot;Failed to get Apex classes&quot;</span> warnings —
                  these indicate the connected user may lack <strong>Tooling API</strong> access.
                </p>
              </AlertDescription>
            </Alert>
          )}
        </div>
      )}
      </div>

      {/* Reconnect Salesforce dialog */}
      <Dialog open={reconnectModalOpen} onOpenChange={(open) => { if (!open) { setReconnectModalOpen(false); fetchOrg(); } }}>
        <DialogContent className="sm:max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Reconnect Salesforce</DialogTitle>
            <DialogDescription>
              Re-enter your Salesforce credentials and authorize the connection to restore access.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto py-2 -mx-1 px-1">
            <ConnectOrgForm
              embed
              inlineModal
              reconnectOrgId={orgId}
              onClose={() => { setReconnectModalOpen(false); fetchOrg(); }}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
