'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  ChevronLeft,
  Server,
  Database,
  Gauge,
  RefreshCw,
  Loader2,
  CheckCircle,
  XCircle,
  Trash2,
  Activity,
  Clock,
  HardDrive,
  Zap,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useApi } from '@/hooks/useApi';
import { OrbitLoader } from '@/components/orbit-loader';
import { toast } from 'sonner';

interface CacheStats {
  redis: {
    connected: boolean;
    keyCount: number;
    memoryUsed: string;
    uptime: number;
  };
  namespaces: string[];
}

interface HealthStatus {
  status: string;
  timestamp: string;
  services: {
    api: { status: string };
    cache: { status: string; keyCount: number; memoryUsed: string };
  };
  process: {
    memory: { heapUsedMB: number; heapTotalMB: number; heapPercent: number };
    uptime: { seconds: number; hours: number };
  };
}

interface TenantUsage {
  tenantId: string;
  searchCount: number;
  chatCount: number;
  agentRunCount: number;
  documentsIndexed: number;
  tokensUsed: number;
  lastActive: string;
}

interface RateLimitTier {
  maxRequests: number;
  windowMs: number;
}

export default function ScalingPage() {
  const api = useApi();
  const [loading, setLoading] = useState(true);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [usage, setUsage] = useState<TenantUsage | null>(null);
  const [rateLimits, setRateLimits] = useState<Record<string, RateLimitTier>>({});
  const [invalidating, setInvalidating] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [cacheRes, healthRes, usageRes, limitsRes] = await Promise.all([
        api.get('/v1/scaling/cache/stats').catch(() => null),
        api.get('/v1/scaling/health').catch(() => null),
        api.get('/v1/scaling/tenant/usage').catch(() => null),
        api.get('/v1/scaling/rate-limits').catch(() => null),
      ]);

      if (cacheRes?.ok) setCacheStats(await cacheRes.json());
      if (healthRes?.ok) setHealth(await healthRes.json());
      if (usageRes?.ok) setUsage(await usageRes.json());
      if (limitsRes?.ok) {
        const data = await limitsRes.json();
        setRateLimits(data.tiers || {});
      }
    } catch {
      toast.error('Failed to load scaling data');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleInvalidateCache = async () => {
    setInvalidating(true);
    try {
      const res = await api.post('/v1/scaling/cache/invalidate', {});
      if (res.ok) {
        const data = await res.json();
        toast.success(`Invalidated ${data.keysDeleted} cache keys`);
        fetchData();
      } else {
        toast.error('Failed to invalidate cache');
      }
    } catch {
      toast.error('Failed to invalidate cache');
    } finally {
      setInvalidating(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <OrbitLoader size="lg" />
      </div>
    );
  }

  return (
    <div className="container max-w-6xl py-8 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/settings">
              <ChevronLeft className="h-5 w-5" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Server className="h-6 w-6 text-primary" />
              Scaling & Performance
            </h1>
            <p className="text-muted-foreground">
              Cache, rate limits, and system health
            </p>
          </div>
        </div>
        <Button variant="outline" onClick={() => fetchData()}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Activity className="h-4 w-4" />
              Status
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              {health?.status === 'healthy' ? (
                <CheckCircle className="h-5 w-5 text-green-500" />
              ) : (
                <XCircle className="h-5 w-5 text-yellow-500" />
              )}
              <span className="font-medium capitalize">{health?.status || 'Unknown'}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Database className="h-4 w-4" />
              Cache Keys
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {cacheStats?.redis.keyCount?.toLocaleString() || 0}
            </p>
            <p className="text-xs text-muted-foreground">
              {cacheStats?.redis.memoryUsed || '0B'} used
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <HardDrive className="h-4 w-4" />
              Memory
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{health?.process.memory.heapPercent || 0}%</p>
            <Progress value={health?.process.memory.heapPercent || 0} className="h-1 mt-1" />
            <p className="text-xs text-muted-foreground mt-1">
              {health?.process.memory.heapUsedMB || 0} / {health?.process.memory.heapTotalMB || 0} MB
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Clock className="h-4 w-4" />
              Uptime
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{health?.process.uptime.hours || 0}h</p>
            <p className="text-xs text-muted-foreground">
              {Math.floor((health?.process.uptime.seconds || 0) / 60)} minutes
            </p>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="cache">
        <TabsList>
          <TabsTrigger value="cache">Cache</TabsTrigger>
          <TabsTrigger value="usage">Usage</TabsTrigger>
          <TabsTrigger value="limits">Rate Limits</TabsTrigger>
        </TabsList>

        <TabsContent value="cache" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Database className="h-5 w-5" />
                    Redis Cache
                  </CardTitle>
                  <CardDescription>Distributed caching layer status</CardDescription>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleInvalidateCache}
                  disabled={invalidating}
                >
                  {invalidating ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  ) : (
                    <Trash2 className="h-4 w-4 mr-2" />
                  )}
                  Clear Cache
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                  {cacheStats?.redis.connected ? (
                    <CheckCircle className="h-5 w-5 text-green-500" />
                  ) : (
                    <XCircle className="h-5 w-5 text-red-500" />
                  )}
                  <span>{cacheStats?.redis.connected ? 'Connected' : 'Disconnected'}</span>
                </div>
                <Badge variant="outline">
                  Uptime: {Math.round((cacheStats?.redis.uptime || 0) / 3600)}h
                </Badge>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {cacheStats?.namespaces.map((ns) => (
                  <div key={ns} className="p-3 rounded-lg bg-muted/50">
                    <p className="text-xs text-muted-foreground uppercase">{ns}</p>
                    <p className="font-mono text-sm">gruveon:{ns}:*</p>
                  </div>
                ))}
              </div>

              <Alert>
                <Zap className="h-4 w-4" />
                <AlertDescription>
                  Cache automatically expires. Clear cache only if you need to force refresh data.
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="usage" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Tenant Usage (Last 30 Days)</CardTitle>
              <CardDescription>
                Resource consumption for your organization
              </CardDescription>
            </CardHeader>
            <CardContent>
              {usage ? (
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  <div className="p-4 rounded-lg bg-muted/50">
                    <p className="text-xs text-muted-foreground">Searches</p>
                    <p className="text-2xl font-bold">{usage.searchCount.toLocaleString()}</p>
                  </div>
                  <div className="p-4 rounded-lg bg-muted/50">
                    <p className="text-xs text-muted-foreground">Chat Messages</p>
                    <p className="text-2xl font-bold">{usage.chatCount.toLocaleString()}</p>
                  </div>
                  <div className="p-4 rounded-lg bg-muted/50">
                    <p className="text-xs text-muted-foreground">Agent Runs</p>
                    <p className="text-2xl font-bold">{usage.agentRunCount.toLocaleString()}</p>
                  </div>
                  <div className="p-4 rounded-lg bg-muted/50">
                    <p className="text-xs text-muted-foreground">Documents</p>
                    <p className="text-2xl font-bold">{usage.documentsIndexed.toLocaleString()}</p>
                  </div>
                  <div className="p-4 rounded-lg bg-muted/50">
                    <p className="text-xs text-muted-foreground">Tokens Used</p>
                    <p className="text-2xl font-bold">{usage.tokensUsed.toLocaleString()}</p>
                  </div>
                  <div className="p-4 rounded-lg bg-muted/50">
                    <p className="text-xs text-muted-foreground">Last Active</p>
                    <p className="text-sm font-medium">
                      {usage.lastActive
                        ? new Date(usage.lastActive).toLocaleDateString()
                        : 'N/A'}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-muted-foreground">No usage data available</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="limits" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Gauge className="h-5 w-5" />
                Rate Limit Tiers
              </CardTitle>
              <CardDescription>
                Request limits applied to different operation types
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {Object.entries(rateLimits).map(([tier, config]) => (
                  <div key={tier} className="p-4 rounded-lg border">
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-medium capitalize">{tier}</span>
                      <Badge variant="outline">{config.maxRequests}/min</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {config.maxRequests} requests per {config.windowMs / 1000}s window
                    </p>
                  </div>
                ))}
              </div>

              <Alert className="mt-4">
                <Gauge className="h-4 w-4" />
                <AlertDescription>
                  Rate limits are enforced per-user and per-organization. Exceeding limits returns HTTP 429.
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
