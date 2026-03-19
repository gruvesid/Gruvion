'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  BarChart3,
  Coins,
  Cpu,
  ArrowUpRight,
  ArrowDownLeft,
  MessageSquare,
  Code2,
  Sparkles,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Filter,
  ChevronRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { useApi } from '@/hooks/useApi';
import { OrbitLoader } from '@/components/orbit-loader';
import { formatInTimezone } from '@/lib/timezone';

interface UsageLog {
  id: string;
  userId: string;
  orgId: string | null;
  orgName: string | null;
  callType: string;
  provider: string | null;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  durationMs: number | null;
  status: string;
  errorMessage: string | null;
  metadata: any;
  createdAt: string;
}

interface UsageStats {
  totalCalls: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  totalCost: number;
}

const CALL_TYPE_CONFIG: Record<string, { label: string; icon: any; color: string }> = {
  chat: { label: 'Agent Chat', icon: MessageSquare, color: 'text-blue-500' },
  migrate: { label: 'Code Convert', icon: Code2, color: 'text-emerald-500' },
  index: { label: 'Indexing', icon: Cpu, color: 'text-purple-500' },
  wisdom: { label: 'Sense', icon: Sparkles, color: 'text-amber-500' },
};


function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export default function LLMUsagePage() {
  const { apiFetch, isReady } = useApi();
  const [logs, setLogs] = useState<UsageLog[]>([]);
  const [stats, setStats] = useState<UsageStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<string | null>(null);

  const fetchUsage = useCallback(async () => {
    try {
      const params = filterType ? `?callType=${filterType}` : '';
      const data = await apiFetch(`/api/llm-usage${params}`);
      setLogs(data.logs || []);
      setStats(data.stats || null);
    } catch (err) {
      console.error('Failed to fetch LLM usage:', err);
    }
  }, [apiFetch, filterType]);

  useEffect(() => {
    if (!isReady) return;
    fetchUsage().then(() => setLoading(false));
  }, [isReady, fetchUsage]);

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <OrbitLoader size="md" text="Loading LLM usage..." />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
          <BarChart3 className="h-6 w-6 text-primary" />
          LLM Usage History
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Track all AI/LLM calls across your account with token usage and costs
        </p>
      </div>

      {/* Stats Cards */}
      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
          <Card className="border-border/60">
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold tabular-nums">{stats.totalCalls.toLocaleString()}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Total Calls</p>
            </CardContent>
          </Card>
          <Card className="border-border/60">
            <CardContent className="p-4 text-center">
              <div className="flex items-center justify-center gap-1">
                <ArrowUpRight className="h-3.5 w-3.5 text-blue-500" />
                <p className="text-2xl font-bold tabular-nums text-blue-500">
                  {stats.totalInputTokens > 1_000_000
                    ? `${(stats.totalInputTokens / 1_000_000).toFixed(1)}M`
                    : stats.totalInputTokens > 1000
                      ? `${(stats.totalInputTokens / 1000).toFixed(1)}K`
                      : stats.totalInputTokens.toLocaleString()}
                </p>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">Input Tokens</p>
            </CardContent>
          </Card>
          <Card className="border-border/60">
            <CardContent className="p-4 text-center">
              <div className="flex items-center justify-center gap-1">
                <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-500" />
                <p className="text-2xl font-bold tabular-nums text-emerald-500">
                  {stats.totalOutputTokens > 1_000_000
                    ? `${(stats.totalOutputTokens / 1_000_000).toFixed(1)}M`
                    : stats.totalOutputTokens > 1000
                      ? `${(stats.totalOutputTokens / 1000).toFixed(1)}K`
                      : stats.totalOutputTokens.toLocaleString()}
                </p>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">Output Tokens</p>
            </CardContent>
          </Card>
          <Card className="border-border/60">
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-bold tabular-nums">{stats.totalTokens.toLocaleString()}</p>
              <p className="text-xs text-muted-foreground mt-0.5">Total Tokens</p>
            </CardContent>
          </Card>
          <Card className="border-border/60">
            <CardContent className="p-4 text-center">
              <div className="flex items-center justify-center gap-1">
                <Coins className="h-3.5 w-3.5 text-amber-500" />
                <p className="text-2xl font-bold tabular-nums text-amber-500">
                  ${stats.totalCost.toFixed(4)}
                </p>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">Total Cost</p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Filters */}
      <div className="flex items-center gap-2 mb-4">
        <Filter className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="text-xs text-muted-foreground font-medium">Filter:</span>
        <button
          onClick={() => setFilterType(null)}
          className={cn(
            'px-2.5 py-1 rounded-md text-xs font-medium transition-colors',
            !filterType ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'
          )}
        >
          All
        </button>
        {Object.entries(CALL_TYPE_CONFIG).map(([type, cfg]) => (
          <button
            key={type}
            onClick={() => setFilterType(type)}
            className={cn(
              'px-2.5 py-1 rounded-md text-xs font-medium transition-colors flex items-center gap-1',
              filterType === type ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'
            )}
          >
            <cfg.icon className="h-3 w-3" />
            {cfg.label}
          </button>
        ))}
      </div>

      {/* Usage Table */}
      {logs.length === 0 ? (
        <Card className="border-border/60 border-dashed">
          <CardContent className="py-16 text-center">
            <BarChart3 className="h-10 w-10 mx-auto text-muted-foreground/50 mb-3" />
            <h3 className="text-sm font-medium mb-1">No LLM usage yet</h3>
            <p className="text-xs text-muted-foreground">
              Usage will appear here after you use Agent Chat or Code Converter
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-border/60">
          <div className="overflow-x-auto overflow-y-auto max-h-[600px]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-[11px] h-9 sticky top-0 bg-card z-10">Time</TableHead>
                  <TableHead className="text-[11px] h-9 sticky top-0 bg-card z-10">Type</TableHead>
                  <TableHead className="text-[11px] h-9 sticky top-0 bg-card z-10">Model</TableHead>
                  <TableHead className="text-[11px] h-9 sticky top-0 bg-card z-10">Org</TableHead>
                  <TableHead className="text-[11px] h-9 sticky top-0 bg-card z-10 text-right">Input</TableHead>
                  <TableHead className="text-[11px] h-9 sticky top-0 bg-card z-10 text-right">Output</TableHead>
                  <TableHead className="text-[11px] h-9 sticky top-0 bg-card z-10 text-right">Cost</TableHead>
                  <TableHead className="text-[11px] h-9 sticky top-0 bg-card z-10 text-right">Duration</TableHead>
                  <TableHead className="text-[11px] h-9 sticky top-0 bg-card z-10 text-center">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((log) => {
                  const typeCfg = CALL_TYPE_CONFIG[log.callType] || { label: log.callType, icon: Cpu, color: 'text-muted-foreground' };
                  const TypeIcon = typeCfg.icon;
                  return (
                    <TableRow key={log.id} className="hover:bg-muted/30">
                      <TableCell className="py-2 px-3 text-xs text-muted-foreground whitespace-nowrap">
                        {formatInTimezone(log.createdAt, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </TableCell>
                      <TableCell className="py-2 px-3">
                        <div className="flex items-center gap-1.5">
                          <TypeIcon className={cn('h-3.5 w-3.5', typeCfg.color)} />
                          <span className="text-xs font-medium">{typeCfg.label}</span>
                        </div>
                      </TableCell>
                      <TableCell className="py-2 px-3">
                        <Badge variant="outline" className="text-[10px] px-1.5 font-mono h-5">
                          {log.model || 'N/A'}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-2 px-3">
                        {log.orgName ? (
                          <Link
                            href={`/orgs/${log.orgId}`}
                            className="inline-flex items-center gap-0.5 text-xs text-primary hover:underline truncate max-w-[120px] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 rounded"
                            aria-label={`Open org ${log.orgName}`}
                          >
                            <span className="truncate">{log.orgName}</span>
                            <ChevronRight className="h-3 w-3 shrink-0" />
                          </Link>
                        ) : (
                          <span className="text-xs text-muted-foreground/50">—</span>
                        )}
                      </TableCell>
                      <TableCell className="py-2 px-3 text-right">
                        <span className="text-xs tabular-nums text-blue-500 font-medium">
                          {log.inputTokens.toLocaleString()}
                        </span>
                      </TableCell>
                      <TableCell className="py-2 px-3 text-right">
                        <span className="text-xs tabular-nums text-emerald-500 font-medium">
                          {log.outputTokens.toLocaleString()}
                        </span>
                      </TableCell>
                      <TableCell className="py-2 px-3 text-right">
                        <span className="text-xs tabular-nums text-amber-500 font-semibold">
                          ${log.costUsd.toFixed(4)}
                        </span>
                      </TableCell>
                      <TableCell className="py-2 px-3 text-right">
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {log.durationMs ? formatDuration(log.durationMs) : '—'}
                        </span>
                      </TableCell>
                      <TableCell className="py-2 px-3 text-center">
                        {log.status === 'success' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 mx-auto" />
                        ) : (
                          <span title={log.errorMessage || 'Error'}>
                            <XCircle className="h-3.5 w-3.5 text-red-500 mx-auto" />
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}
    </div>
  );
}
