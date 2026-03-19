'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  ChevronLeft,
  Loader2,
  Zap,
  DollarSign,
  Cpu,
  Sparkles,
  Code,
  BarChart2,
  MessageSquare,
  RefreshCw,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useApi } from '@/hooks/useApi';
import { OrbitLoader } from '@/components/orbit-loader';
import { Alert, AlertDescription } from '@/components/ui/alert';

interface Model {
  id: string;
  provider: string;
  name: string;
  displayName: string;
  tier: 'economy' | 'standard' | 'premium';
  contextWindow: number;
  inputPricePer1M: number;
  outputPricePer1M: number;
  capabilities: string[];
}

interface Provider {
  id: string;
  name: string;
  isConfigured: boolean;
  modelCount: number;
}

interface CostSummary {
  totalCost: number;
  totalTokens: number;
  callCount: number;
  byModel: { model: string; cost: number; calls: number }[];
}

const TIER_COLORS = {
  economy: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  standard: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
  premium: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300',
};

const CAPABILITY_ICONS: Record<string, React.ElementType> = {
  chat: MessageSquare,
  embedding: Cpu,
  code: Code,
  analysis: BarChart2,
  simple: Zap,
  complex: Sparkles,
};

export default function ModelHubPage() {
  const { apiFetch, isReady, connectionError } = useApi();
  const [models, setModels] = useState<Model[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [costSummary, setCostSummary] = useState<CostSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'models' | 'cost'>('models');
  const [filterProvider, setFilterProvider] = useState<string>('all');
  const [filterTier, setFilterTier] = useState<string>('all');
  const [filterTask, setFilterTask] = useState<string>('all');

  const fetchData = useCallback(async () => {
    try {
      const [modelsData, providersData, costData] = await Promise.all([
        apiFetch('/v1/model-hub/models'),
        apiFetch('/v1/model-hub/providers'),
        apiFetch('/v1/model-hub/cost/user'),
      ]);
      setModels((modelsData.models as Model[]) || []);
      setProviders((providersData.providers as Provider[]) || []);
      setCostSummary(costData as CostSummary);
    } catch (e) {
      console.error('Failed to fetch model hub data:', e);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (!isReady) return;
    fetchData();
  }, [isReady, fetchData]);

  const filteredModels = models.filter((m) => {
    if (filterProvider !== 'all' && m.provider !== filterProvider) return false;
    if (filterTier !== 'all' && m.tier !== filterTier) return false;
    if (filterTask !== 'all' && !m.capabilities.includes(filterTask)) return false;
    return true;
  });

  const configuredProviders = providers.filter((p) => p.isConfigured);

  return (
    <div className="flex flex-1 flex-col gap-6 p-4 md:p-6">
      {connectionError && (
        <Alert variant="destructive">
          <AlertDescription>Cannot connect to the API.</AlertDescription>
        </Alert>
      )}

      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/settings">
            <ChevronLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Model Hub</h1>
          <p className="text-muted-foreground">
            Multi-provider LLM routing, model registry, and cost tracking.
          </p>
        </div>
      </div>

      {loading ? (
        <OrbitLoader />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Configured Providers</CardDescription>
                <CardTitle className="text-2xl">{configuredProviders.length}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-muted-foreground text-xs">
                  of {providers.length} available
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Available Models</CardDescription>
                <CardTitle className="text-2xl">{models.length}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-muted-foreground text-xs">
                  across all providers
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total Cost (All Time)</CardDescription>
                <CardTitle className="text-2xl">${costSummary?.totalCost.toFixed(4) || '0.00'}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-muted-foreground text-xs">
                  {costSummary?.callCount || 0} API calls
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total Tokens</CardDescription>
                <CardTitle className="text-2xl">{(costSummary?.totalTokens || 0).toLocaleString()}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-muted-foreground text-xs">
                  input + output
                </p>
              </CardContent>
            </Card>
          </div>

          <Tabs value={tab} onValueChange={(v) => setTab(v as 'models' | 'cost')}>
            <TabsList>
              <TabsTrigger value="models">Model Registry</TabsTrigger>
              <TabsTrigger value="cost">Cost Breakdown</TabsTrigger>
            </TabsList>

            <TabsContent value="models" className="mt-4 space-y-4">
              <div className="flex flex-wrap gap-3">
                <Select value={filterProvider} onValueChange={setFilterProvider}>
                  <SelectTrigger className="w-40">
                    <SelectValue placeholder="Provider" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Providers</SelectItem>
                    {providers.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} {p.isConfigured && '✓'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={filterTier} onValueChange={setFilterTier}>
                  <SelectTrigger className="w-32">
                    <SelectValue placeholder="Tier" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Tiers</SelectItem>
                    <SelectItem value="economy">Economy</SelectItem>
                    <SelectItem value="standard">Standard</SelectItem>
                    <SelectItem value="premium">Premium</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={filterTask} onValueChange={setFilterTask}>
                  <SelectTrigger className="w-36">
                    <SelectValue placeholder="Capability" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Tasks</SelectItem>
                    <SelectItem value="chat">Chat</SelectItem>
                    <SelectItem value="embedding">Embedding</SelectItem>
                    <SelectItem value="code">Code</SelectItem>
                    <SelectItem value="analysis">Analysis</SelectItem>
                  </SelectContent>
                </Select>

                <Button variant="outline" size="icon" onClick={fetchData}>
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredModels.map((model) => {
                  const providerConfigured = providers.find((p) => p.id === model.provider)?.isConfigured;
                  return (
                    <Card key={model.id} className={!providerConfigured ? 'opacity-60' : ''}>
                      <CardHeader className="pb-2">
                        <div className="flex items-start justify-between">
                          <div>
                            <CardTitle className="text-base">{model.displayName}</CardTitle>
                            <CardDescription>{model.provider}</CardDescription>
                          </div>
                          <Badge className={TIER_COLORS[model.tier]}>{model.tier}</Badge>
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        <div className="flex flex-wrap gap-1">
                          {model.capabilities.map((cap) => {
                            const Icon = CAPABILITY_ICONS[cap] || Zap;
                            return (
                              <Badge key={cap} variant="outline" className="text-xs">
                                <Icon className="mr-1 h-3 w-3" />
                                {cap}
                              </Badge>
                            );
                          })}
                        </div>
                        <div className="text-muted-foreground text-xs space-y-1">
                          <div className="flex justify-between">
                            <span>Context:</span>
                            <span>{(model.contextWindow / 1000).toFixed(0)}K tokens</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Input:</span>
                            <span>${model.inputPricePer1M}/1M tokens</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Output:</span>
                            <span>${model.outputPricePer1M}/1M tokens</span>
                          </div>
                        </div>
                        {!providerConfigured && (
                          <p className="text-xs text-amber-600 dark:text-amber-400">
                            Provider not configured
                          </p>
                        )}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </TabsContent>

            <TabsContent value="cost" className="mt-4 space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Cost by Model</CardTitle>
                  <CardDescription>Token usage and cost breakdown per model</CardDescription>
                </CardHeader>
                <CardContent>
                  {costSummary?.byModel.length ? (
                    <div className="space-y-3">
                      {costSummary.byModel
                        .sort((a, b) => b.cost - a.cost)
                        .map((item) => (
                          <div key={item.model} className="flex items-center justify-between border-b pb-2">
                            <div>
                              <p className="font-medium">{item.model}</p>
                              <p className="text-muted-foreground text-xs">{item.calls} calls</p>
                            </div>
                            <div className="text-right">
                              <p className="font-medium">${item.cost.toFixed(4)}</p>
                            </div>
                          </div>
                        ))}
                    </div>
                  ) : (
                    <p className="text-muted-foreground text-center py-8">
                      No usage data yet. Cost will appear here after making LLM calls.
                    </p>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}
