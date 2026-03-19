'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Key, ArrowLeft, Loader2, Plus, Copy, Trash2, AlertTriangle } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useApi } from '@/hooks/useApi';

interface Org {
  id: string;
  orgId?: string;
  orgName?: string;
}

interface ApiKeyItem {
  id: string;
  orgId: string;
  name: string;
  keyPrefix: string;
  environment: string;
  scopes: string[];
  rateLimit: number;
  lastUsedAt: string | null;
  expiresAt: string | null;
  isActive: boolean;
  createdAt: string;
}

export default function ApiKeysPage() {
  const { apiFetch, isReady } = useApi();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [keysLoading, setKeysLoading] = useState(false);
  const [newKeyDialogOpen, setNewKeyDialogOpen] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyEnv, setNewKeyEnv] = useState<'live' | 'test'>('live');
  const [newKeyExpiresAt, setNewKeyExpiresAt] = useState('');
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [rawKeyModal, setRawKeyModal] = useState<{ rawKey: string; name: string } | null>(null);
  const [revokeConfirm, setRevokeConfirm] = useState<ApiKeyItem | null>(null);
  const [revokeLoading, setRevokeLoading] = useState(false);

  useEffect(() => {
    if (!isReady) return;
    let cancelled = false;
    setLoading(true);
    apiFetch('/api/orgs')
      .then((data: { orgs?: Org[] }) => { if (!cancelled) setOrgs(data.orgs || []); })
      .catch(() => { if (!cancelled) setOrgs([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [isReady, apiFetch]);

  useEffect(() => {
    if (!isReady || !selectedOrgId) {
      setKeys([]);
      return;
    }
    let cancelled = false;
    setKeysLoading(true);
    apiFetch(`/v1/settings/api-keys?orgId=${encodeURIComponent(selectedOrgId)}`)
      .then((data: { keys?: ApiKeyItem[] }) => { if (!cancelled) setKeys(data.keys || []); })
      .catch(() => { if (!cancelled) setKeys([]); })
      .finally(() => { if (!cancelled) setKeysLoading(false); });
    return () => { cancelled = true; };
  }, [isReady, apiFetch, selectedOrgId]);

  const handleCreateKey = async () => {
    if (!selectedOrgId || !newKeyName.trim()) return;
    setCreateError(null);
    setCreateLoading(true);
    try {
      const data = await apiFetch('/v1/settings/api-keys', {
        method: 'POST',
        body: JSON.stringify({
          orgId: selectedOrgId,
          name: newKeyName.trim(),
          environment: newKeyEnv,
          expiresAt: newKeyExpiresAt.trim() || undefined,
        }),
      });
      setNewKeyDialogOpen(false);
      setNewKeyName('');
      setNewKeyExpiresAt('');
      setRawKeyModal({ rawKey: data.rawKey, name: data.key?.name || newKeyName });
      setKeys((prev) => [data.key, ...prev]);
    } catch (e: any) {
      setCreateError(e?.message || 'Failed to create key');
    } finally {
      setCreateLoading(false);
    }
  };

  const handleRevoke = async () => {
    if (!revokeConfirm || !selectedOrgId) return;
    setRevokeLoading(true);
    try {
      await apiFetch(`/v1/settings/api-keys/${revokeConfirm.id}?orgId=${encodeURIComponent(selectedOrgId)}`, {
        method: 'DELETE',
      });
      setKeys((prev) => prev.filter((k) => k.id !== revokeConfirm.id));
      setRevokeConfirm(null);
    } catch (e) {
      console.error('Revoke failed', e);
    } finally {
      setRevokeLoading(false);
    }
  };

  return (
    <div className="min-h-full overflow-y-auto scrollbar-premium p-4 sm:p-6 lg:p-8">
      <div className="max-w-4xl mx-auto">
        <header className="mb-6 flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/settings">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
              <Key className="h-5 w-5 text-muted-foreground" />
              API Keys
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">Create and revoke keys for API access (Phase 4)</p>
          </div>
        </header>

        <Card className="border border-border/80 shadow-sm rounded-xl overflow-hidden">
          <CardHeader className="py-3 px-4 pb-2 flex flex-row items-center justify-between gap-4 flex-wrap">
            <div>
              <CardTitle className="text-sm font-medium">Keys by organization</CardTitle>
              <CardDescription className="text-xs">Select an org to list and create keys</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Select
                value={selectedOrgId || '__none__'}
                onValueChange={(v) => setSelectedOrgId(v === '__none__' ? '' : v)}
                disabled={loading}
              >
                <SelectTrigger className="w-[220px] h-9">
                  <SelectValue placeholder="Select organization" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Select organization</SelectItem>
                  {orgs.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.orgName || o.orgId || o.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedOrgId && (
                <Button size="sm" onClick={() => setNewKeyDialogOpen(true)} className="gap-1.5">
                  <Plus className="h-4 w-4" />
                  New Key
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {!selectedOrgId ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                Select an organization to view and manage API keys.
              </div>
            ) : keysLoading ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin mr-2" />
                Loading…
              </div>
            ) : keys.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                No API keys yet. Click &quot;New Key&quot; to create one.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border/60 bg-muted/40">
                      <th className="text-left font-medium py-2.5 px-4">Name</th>
                      <th className="text-left font-medium py-2.5 px-4">Prefix</th>
                      <th className="text-left font-medium py-2.5 px-4">Environment</th>
                      <th className="text-left font-medium py-2.5 px-4">Last used</th>
                      <th className="text-left font-medium py-2.5 px-4">Created</th>
                      <th className="text-left font-medium py-2.5 px-4 w-20">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {keys.map((k) => (
                      <tr key={k.id} className="border-b border-border/40 hover:bg-muted/20">
                        <td className="py-2 px-4 font-medium">{k.name}</td>
                        <td className="py-2 px-4 font-mono text-xs text-muted-foreground">{k.keyPrefix}…</td>
                        <td className="py-2 px-4">
                          <span className={k.environment === 'test' ? 'text-amber-600' : 'text-muted-foreground'}>
                            {k.environment}
                          </span>
                        </td>
                        <td className="py-2 px-4 text-muted-foreground">
                          {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : '—'}
                        </td>
                        <td className="py-2 px-4 text-muted-foreground">{new Date(k.createdAt).toLocaleDateString()}</td>
                        <td className="py-2 px-4">
                          {k.isActive ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 text-destructive hover:text-destructive"
                              onClick={() => setRevokeConfirm(k)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          ) : (
                            <span className="text-muted-foreground text-xs">Revoked</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* New key dialog */}
      <Dialog open={newKeyDialogOpen} onOpenChange={setNewKeyDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Create API key</DialogTitle>
            <CardDescription className="text-xs">Key will be shown once. Store it securely.</CardDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <label className="text-sm font-medium">Name</label>
              <Input
                className="mt-1"
                placeholder="e.g. Production API"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
              />
            </div>
            <div>
              <label className="text-sm font-medium">Environment</label>
              <Select value={newKeyEnv} onValueChange={(v: 'live' | 'test') => setNewKeyEnv(v)}>
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="live">Live</SelectItem>
                  <SelectItem value="test">Test</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium text-muted-foreground">Expires at (optional)</label>
              <Input
                type="datetime-local"
                className="mt-1"
                value={newKeyExpiresAt}
                onChange={(e) => setNewKeyExpiresAt(e.target.value)}
              />
            </div>
            {createError && (
              <p className="text-sm text-destructive flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {createError}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewKeyDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreateKey} disabled={createLoading || !newKeyName.trim()}>
              {createLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Create key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Raw key shown once */}
      <Dialog open={!!rawKeyModal} onOpenChange={(open) => !open && setRawKeyModal(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Save this key — it won&apos;t be shown again</DialogTitle>
            <CardDescription className="text-xs">
              Copy and store the key securely. You will need it to authenticate API requests.
            </CardDescription>
          </DialogHeader>
          {rawKeyModal && (
            <div className="space-y-3 py-2">
              <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3">
                <code className="block break-all text-xs font-mono">{rawKeyModal.rawKey}</code>
              </div>
              <Button
                className="w-full gap-2"
                onClick={() => {
                  navigator.clipboard.writeText(rawKeyModal.rawKey);
                  setRawKeyModal(null);
                }}
              >
                <Copy className="h-4 w-4" />
                Copy and close
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Revoke confirm */}
      <Dialog open={!!revokeConfirm} onOpenChange={(open) => !open && setRevokeConfirm(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Revoke API key?</DialogTitle>
            <CardDescription className="text-xs">
              {revokeConfirm && (
                <>Key &quot;{revokeConfirm.name}&quot; ({revokeConfirm.keyPrefix}…) will stop working immediately.</>
              )}
            </CardDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevokeConfirm(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleRevoke} disabled={revokeLoading}>
              {revokeLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Revoke
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
