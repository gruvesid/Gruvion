'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Plug, ChevronLeft, Star, Loader2, Trash2, ShoppingBag, Users } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useApi } from '@/hooks/useApi';
import { OrbitLoader } from '@/components/orbit-loader';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { toast } from 'sonner';

/** Gruveon-verified, enterprise-grade connectors in the Featured catalog. */
const FEATURED_CONNECTORS = [
  {
    type: 'jira',
    name: 'Jira',
    author: 'Gruveon',
    version: '1.0.0',
    category: 'data',
    description: 'Sync issues, sprints, and projects from Jira Cloud or Server.',
    verified: true,
    configFields: [
      { key: 'url', label: 'Jira base URL', placeholder: 'https://your-domain.atlassian.net', type: 'text' },
      { key: 'email', label: 'Account email', placeholder: 'you@company.com', type: 'text' },
      { key: 'api_token', label: 'API token', placeholder: '••••••••', type: 'password' },
    ],
  },
  {
    type: 'github',
    name: 'GitHub',
    author: 'Gruveon',
    version: '1.0.0',
    category: 'data',
    description: 'Sync repositories, issues, pull requests from GitHub or GitHub Enterprise.',
    verified: true,
    configFields: [
      { key: 'api_token', label: 'Personal access token', placeholder: 'ghp_••••••••', type: 'password' },
      { key: 'base_url', label: 'Base URL (Enterprise)', placeholder: 'https://github.company.com/api/v3', type: 'text', optional: true },
    ],
  },
];

interface ConnectorItem {
  id: string;
  name: string;
  type: string;
  category: string;
  status: string;
  lastTested: string | null;
  isDefault: boolean;
  createdAt: string;
}

