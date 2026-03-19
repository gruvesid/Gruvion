'use client';

import { useEffect, useState, useCallback } from 'react';
import { Plus, Trash2, Star, Key, Database, Loader2, CheckCircle2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useApi } from '@/hooks/useApi';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';

const VECTOR_PROVIDERS = [
  { id: 'pinecone', name: 'Pinecone', description: 'Cloud vector database', urlRequired: true, urlPlaceholder: 'https://xxx.svc.region.pinecone.io (index host from console)' },
  { id: 'qdrant', name: 'Qdrant', description: 'Qdrant Cloud or self-hosted', urlRequired: true, urlPlaceholder: 'https://xxx.us-west-1-0.aws.cloud.qdrant.io or ...cloud.qdrant.io:6333' },
];

const EMBEDDING_OPTIONS = [
  { id: 'default', name: 'Use app default', model: '', size: null as number | null },
  { id: 'text-embedding-3-small', name: 'OpenAI small (1536)', model: 'text-embedding-3-small', size: 1536 },
  { id: 'text-embedding-3-large', name: 'OpenAI large (3072)', model: 'text-embedding-3-large', size: 3072 },
];

interface VectorConfigItem {
  id: string;
  provider: string;
  url: string | null;
  displayName: string | null;
  embeddingModel: string | null;
  vectorSize: number | null;
  isDefault: boolean;
  createdAt: string;
}

