'use client';

import { useEffect, useState, useCallback } from 'react';
import { Plus, Trash2, Star, Key, Loader2, Brain, Check, ShieldCheck, ShieldAlert, Zap } from 'lucide-react';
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
import { OrbitLoader } from '@/components/orbit-loader';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { cn } from '@/lib/utils';

// ─── Provider Logos (SVG) ───

function OpenAILogo({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365l2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z" />
    </svg>
  );
}

function AnthropicLogo({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M17.304 3.541h-3.672l6.696 16.918h3.672zm-10.608 0L0 20.459h3.744l1.38-3.588h7.044l1.38 3.588h3.744L10.596 3.541zm-.372 10.398l2.076-5.4 2.076 5.4z" />
    </svg>
  );
}

function CohereLogo({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none">
      <path d="M8.55 15.89c1.94 0 4.63-.63 6.7-2.17.27-.2.56-.45.56-.83 0-.54-.5-.85-.97-.85-.23 0-.45.08-.64.21-1.6 1.14-3.59 1.7-5.58 1.7-3.1 0-5.06-1.47-5.06-3.56 0-2.21 2.1-3.75 5.3-3.75 1.53 0 3.02.27 4.52.81a8.84 8.84 0 0 0 3.2.6c2.52 0 4.42-1.5 4.42-3.94 0-1.92-1.26-3.33-3.84-3.33H8.4C3.84.78 0 4.53 0 9.15c0 4.1 3.07 6.74 8.55 6.74z" fill="currentColor"/>
    </svg>
  );
}