export default function ConnectorMarketplacePage() {
  const { apiFetch, isReady, connectionError } = useApi();
  const [connectors, setConnectors] = useState<ConnectorItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'featured' | 'community' | 'my'>('featured');
  const [installDialogOpen, setInstallDialogOpen] = useState(false);
  const [installType, setInstallType] = useState<(typeof FEATURED_CONNECTORS)[0] | null>(null);
  const [saving, setSaving] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchConnectors = useCallback(async () => {
    try {
      const data = await apiFetch('/v1/connectors?category=data');
      setConnectors((data.connectors as ConnectorItem[]) || []);
    } catch (e) {
      console.error('Failed to fetch connectors:', e);
      setConnectors([]);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (!isReady) return;
    fetchConnectors();
  }, [isReady, fetchConnectors]);

  useEffect(() => {
    if (connectionError) setLoading(false);
  }, [connectionError]);

  const openInstall = (item: (typeof FEATURED_CONNECTORS)[0]) => {
    setInstallType(item);
    setFormValues({});
    setFormError('');
    setInstallDialogOpen(true);
  };

  const handleInstall = async () => {
    if (!installType) return;
    setFormError('');
    const cfg: Record<string, string> = {};
    for (const f of installType.configFields) {
      if (f.optional) continue;
      const v = formValues[f.key]?.trim();
      if (!v) {
        setFormError(`${f.label} is required`);
        return;
      }
      cfg[f.key] = v;
    }
    for (const f of installType.configFields) {
      if (f.optional && formValues[f.key]?.trim()) cfg[f.key] = formValues[f.key].trim();
    }

    const config: Record<string, string> = {};
    if (cfg.api_token) config.api_token = cfg.api_token;
    if (cfg.url) config.url = cfg.url;
    if (cfg.email) config.email = cfg.email;
    if (cfg.base_url) config.base_url = cfg.base_url;

    setSaving(true);
    try {
      await apiFetch('/v1/connectors', {
        method: 'POST',
        body: JSON.stringify({
          name: formValues.name?.trim() || installType.name,
          type: installType.type,
          config,
          isDefault: false,
        }),
      });
      toast.success(`${installType.name} connector added`);
      setInstallDialogOpen(false);
      setInstallType(null);
      fetchConnectors();
      setTab('my');
    } catch (err: any) {
      const msg = err?.error || err?.message || 'Failed to add connector';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    try {
      const data = await apiFetch(`/v1/connectors/${id}/test`, { method: 'POST' });
      if (data.success) {
        toast.success(data.message || 'Connection successful');
        fetchConnectors();
      } else {
        toast.error(data.error || 'Test failed');
      }
    } catch (err: any) {
      toast.error(err?.error || err?.message || 'Test failed');
    } finally {
      setTestingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Remove this connector? This cannot be undone.')) return;
    setDeletingId(id);
    try {
      await apiFetch(`/v1/connectors/${id}`, { method: 'DELETE' });
      toast.success('Connector removed');
      fetchConnectors();
    } catch (err: any) {
      toast.error(err?.error || err?.message || 'Failed to delete');
    } finally {
      setDeletingId(null);
    }
  };

  const isInstalled = (type: string) => connectors.some((c) => c.type === type);

  return (
    <div className="flex flex-1 flex-col gap-6 p-4 md:p-6">
      {connectionError && (
        <Alert variant="destructive">
          <AlertDescription>
            Cannot connect to the API. Ensure the API server is running. Connectors will load once connected.
          </AlertDescription>
        </Alert>
      )}

      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/connectors">
            <ChevronLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Connector Marketplace</h1>
          <p className="text-muted-foreground">
            Browse and install data connectors for Jira, GitHub, and more.
          </p>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as 'featured' | 'community' | 'my')}>
        <TabsList className="grid w-full max-w-md grid-cols-3">
          <TabsTrigger value="featured" className="flex items-center gap-2">
            <Star className="h-4 w-4" />
            Featured
          </TabsTrigger>
          <TabsTrigger value="community" className="flex items-center gap-2">
            <Users className="h-4 w-4" />
            Community
          </TabsTrigger>
          <TabsTrigger value="my" className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4" />
            My Connectors
          </TabsTrigger>
        </TabsList>

        <TabsContent value="featured" className="mt-6 space-y-4">
          <p className="text-muted-foreground text-sm">
            Gruveon-verified connectors. Enterprise-grade support and security.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {FEATURED_CONNECTORS.map((item) => (
              <Card key={item.type}>
                <CardHeader className="flex flex-row items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      {item.name}
                      {item.verified && (
                        <Badge variant="secondary" className="text-xs">
                          <Star className="mr-1 h-3 w-3 fill-amber-500 text-amber-500" />
                          Verified
                        </Badge>
                      )}
                    </CardTitle>
                    <CardDescription>{item.description}</CardDescription>
                    <p className="text-muted-foreground mt-1 text-xs">
                      {item.author} · v{item.version}
                    </p>
                  </div>
                </CardHeader>
                <CardContent>
                  <Button
                    size="sm"
                    onClick={() => openInstall(item)}
                    disabled={isInstalled(item.type)}
                  >
                    {isInstalled(item.type) ? 'Installed' : 'Install'}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="community" className="mt-6 space-y-4">
          <p className="text-muted-foreground text-sm">
            User-submitted connectors. Use at your own risk.
          </p>
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-16 text-center">
              <Users className="text-muted-foreground mb-4 h-12 w-12" />
              <p className="text-muted-foreground font-medium">No community connectors yet</p>
              <p className="text-muted-foreground mt-1 text-sm">
                Community-submitted connectors will appear here when available.
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="my" className="mt-6 space-y-4">
          <p className="text-muted-foreground text-sm">
            Data connectors you have installed from the marketplace.
          </p>
          {loading ? (
            <OrbitLoader />
          ) : connectors.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                <Plug className="text-muted-foreground mb-4 h-12 w-12" />
                <p className="text-muted-foreground font-medium">No data connectors installed</p>
                <p className="text-muted-foreground mt-1 text-sm">
                  Install a connector from Featured to connect Jira, GitHub, and more.
                </p>
                <Button variant="outline" className="mt-4" onClick={() => setTab('featured')}>
                  Browse Featured
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {connectors.map((c) => (
                <Card key={c.id}>
                  <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
                    <div>
                      <CardTitle className="text-base">{c.name}</CardTitle>
                      <CardDescription>{c.type} · Data</CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent className="flex flex-wrap items-center gap-2">
                    {c.lastTested && (
                      <span className="text-muted-foreground text-xs">
                        Last tested: {new Date(c.lastTested).toLocaleString()}
                      </span>
                    )}
                    <div className="ml-auto flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => handleTest(c.id)} disabled={!!testingId}>
                        {testingId === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Test'}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => handleDelete(c.id)} disabled={!!deletingId}>
                        {deletingId === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={installDialogOpen} onOpenChange={setInstallDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Install {installType?.name}</DialogTitle>
            <DialogDescription>
              Configure credentials. Data is stored encrypted.
            </DialogDescription>
          </DialogHeader>
          {installType && (
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label>Name (optional)</Label>
                <Input
                  placeholder={installType.name}
                  value={formValues.name ?? ''}
                  onChange={(e) => setFormValues((v) => ({ ...v, name: e.target.value }))}
                />
              </div>
              {installType.configFields.map((f) => (
                <div key={f.key} className="grid gap-2">
                  <Label>
                    {f.label}
                    {f.optional && <span className="text-muted-foreground ml-1 text-xs">(optional)</span>}
                  </Label>
                  <Input
                    type={f.type}
                    placeholder={f.placeholder}
                    value={formValues[f.key] ?? ''}
                    onChange={(e) => setFormValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  />
                </div>
              ))}
              {formError && <p className="text-destructive text-sm">{formError}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setInstallDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleInstall} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Install'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
