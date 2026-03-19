'use client';

import { useSession } from 'next-auth/react';
import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Cloud, Bot, ArrowRight, Plus, Trash2, ExternalLink, Database, Loader2, AlertCircle, Table2, ChevronRight, RefreshCw, Pencil } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useApi } from '@/hooks/useApi';
import { useConnections } from '@/hooks/useConnections';
import { ConnectOrgForm } from '@/components/connect-org-form';
import { OrbitLoader } from '@/components/orbit-loader';
import { formatSyncTime, formatDateTimeLong } from '@/lib/timezone';

const TARGET_CRM_LABELS: Record<string, string> = {
  dynamics365: 'Dynamics 365',
  hubspot: 'HubSpot',
  zoho: 'Zoho CRM',
  pipedrive: 'Pipedrive',
  freshsales: 'Freshsales',
};

interface OrgSummary {
  id: string;
  orgName: string | null;
  orgId: string;
  instanceUrl: string;
  connectionStatus: string;
  metadataStatus: string;
  lastSyncAt: string | null;
  lastMetadataSyncAt?: string | null;
  lastDataSyncAt?: string | null;
  targetCrmId: string | null;
  targetConnectionStatus: string | null;
  createdAt: string;
}

export default function ShiftPage() {
  const { data: session } = useSession();
  const { apiFetch, isReady, connectionError } = useApi();
  const { hasLLM } = useConnections();
  const [orgs, setOrgs] = useState<OrgSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [connectOrgPopupOpen, setConnectOrgPopupOpen] = useState(false);
  const [editReconnectOrgId, setEditReconnectOrgId] = useState<string | null>(null);

  const fetchOrgs = useCallback(async () => {
    try {
      const data = await apiFetch('/api/orgs');
      setOrgs(data.orgs || []);
    } catch (error) {
      console.error('Failed to fetch orgs:', error);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.data?.type === 'close-connect-org-popup') {
        setConnectOrgPopupOpen(false);
        fetchOrgs();
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [fetchOrgs]);

  useEffect(() => {
    if (connectionError) setLoading(false);
  }, [connectionError]);

  useEffect(() => {
    if (!isReady) return;
    fetchOrgs();
  }, [isReady, fetchOrgs]);

  const handleDelete = async (orgId: string, orgName: string) => {
    if (!confirm(`Delete "${orgName}"? This will remove all metadata and chat history for this org.`)) {
      return;
    }
    setDeletingId(orgId);
    try {
      await apiFetch(`/api/orgs/${orgId}`, { method: 'DELETE' });
      setOrgs((prev) => prev.filter((o) => o.id !== orgId));
    } catch (error) {
      console.error('Failed to delete org:', error);
      alert('Failed to delete org. Please try again.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleOpenEdit = (org: OrgSummary, e: React.MouseEvent) => {
    e.preventDefault();
    setEditReconnectOrgId(org.id);
  };

  const statusColor = (status: string): 'default' | 'secondary' | 'destructive' | 'outline' => {
    switch (status) {
      case 'connected':
      case 'completed':
        return 'default';
      case 'pending':
      case 'extracting':
        return 'secondary';
      case 'error':
        return 'destructive';
      default:
        return 'outline';
    }
  };

  return (
    <div>
      <div className="orbit-page-header px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-4 sm:pb-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground">Shift</h1>
            <p className="text-muted-foreground mt-1 text-sm sm:text-base">
              Intelligent CRM transformation and deployment powered by agents
            </p>
          </div>
          <Button
            className="w-full sm:w-auto min-h-[44px] sm:min-h-9"
            onClick={() => setConnectOrgPopupOpen(true)}
          >
            <Plus className="mr-2 h-4 w-4" />
            Connect Org
          </Button>
        </div>
      </div>

      <div className="p-4 sm:p-6 lg:p-8">

        {connectionError && (
          <Alert variant="destructive" className="mb-6">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              Cannot connect to the API. Make sure the API server is running (e.g. <code className="text-xs bg-black/10 dark:bg-white/10 px-1 rounded">pnpm run dev</code> in <code className="text-xs bg-black/10 dark:bg-white/10 px-1 rounded">apps/api</code>). Data will load once connected.
            </AlertDescription>
          </Alert>
        )}

      <div className="grid gap-4 md:grid-cols-3 mb-8">
        <Card className="border border-border/80 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Connected Orgs</CardTitle>
            <Cloud className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {orgs.filter((o) => o.connectionStatus === 'connected').length}
            </div>
            <p className="text-xs text-muted-foreground">Salesforce organizations</p>
          </CardContent>
        </Card>

        <Card className="border border-border/80 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Metadata Extracted</CardTitle>
            <Database className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {orgs.filter((o) => o.metadataStatus === 'completed').length}
            </div>
            <p className="text-xs text-muted-foreground">Orgs with extracted metadata</p>
          </CardContent>
        </Card>

        <Card className="border border-border/80 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Agent Chat Sessions</CardTitle>
            <Bot className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">0</div>
            <p className="text-xs text-muted-foreground">Agent Chat conversations</p>
          </CardContent>
        </Card>
      </div>

      <Card className="border border-border/80 shadow-sm">
        <CardHeader>
          <CardTitle>Your Salesforce Orgs</CardTitle>
          <CardDescription>Manage your connected Salesforce organizations</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center py-8">
              <OrbitLoader size="md" />
            </div>
          ) : orgs.length === 0 ? (
            <div className="text-center py-12">
              <Cloud className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
              <h3 className="text-lg font-medium mb-2">No orgs connected</h3>
              <p className="text-muted-foreground mb-4">
                Connect your first Salesforce org to get started
              </p>
              <Button asChild>
                <Link href="/orgs/connect">Connect Salesforce Org</Link>
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {orgs.map((org) => (
                <div
                  key={org.id}
                  className={`group flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 rounded-lg border transition-colors hover:bg-muted/60 hover:border-primary/30 ${
                    org.connectionStatus !== 'connected'
                      ? 'border-red-500/50 bg-red-500/[0.06]'
                      : ''
                  }`}
                >
                  <Link href={`/orgs/${org.id}`} className="flex-1 min-w-0 order-1 flex flex-col cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 rounded-md -m-1 p-1" aria-label={`Open ${org.orgName || org.orgId}`}>
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-medium truncate group-hover:text-primary transition-colors">
                        {org.orgName
                          ? `${org.orgName} (${org.orgId})`
                          : org.orgId}
                      </h4>
                      <span className="flex items-center gap-1 text-xs text-muted-foreground group-hover:text-primary shrink-0 transition-colors" aria-hidden>
                        <span className="hidden sm:inline">View details</span>
                        <ChevronRight className="h-4 w-4" />
                      </span>
                    </div>
                    {org.connectionStatus !== 'connected' && (
                      <div className="flex items-center gap-1.5 text-xs text-red-400 mt-1">
                        <AlertCircle className="h-3 w-3 flex-shrink-0" />
                        <span>Salesforce connection not established — click to configure</span>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground mt-1">
                      <span className="flex items-center gap-1">
                        <Cloud className="h-3 w-3 flex-shrink-0" />
                        Salesforce
                        {org.connectionStatus === 'connected' && (
                          <span className="text-green-600">●</span>
                        )}
                      </span>
                      {org.targetCrmId && (
                        <>
                          <ArrowRight className="h-3 w-3 flex-shrink-0" />
                          <span>{TARGET_CRM_LABELS[org.targetCrmId] || org.targetCrmId}</span>
                          {org.targetConnectionStatus === 'connected' ? (
                            <span className="text-green-600">●</span>
                          ) : org.targetConnectionStatus === 'error' ? (
                            <span className="text-red-500">●</span>
                          ) : (
                            <span className="text-amber-500">●</span>
                          )}
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5 min-w-0">
                      <ExternalLink className="h-3 w-3 flex-shrink-0" />
                      <span className="truncate">{org.instanceUrl}</span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground mt-1.5">
                      <span title={formatDateTimeLong(org.lastMetadataSyncAt ?? org.lastSyncAt ?? null)}>
                        <Database className="h-3 w-3 inline mr-1 align-middle" />
                        Metadata sync: {formatSyncTime(org.lastMetadataSyncAt ?? org.lastSyncAt ?? null)}
                      </span>
                      <span title={formatDateTimeLong(org.lastDataSyncAt ?? null)}>
                        <Table2 className="h-3 w-3 inline mr-1 align-middle" />
                        Data sync: {formatSyncTime(org.lastDataSyncAt ?? null)}
                      </span>
                    </div>
                  </Link>
                  <div className="flex flex-wrap items-center gap-2 sm:ml-4 flex-shrink-0 order-2 border-t sm:border-t-0 pt-3 sm:pt-0">
                    <Badge variant={statusColor(org.connectionStatus)}>
                      {org.connectionStatus}
                    </Badge>
                    <Badge variant={statusColor(org.metadataStatus)}>
                      {org.metadataStatus === 'extracting' ? (
                        <span className="flex items-center gap-1">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          extracting
                        </span>
                      ) : (
                        org.metadataStatus
                      )}
                    </Badge>
                    {org.connectionStatus !== 'connected' && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-[44px] sm:min-h-8 border-red-500/60 text-red-400 hover:bg-red-500/10 hover:text-red-300"
                        asChild
                      >
                        <Link href={`/orgs/connect?reconnect=${org.id}`}>
                          <RefreshCw className="mr-1 h-3.5 w-3.5" />
                          Reconnect
                        </Link>
                      </Button>
                    )}
                    {hasLLM ? (
                      <Button variant="ghost" size="sm" className="min-h-[44px] sm:min-h-8" asChild>
                        <Link href={`/orgs/${org.id}/chat`}>
                          <Bot className="mr-1 h-4 w-4" />
                          Agent Chat
                        </Link>
                      </Button>
                    ) : (
                      <Button variant="ghost" size="sm" className="min-h-[44px] sm:min-h-8" disabled title="Connect an LLM first — go to Connect LLM in the sidebar">
                        <Bot className="mr-1 h-4 w-4" />
                        Agent Chat
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-foreground hover:bg-muted min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8"
                      onClick={(e) => handleOpenEdit(org, e)}
                      title="Edit connection"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-destructive hover:text-destructive hover:bg-destructive/10 min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8"
                      onClick={(e) => {
                        e.preventDefault();
                        handleDelete(org.id, org.orgName || org.orgId);
                      }}
                      disabled={deletingId === org.id}
                    >
                      {deletingId === org.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      </div>

      {/* Edit org modal — full ConnectOrgForm with pre-populated masked values */}
      <Dialog open={!!editReconnectOrgId} onOpenChange={(open) => { if (!open) { setEditReconnectOrgId(null); fetchOrgs(); } }}>
        <DialogContent className="sm:max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Edit Connection</DialogTitle>
            <DialogDescription>
              Update your org connection. Sensitive values show the first 10 characters followed by **** — clear a field and retype to change it.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto py-2 -mx-1 px-1">
            {editReconnectOrgId && (
              <ConnectOrgForm
                embed
                inlineModal
                reconnectOrgId={editReconnectOrgId}
                onClose={() => {
                  setEditReconnectOrgId(null);
                  fetchOrgs();
                }}
              />
            )}
          </div>
          <DialogFooter className="shrink-0 border-t pt-4">
            <Button
              variant="outline"
              onClick={() => {
                setEditReconnectOrgId(null);
                fetchOrgs();
              }}
            >
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Connect org modal — same pattern as Add LLM Provider: compact dialog, form inline */}
      <Dialog open={connectOrgPopupOpen} onOpenChange={(open) => !open && (setConnectOrgPopupOpen(false), fetchOrgs())}>
        <DialogContent className="sm:max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Connect org</DialogTitle>
            <DialogDescription>
              Configure your source Salesforce org and migration target. When done, click &quot;Back to Shift&quot; to return.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto py-2 -mx-1 px-1">
            <ConnectOrgForm
              embed
              inlineModal
              onClose={() => {
                setConnectOrgPopupOpen(false);
                fetchOrgs();
              }}
            />
          </div>
          <DialogFooter className="shrink-0 border-t pt-4">
            <Button
              variant="outline"
              onClick={() => {
                setConnectOrgPopupOpen(false);
                fetchOrgs();
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                setConnectOrgPopupOpen(false);
                fetchOrgs();
              }}
            >
              Back to Shift
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