export default function VectorPage() {
  const { apiFetch, isReady, connectionError } = useApi();
  const [configs, setConfigs] = useState<VectorConfigItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [settingDefaultId, setSettingDefaultId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testingForm, setTestingForm] = useState(false);

  const [selectedProvider, setSelectedProvider] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [url, setUrl] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [embeddingOption, setEmbeddingOption] = useState('default');
  const [isDefault, setIsDefault] = useState(false);
  const [formError, setFormError] = useState('');

  const fetchConfigs = useCallback(async () => {
    try {
      const data = await apiFetch('/api/vector/configs');
      setConfigs(data.configs || []);
    } catch (error) {
      console.error('Failed to fetch vector configs:', error);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (!isReady) return;
    fetchConfigs();
  }, [isReady, fetchConfigs]);

  useEffect(() => {
    if (connectionError) setLoading(false);
  }, [connectionError]);

  const selectedProviderMeta = VECTOR_PROVIDERS.find((p) => p.id === selectedProvider);
  const urlRequired = selectedProviderMeta?.urlRequired ?? true;
  const urlPlaceholder = selectedProviderMeta?.urlPlaceholder ?? 'https://...';

  const resetForm = () => {
    setSelectedProvider('');
    setApiKey('');
    setUrl('');
    setDisplayName('');
    setEmbeddingOption('default');
    setIsDefault(false);
    setFormError('');
  };

  const handleAdd = async () => {
    if (!selectedProvider || !apiKey.trim()) {
      setFormError('Select a provider and enter your API key.');
      return;
    }
    if (urlRequired && !url?.trim()) {
      setFormError(selectedProvider === 'qdrant' ? 'Qdrant requires a URL (e.g. https://xxx.qdrant.io).' : 'Pinecone requires the index host URL from your Pinecone console.');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      const autoName = displayName.trim() || selectedProviderMeta?.name || selectedProvider;
      const opt = EMBEDDING_OPTIONS.find((o) => o.id === embeddingOption);
      const data = await apiFetch('/api/vector/configs', {
        method: 'POST',
        body: JSON.stringify({
          provider: selectedProvider,
          apiKey: apiKey.trim(),
          ...(url?.trim() && { url: url.trim() }),
          displayName: autoName,
          embeddingModel: (opt && opt.model) ? opt.model : null,
          vectorSize: (opt && opt.size != null) ? opt.size : null,
          isDefault: isDefault || configs.length === 0,
        }),
      });

      if (data.error) {
        setFormError(data.error);
        return;
      }

      setDialogOpen(false);
      resetForm();
      fetchConfigs();
    } catch (error: any) {
      setFormError(error.message || 'Failed to add vector config.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Remove "${name}"? Your stored API key will be deleted.`)) return;
    setDeletingId(id);
    try {
      await apiFetch(`/api/vector/configs/${id}`, { method: 'DELETE' });
      setConfigs((prev) => prev.filter((c) => c.id !== id));
    } catch (error) {
      console.error('Failed to delete config:', error);
      alert('Failed to delete. Please try again.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleSetDefault = async (id: string) => {
    setSettingDefaultId(id);
    try {
      await apiFetch(`/api/vector/configs/${id}/default`, { method: 'POST' });
      setConfigs((prev) => prev.map((c) => ({ ...c, isDefault: c.id === id })));
    } catch (error) {
      console.error('Failed to set default:', error);
    } finally {
      setSettingDefaultId(null);
    }
  };

  const handleTestConnection = async () => {
    if (!selectedProvider || !apiKey.trim()) {
      setFormError('Select a provider and enter your API key to test.');
      return;
    }
    if (urlRequired && !url?.trim()) {
      setFormError(selectedProvider === 'qdrant' ? 'Qdrant requires a URL.' : 'Pinecone requires the index host URL.');
      return;
    }
    setFormError('');
    setTestingForm(true);
    try {
      const data = await apiFetch('/api/vector/test', {
        method: 'POST',
        body: JSON.stringify({
          provider: selectedProvider,
          apiKey: apiKey.trim(),
          ...(url?.trim() && { url: url.trim() }),
        }),
      });
      if (data.success) {
        toast.success(data.message || 'Connection successful');
      } else {
        toast.error(data.error || 'Connection failed');
      }
    } catch (error: any) {
      toast.error(error.message || 'Test failed');
    } finally {
      setTestingForm(false);
    }
  };

  const handleTestConfig = async (id: string) => {
    setTestingId(id);
    try {
      const data = await apiFetch(`/api/vector/configs/${id}/test`, { method: 'POST' });
      if (data.success) {
        toast.success(data.message || 'Connection successful');
      } else {
        toast.error(data.error || 'Connection failed');
      }
    } catch (error: any) {
      toast.error(error?.message || 'Test failed');
    } finally {
      setTestingId(null);
    }
  };

  if (!isReady || loading) {
    return (
      <div className="flex items-center justify-center min-h-[200px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto">
      {connectionError && (
        <Alert variant="destructive" className="mb-6">
          <AlertDescription>
            Cannot connect to the API. Make sure the API server is running (e.g. <code className="text-xs bg-black/10 dark:bg-white/10 px-1 rounded">pnpm run dev</code> in <code className="text-xs bg-black/10 dark:bg-white/10 px-1 rounded">apps/api</code>). Vector configs will load once connected.
          </AlertDescription>
        </Alert>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6 sm:mb-8">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold">Connect Vector</h1>
          <p className="text-muted-foreground mt-1 text-sm sm:text-base">
            Use Pinecone or Qdrant Cloud for RAG, Agent Chat, and Sense. Keys are encrypted and never logged.
          </p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) resetForm(); }}>
          <DialogTrigger asChild>
            <Button className="w-full sm:w-auto min-h-[44px] sm:min-h-9">
              <Plus className="mr-2 h-4 w-4" />
              Add Vector DB
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle>Add Vector Database</DialogTitle>
              <DialogDescription>
                Add Pinecone or Qdrant. This will be used for indexing metadata and Sense when you run &quot;Index to Qdrant&quot; or sync data.
              </DialogDescription>
            </DialogHeader>

            {formError && (
              <div className="rounded-md bg-destructive/10 border border-destructive/20 p-3 text-sm text-destructive">
                {formError}
              </div>
            )}

            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label>Provider <span className="text-destructive">*</span></Label>
                <Select value={selectedProvider} onValueChange={(v) => { setSelectedProvider(v); setUrl(''); setFormError(''); }}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select provider..." />
                  </SelectTrigger>
                  <SelectContent>
                    {VECTOR_PROVIDERS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        <span className="flex items-center gap-2">
                          <Database className="h-4 w-4" />
                          <span>{p.name}</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {urlRequired && (
                <div className="space-y-2">
                  <Label>URL <span className="text-destructive">*</span></Label>
                  <Input
                    type="url"
                    placeholder={urlPlaceholder}
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    {selectedProvider === 'pinecone'
                      ? 'Index host from Pinecone console (e.g. xxx.svc.us-east1.pinecone.io).'
                      : 'Qdrant Cloud URL or self-hosted server URL.'}
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <Label>API Key <span className="text-destructive">*</span></Label>
                <div className="relative">
                  <Key className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    type="password"
                    placeholder={selectedProvider === 'pinecone' ? 'pcsk_...' : 'JWT or API key'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    className="pl-10"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Stored encrypted. Never shown in the UI after saving.
                </p>
              </div>

              <div className="space-y-2">
                <Label>Embedding model & dimension (optional)</Label>
                <Select value={embeddingOption} onValueChange={setEmbeddingOption}>
                  <SelectTrigger>
                    <SelectValue placeholder="Use app default" />
                  </SelectTrigger>
                  <SelectContent>
                    {EMBEDDING_OPTIONS.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Must match your index dimension (1536 or 3072). Leave default if your index uses app default.
                </p>
              </div>

              <div className="space-y-2">
                <Label>Display name (optional)</Label>
                <Input
                  placeholder={selectedProviderMeta ? `e.g. ${selectedProviderMeta.name} Cloud` : 'My vector DB'}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>

              {configs.length > 0 && (
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="vector-default"
                    checked={isDefault}
                    onChange={(e) => setIsDefault(e.target.checked)}
                    className="rounded border-input"
                  />
                  <Label htmlFor="vector-default">Set as default</Label>
                </div>
              )}
            </div>

            <DialogFooter className="flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleTestConnection}
                disabled={testingForm || !selectedProvider || !apiKey.trim() || (urlRequired && !url?.trim())}
              >
                {testingForm ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-1" />}
                Test connection
              </Button>
              <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button onClick={handleAdd} disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Vector configurations</CardTitle>
          <CardDescription>
            Default is used for Agent Chat, Index to Qdrant, and Sense. You can have one of each provider.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {configs.length === 0 ? (
            <p className="text-muted-foreground text-sm">No vector configs yet. Add one above to use Pinecone or Qdrant with this app.</p>
          ) : (
            <ul className="space-y-3">
              {configs.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Database className="h-5 w-5 shrink-0 text-muted-foreground" />
                    <span className="font-medium truncate">{c.displayName || c.provider}</span>
                    <Badge variant="secondary">{c.provider}</Badge>
                    {c.isDefault && <Badge>Default</Badge>}
                    {(c.embeddingModel || c.vectorSize) && (
                      <span className="text-xs text-muted-foreground">
                        {c.embeddingModel || `dim ${c.vectorSize}`}
                      </span>
                    )}
                    {c.url && <span className="text-xs text-muted-foreground truncate max-w-[180px]" title={c.url}>{c.url}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleTestConfig(c.id)}
                      disabled={testingId !== null}
                      title="Validate connection"
                    >
                      {testingId === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4 sm:mr-1" />}
                      <span className="hidden sm:inline">Test</span>
                    </Button>
                    {!c.isDefault && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleSetDefault(c.id)}
                        disabled={settingDefaultId !== null}
                      >
                        {settingDefaultId === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Star className="h-4 w-4" />}
                        <span className="sr-only">Set default</span>
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDelete(c.id, c.displayName || c.provider)}
                      disabled={deletingId !== null}
                    >
                      {deletingId === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4 text-destructive" />}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