function GeminiLogo({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none">
      <path d="M12 24A14.3 14.3 0 0 0 24 12 14.3 14.3 0 0 0 12 0 14.3 14.3 0 0 0 0 12a14.3 14.3 0 0 0 12 12z" fill="url(#gemini-grad)" />
      <defs>
        <linearGradient id="gemini-grad" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <stop stopColor="#4285F4" />
          <stop offset=".5" stopColor="#9B72CB" />
          <stop offset="1" stopColor="#D96570" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function ProviderLogo({ provider, className = 'h-7 w-7' }: { provider: string; className?: string }) {
  switch (provider) {
    case 'openai':
      return <OpenAILogo className={className} />;
    case 'anthropic':
      return <AnthropicLogo className={className} />;
    case 'cohere':
      return <CohereLogo className={className} />;
    case 'gemini':
      return <GeminiLogo className={className} />;
    default:
      return <Brain className={className} />;
  }
}

// ─── Provider + Model definitions ───

const LLM_PROVIDERS = [
  {
    id: 'openai',
    name: 'OpenAI',
    models: [
      { id: 'o3', name: 'o3 — Best Reasoning & Code' },
      { id: 'o3-mini', name: 'o3 Mini — Fast Reasoning' },
      { id: 'gpt-4.1', name: 'GPT-4.1 — Code & Instructions' },
      { id: 'gpt-4.1-mini', name: 'GPT-4.1 Mini — Fast & Capable' },
      { id: 'gpt-4o', name: 'GPT-4o' },
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini' },
      { id: 'gpt-4-turbo', name: 'GPT-4 Turbo' },
      { id: 'gpt-4', name: 'GPT-4' },
      { id: 'gpt-3.5-turbo', name: 'GPT-3.5 Turbo' },
      { id: 'o1', name: 'o1' },
      { id: 'o1-mini', name: 'o1 Mini' },
    ],
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    models: [
      { id: 'claude-opus-4-20250514', name: 'Claude Opus 4' },
      { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4' },
      { id: 'claude-3.5-sonnet-20241022', name: 'Claude 3.5 Sonnet' },
      { id: 'claude-3-haiku-20240307', name: 'Claude 3 Haiku' },
    ],
  },
  {
    id: 'cohere',
    name: 'Cohere',
    models: [
      { id: 'command-r-plus-08-2024', name: 'Command R+ (Aug 2024)' },
      { id: 'command-r-08-2024', name: 'Command R (Aug 2024)' },
      { id: 'command-r-plus', name: 'Command R+' },
      { id: 'command-r', name: 'Command R' },
      { id: 'command-light', name: 'Command Light' },
    ],
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    models: [
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' },
      { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro' },
      { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash' },
      { id: 'gemini-1.0-pro', name: 'Gemini 1.0 Pro' },
    ],
  },
];

interface LLMConfigItem {
  id: string;
  provider: string;
  model: string;
  displayName: string;
  isDefault: boolean;
  createdAt: string;
}

export default function LLMPage() {
  const { apiFetch, isReady, connectionError } = useApi();
  const [configs, setConfigs] = useState<LLMConfigItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [settingDefaultId, setSettingDefaultId] = useState<string | null>(null);

  // Form state
  const [selectedProvider, setSelectedProvider] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [formError, setFormError] = useState('');

  // Test state
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<'idle' | 'success' | 'failed'>('idle');
  const [testError, setTestError] = useState('');

  // Task routing state
  const [routing, setRouting] = useState({ code_conversion: '', validation: '', agent_chat: '', indexing: '' });
  const [routingLoading, setRoutingLoading] = useState(true);
  const [savingRouting, setSavingRouting] = useState(false);

  // Fix loop state
  const [fixLoop, setFixLoop] = useState({ maxRetries: 3, escalateAfter: 2, escalationConfigId: '' });
  const [savingFixLoop, setSavingFixLoop] = useState(false);

  const fetchConfigs = useCallback(async () => {
    try {
      const data = await apiFetch('/api/llm/configs');
      setConfigs(data.configs || []);
    } catch (error) {
      console.error('Failed to fetch LLM configs:', error);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  const fetchRouting = useCallback(async () => {
    try {
      const data = await apiFetch('/api/llm/routing');
      setRouting({
        code_conversion: data.routing?.code_conversion || '',
        validation: data.routing?.validation || '',
        agent_chat: data.routing?.agent_chat || '',
        indexing: data.routing?.indexing || '',
      });
    } catch {} finally { setRoutingLoading(false); }
  }, [apiFetch]);

  const fetchFixLoop = useCallback(async () => {
    try {
      const data = await apiFetch('/api/llm/fix-loop');
      if (data.fixLoop) {
        setFixLoop({
          maxRetries: data.fixLoop.maxRetries || 3,
          escalateAfter: data.fixLoop.escalateAfter || 2,
          escalationConfigId: data.fixLoop.escalationConfigId || '',
        });
      }
    } catch {}
  }, [apiFetch]);

  useEffect(() => {
    if (!isReady) return;
    fetchConfigs();
    fetchRouting();
    fetchFixLoop();
  }, [isReady, fetchConfigs, fetchRouting, fetchFixLoop]);

  useEffect(() => {
    if (connectionError) setLoading(false);
  }, [connectionError]);

  const providerModels = LLM_PROVIDERS.find((p) => p.id === selectedProvider)?.models || [];

  const handleProviderChange = (value: string) => {
    setSelectedProvider(value);
    setSelectedModel('');
    setTestResult('idle');
    setTestError('');
  };

  const resetForm = () => {
    setSelectedProvider('');
    setSelectedModel('');
    setApiKey('');
    setDisplayName('');
    setIsDefault(false);
    setFormError('');
    setTesting(false);
    setTestResult('idle');
    setTestError('');
  };

  // Reset test status when key fields change
  const handleModelChange = (value: string) => {
    setSelectedModel(value);
    setTestResult('idle');
    setTestError('');
  };

  const handleApiKeyChange = (value: string) => {
    setApiKey(value);
    setTestResult('idle');
    setTestError('');
  };

  const handleTest = async () => {
    if (!selectedProvider || !selectedModel || !apiKey.trim()) {
      setFormError('Please select a provider, model, and enter your API key before testing.');
      return;
    }
    setFormError('');
    setTesting(true);
    setTestResult('idle');
    setTestError('');

    try {
      const data = await apiFetch('/api/llm/test', {
        method: 'POST',
        body: JSON.stringify({
          provider: selectedProvider,
          apiKey: apiKey.trim(),
          model: selectedModel,
        }),
      });

      if (data.success) {
        setTestResult('success');
      } else {
        setTestResult('failed');
        setTestError(data.error || 'Test failed');
      }
    } catch (error: any) {
      setTestResult('failed');
      setTestError(error.message || 'Connection failed');
    } finally {
      setTesting(false);
    }
  };

  const handleAdd = async () => {
    if (testResult !== 'success') {
      setFormError('Please test your API key successfully before saving.');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      const providerInfo = LLM_PROVIDERS.find((p) => p.id === selectedProvider);
      const modelInfo = providerInfo?.models.find((m) => m.id === selectedModel);
      const autoName = displayName.trim() || `${providerInfo?.name} - ${modelInfo?.name}`;

      const data = await apiFetch('/api/llm/configs', {
        method: 'POST',
        body: JSON.stringify({
          provider: selectedProvider,
          apiKey: apiKey.trim(),
          model: selectedModel,
          displayName: autoName,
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
      setFormError(error.message || 'Failed to add LLM config.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Remove "${name}"? This will delete the stored API key.`)) return;
    setDeletingId(id);
    try {
      await apiFetch(`/api/llm/configs/${id}`, { method: 'DELETE' });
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
      await apiFetch(`/api/llm/configs/${id}/default`, { method: 'POST' });
      setConfigs((prev) =>
        prev.map((c) => ({ ...c, isDefault: c.id === id }))
      );
    } catch (error) {
      console.error('Failed to set default:', error);
    } finally {
      setSettingDefaultId(null);
    }
  };

  const handleSaveRouting = async () => {
    setSavingRouting(true);
    try {
      await apiFetch('/api/llm/routing', { method: 'PUT', body: JSON.stringify({ routing }) });
    } catch (e: any) { alert(e.message || 'Failed to save routing'); }
    finally { setSavingRouting(false); }
  };

  const handleSaveFixLoop = async () => {
    setSavingFixLoop(true);
    try {
      await apiFetch('/api/llm/fix-loop', { method: 'PUT', body: JSON.stringify({ fixLoop }) });
    } catch (e: any) { alert(e.message || 'Failed to save fix loop'); }
    finally { setSavingFixLoop(false); }
  };

  const getProviderInfo = (providerId: string) =>
    LLM_PROVIDERS.find((p) => p.id === providerId);

  const getModelName = (providerId: string, modelId: string) => {
    const provider = LLM_PROVIDERS.find((p) => p.id === providerId);
    return provider?.models.find((m) => m.id === modelId)?.name || modelId;
  };

  const canTest = selectedProvider && selectedModel && apiKey.trim();

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto">
      {connectionError && (
        <Alert variant="destructive" className="mb-6">
          <AlertDescription>
            Cannot connect to the API. Make sure the API server is running (e.g. <code className="text-xs bg-black/10 dark:bg-white/10 px-1 rounded">pnpm run dev</code> in <code className="text-xs bg-black/10 dark:bg-white/10 px-1 rounded">apps/api</code>). LLM configs will load once connected.
          </AlertDescription>
        </Alert>
      )}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6 sm:mb-8">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold">Connect LLM</h1>
          <p className="text-muted-foreground mt-1 text-sm sm:text-base">
            Configure AI providers for chat, code conversion, and migration assistance
          </p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) resetForm(); }}>
          <DialogTrigger asChild>
            <Button className="w-full sm:w-auto min-h-[44px] sm:min-h-9">
              <Plus className="mr-2 h-4 w-4" />
              Add Provider
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle>Add LLM Provider</DialogTitle>
              <DialogDescription>
                Add an AI provider with your API key. Test the connection before saving.
              </DialogDescription>
            </DialogHeader>

            {formError && (
              <div className="rounded-md bg-destructive/10 border border-destructive/20 p-3 text-sm text-destructive">
                {formError}
              </div>
            )}

            <div className="space-y-4 py-2">
              {/* Provider */}
              <div className="space-y-2">
                <Label>Provider <span className="text-destructive">*</span></Label>
                <Select value={selectedProvider} onValueChange={handleProviderChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select a provider..." />
                  </SelectTrigger>
                  <SelectContent>
                    {LLM_PROVIDERS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        <span className="flex items-center gap-2">
                          <ProviderLogo provider={p.id} className="h-4 w-4" />
                          <span>{p.name}</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Model */}
              <div className="space-y-2">
                <Label>Model <span className="text-destructive">*</span></Label>
                <Select
                  value={selectedModel}
                  onValueChange={handleModelChange}
                  disabled={!selectedProvider}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={selectedProvider ? 'Select a model...' : 'Select provider first'} />
                  </SelectTrigger>
                  <SelectContent>
                    {providerModels.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* API Key */}
              <div className="space-y-2">
                <Label>API Key <span className="text-destructive">*</span></Label>
                <div className="relative">
                  <Key className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    type="password"
                    placeholder="sk-... / key-..."
                    value={apiKey}
                    onChange={(e) => handleApiKeyChange(e.target.value)}
                    className="pl-10"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Your key is encrypted at rest and never exposed in the UI.
                </p>
              </div>

              {/* Test Connection */}
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <Button
                    type="button"
                    variant={testResult === 'success' ? 'default' : 'outline'}
                    size="sm"
                    onClick={handleTest}
                    disabled={!canTest || testing}
                    className={testResult === 'success' ? 'bg-green-600 hover:bg-green-700' : ''}
                  >
                    {testing ? (
                      <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Testing...</>
                    ) : testResult === 'success' ? (
                      <><ShieldCheck className="mr-2 h-4 w-4" /> Verified</>
                    ) : testResult === 'failed' ? (
                      <><ShieldAlert className="mr-2 h-4 w-4" /> Retry Test</>
                    ) : (
                      <><Zap className="mr-2 h-4 w-4" /> Test Connection</>
                    )}
                  </Button>
                  {testResult === 'success' && (
                    <span className="text-sm text-green-600 font-medium">API key is valid</span>
                  )}
                </div>
                {testResult === 'failed' && testError && (
                  <div className="rounded-md bg-destructive/10 border border-destructive/20 p-2.5 text-xs text-destructive">
                    {testError}
                  </div>
                )}
              </div>

              {/* Display Name */}
              <div className="space-y-2">
                <Label>Display Name <span className="text-muted-foreground text-xs">(optional)</span></Label>
                <Input
                  placeholder="e.g. My GPT-4o Key"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>

              {/* Set as default */}
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isDefault || configs.length === 0}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  disabled={configs.length === 0}
                  className="rounded border-gray-300"
                />
                <span className="text-sm">
                  Set as default {configs.length === 0 && <span className="text-muted-foreground">(first provider is auto-default)</span>}
                </span>
              </label>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => { setDialogOpen(false); resetForm(); }}>
                Cancel
              </Button>
              <Button
                onClick={handleAdd}
                disabled={saving || testResult !== 'success'}
              >
                {saving ? (
                  <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</>
                ) : (
                  <><Plus className="mr-2 h-4 w-4" /> Add Provider</>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Configs List */}
      <Card>
        <CardHeader>
          <CardTitle>Your LLM Providers</CardTitle>
          <CardDescription>
            The default provider is used for all chat, migration, and code conversion operations.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center py-8">
              <OrbitLoader size="md" />
            </div>
          ) : configs.length === 0 ? (
            <div className="text-center py-12">
              <Brain className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
              <h3 className="text-lg font-medium mb-2">No LLM providers configured</h3>
              <p className="text-muted-foreground mb-4">
                Add your first AI provider to enable chat, code conversion, and migration features.
              </p>
              <Button onClick={() => setDialogOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Add Provider
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {configs.map((cfg) => {
                const provider = getProviderInfo(cfg.provider);
                return (
                  <div
                    key={cfg.id}
                    className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 rounded-lg border transition-colors ${
                      cfg.isDefault
                        ? 'border-primary/50 bg-primary/5'
                        : 'hover:bg-muted/50'
                    }`}
                  >
                    <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                      <div className="flex-shrink-0 p-2 rounded-lg bg-muted">
                        <ProviderLogo provider={cfg.provider} className="h-6 w-6" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-medium break-words">{cfg.displayName}</h4>
                          {cfg.isDefault && (
                            <Badge variant="default" className="flex-shrink-0">
                              <Star className="mr-1 h-3 w-3" /> Default
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted-foreground mt-0.5">
                          <span>{provider?.name || cfg.provider}</span>
                          <span className="text-muted-foreground/50">/</span>
                          <span className="break-words">{getModelName(cfg.provider, cfg.model)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:ml-4 flex-shrink-0 border-t sm:border-t-0 pt-3 sm:pt-0">
                      {!cfg.isDefault && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="min-h-[44px] sm:min-h-8"
                          onClick={() => handleSetDefault(cfg.id)}
                          disabled={settingDefaultId === cfg.id}
                        >
                          {settingDefaultId === cfg.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <><Check className="mr-1 h-3 w-3" /> Set Default</>
                          )}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-destructive hover:text-destructive hover:bg-destructive/10 min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8"
                        onClick={() => handleDelete(cfg.id, cfg.displayName)}
                        disabled={deletingId === cfg.id}
                      >
                        {deletingId === cfg.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Task Routing */}
      {configs.length > 0 && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Task Routing</CardTitle>
            <CardDescription>Assign a specific model to each operation. Leave as "Default" to use the starred provider.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {[
              { key: 'code_conversion', label: 'Code Conversion', desc: 'Apex → C# / Deluge conversion' },
              { key: 'validation', label: 'Validation & Fix', desc: 'Code review + fix loop' },
              { key: 'agent_chat', label: 'Agent Chat', desc: 'AI assistant / metadata chat' },
              { key: 'indexing', label: 'Indexing', desc: 'Vector embedding & search' },
            ].map(({ key, label, desc }) => (
              <div key={key} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{label}</p>
                  <p className="text-xs text-muted-foreground">{desc}</p>
                </div>
                <Select value={(routing as any)[key] || '__default__'} onValueChange={(val) => setRouting(r => ({ ...r, [key]: val === '__default__' ? '' : val }))}>
                  <SelectTrigger className="w-full sm:w-72 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default__"><span className="flex items-center gap-1.5"><Star className="h-3 w-3 text-yellow-500" /> Default provider</span></SelectItem>
                    {configs.map(c => <SelectItem key={c.id} value={c.id}>{c.displayName}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ))}
            <div className="flex justify-end pt-2">
              <Button size="sm" onClick={handleSaveRouting} disabled={savingRouting}>
                {savingRouting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Saving...</> : 'Save Settings'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Fix Loop */}
      {configs.length > 0 && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Fix Loop</CardTitle>
            <CardDescription>When validation fails, automatically retry with the LLM up to N times. Escalate to a more powerful model on later attempts.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">MAX RETRIES</p>
                <div className="flex gap-1.5">
                  {[1,2,3,4,5].map(n => (
                    <button key={n} type="button" onClick={() => setFixLoop(fl => ({ ...fl, maxRetries: n }))}
                      className={cn('h-8 w-8 rounded-md text-sm font-medium transition-colors border', fixLoop.maxRetries === n ? 'bg-primary text-primary-foreground border-primary' : 'bg-background border-border hover:bg-muted')}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">ESCALATE AFTER</p>
                <div className="flex gap-1.5">
                  {[1,2,3,4].map(n => (
                    <button key={n} type="button" onClick={() => setFixLoop(fl => ({ ...fl, escalateAfter: n }))}
                      className={cn('h-8 w-8 rounded-md text-sm font-medium transition-colors border', fixLoop.escalateAfter === n ? 'bg-amber-500 text-white border-amber-500' : 'bg-background border-border hover:bg-muted')}>
                      {n}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground mt-1">retries, switch to →</p>
              </div>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">ESCALATION MODEL</p>
              <Select value={fixLoop.escalationConfigId || '__default__'} onValueChange={(val) => setFixLoop(fl => ({ ...fl, escalationConfigId: val === '__default__' ? '' : val }))}>
                <SelectTrigger className="w-full sm:w-72 text-xs"><SelectValue placeholder="Select escalation model..." /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__default__">Same as default</SelectItem>
                  {configs.map(c => <SelectItem key={c.id} value={c.id}>{c.displayName}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-2">Retry attempts:</p>
              <div className="flex gap-2 flex-wrap">
                {Array.from({ length: fixLoop.maxRetries }, (_, i) => {
                  const isEscalated = i + 1 > fixLoop.escalateAfter;
                  const label = isEscalated ? (configs.find(c => c.id === fixLoop.escalationConfigId)?.displayName || 'Escalation Model') : (configs.find(c => c.isDefault)?.displayName || 'Default');
                  return (
                    <span key={i} className={cn('text-xs px-2.5 py-1 rounded-full font-medium', isEscalated ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400' : 'bg-primary/10 text-primary')}>
                      Try {i + 1}: {label}
                    </span>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end">
              <Button size="sm" onClick={handleSaveFixLoop} disabled={savingFixLoop}>
                {savingFixLoop ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Saving...</> : 'Save Settings'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Info section */}
      {configs.length > 0 && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-sm">How it works</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2">
            <p>
              The <strong>default</strong> provider is used for all AI-powered features: chat conversations,
              code conversion (Apex to C#/Deluge), and migration guidance.
            </p>
            <p>
              Your API keys are encrypted using AES-256-GCM and are never exposed in the UI after saving.
              You can add multiple providers and switch the default at any time.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
