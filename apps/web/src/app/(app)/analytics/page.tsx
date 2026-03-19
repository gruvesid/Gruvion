'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  RefreshCw,
  Search,
  Bot,
  Coins,
  AlertCircle,
  TrendingUp,
  TrendingDown,
  Minus,
  Activity,
  Users,
  Download,
  BarChart3,
  Building2,
  Calendar,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Progress } from '@/components/ui/progress';
import { useApi } from '@/hooks/useApi';
import { OrbitLoader } from '@/components/orbit-loader';
import { toast } from 'sonner';

interface DashboardData {
  range: string;
  activity: {
    searches: number;
    agentRuns: number;
    chats: number;
    tokensUsed: number;
    activeUsers: number;
  };
  search: {
    total: number;
    uniqueUsers: number;
    avgResults: number;
    zeroResultRate: number;
  };
  agents: {
    total: number;
    uniqueAgents: number;
    successRate: number;
    avgDuration: number;
  };
  tokens: {
    total: number;
    cost: number;
    input: number;
    output: number;
  };
  knowledgeGaps: Array<{ query: string; searchCount: number; avgResults: number }>;
  trending: Array<{ query: string; count: number; trend: 'up' | 'down' | 'stable' }>;
}

interface SearchAnalytics {
  totalSearches: number;
  uniqueUsers: number;
  avgResultCount: number;
  zeroResultSearches: number;
  zeroResultRate: number;
  popularQueries: Array<{ query: string; count: number }>;
  zeroResultQueries: Array<{ query: string; count: number }>;
  searchesByDay: Array<{ date: string; count: number }>;
}

interface AgentAnalytics {
  totalRuns: number;
  uniqueAgents: number;
  uniqueUsers: number;
  successRate: number;
  avgDurationMs: number;
  runsByStatus: Record<string, number>;
  topAgents: Array<{ agentId: string; agentName: string; runs: number; successRate: number }>;
  runsByDay: Array<{ date: string; count: number; successCount: number }>;
}

interface TokenAnalytics {
  totalTokens: number;
  totalCost: number;
  inputTokens: number;
  outputTokens: number;
  byModel: Array<{ model: string; tokens: number; cost: number; calls: number }>;
  byFeature: Array<{ feature: string; tokens: number; cost: number }>;
  byDay: Array<{ date: string; tokens: number; cost: number }>;
}

interface OrgCostSummary {
  orgId: string;
  totalCost: number;
  totalTokens: number;
  totalCalls: number;
  byModel: Array<{ model: string; tokens: number; cost: number; calls: number }>;
  byFeature: Array<{ feature: string; tokens: number; cost: number }>;
  byDay: Array<{ date: string; tokens: number; cost: number }>;
}

interface UsageTrends {
  orgId: string;
  weeks: Array<{
    weekStart: string;
    weekEnd: string;
    totalCost: number;
    totalTokens: number;
    totalCalls: number;
  }>;
  trends: {
    costChange: number;
    tokenChange: number;
    callsChange: number;
  };
}

export default function AnalyticsPage() {
  const api = useApi();
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState<string>('30d');
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [searchData, setSearchData] = useState<SearchAnalytics | null>(null);
  const [agentData, setAgentData] = useState<AgentAnalytics | null>(null);
  const [tokenData, setTokenData] = useState<TokenAnalytics | null>(null);
  const [orgCostData, setOrgCostData] = useState<OrgCostSummary | null>(null);
  const [usageTrends, setUsageTrends] = useState<UsageTrends | null>(null);
  const [exporting, setExporting] = useState(false);

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await api.get(`/v1/analytics/dashboard?range=${range}`);
      if (res.ok) {
        const data = (await res.json()) as DashboardData;
        setDashboard(data);
      }
    } catch (e) {
      console.error('Failed to fetch dashboard:', e);
    }
  }, [api, range]);

  const fetchSearchAnalytics = useCallback(async () => {
    try {
      const res = await api.get(`/v1/analytics/search?range=${range}`);
      if (res.ok) {
        setSearchData((await res.json()) as SearchAnalytics);
      }
    } catch (e) {
      console.error('Failed to fetch search analytics:', e);
    }
  }, [api, range]);

  const fetchAgentAnalytics = useCallback(async () => {
    try {
      const res = await api.get(`/v1/analytics/agents?range=${range}`);
      if (res.ok) {
        setAgentData((await res.json()) as AgentAnalytics);
      }
    } catch (e) {
      console.error('Failed to fetch agent analytics:', e);
    }
  }, [api, range]);

  const fetchTokenAnalytics = useCallback(async () => {
    try {
      const res = await api.get(`/v1/analytics/tokens?range=${range}`);
      if (res.ok) {
        setTokenData((await res.json()) as TokenAnalytics);
      }
    } catch (e) {
      console.error('Failed to fetch token analytics:', e);
    }
  }, [api, range]);

  const fetchOrgCosts = useCallback(async () => {
    try {
      const res = await api.get(`/v1/analytics/costs/org?range=${range}`);
      if (res.ok) {
        setOrgCostData((await res.json()) as OrgCostSummary);
      }
    } catch (e) {
      console.error('Failed to fetch org costs:', e);
    }
  }, [api, range]);

  const fetchUsageTrends = useCallback(async () => {
    try {
      const res = await api.get(`/v1/analytics/costs/trends?weeks=8`);
      if (res.ok) {
        setUsageTrends((await res.json()) as UsageTrends);
      }
    } catch (e) {
      console.error('Failed to fetch usage trends:', e);
    }
  }, [api]);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    await Promise.all([fetchDashboard(), fetchSearchAnalytics(), fetchAgentAnalytics(), fetchTokenAnalytics(), fetchOrgCosts(), fetchUsageTrends()]);
    setLoading(false);
  }, [fetchDashboard, fetchSearchAnalytics, fetchAgentAnalytics, fetchTokenAnalytics, fetchOrgCosts, fetchUsageTrends]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleExport = async (type: string) => {
    setExporting(true);
    try {
      const res = await api.get(`/v1/analytics/export?type=${type}&range=${range}&format=json`);
      if (res.ok) {
        const data = await res.json();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${type}-analytics-${range}.json`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success('Analytics exported');
      }
    } catch (e) {
      toast.error('Export failed');
    }
    setExporting(false);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <OrbitLoader size="lg" />
      </div>
    );
  }

  const formatNumber = (n: number) => n.toLocaleString();
  const formatCost = (n: number) => `$${n.toFixed(2)}`;
  const formatDuration = (ms: number) => (ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`);

  return (
    <div className="container max-w-7xl py-8 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/settings">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <BarChart3 className="h-6 w-6" />
              Analytics Dashboard
            </h1>
            <p className="text-sm text-muted-foreground">Search, agent, and token usage analytics</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Select value={range} onValueChange={setRange}>
            <SelectTrigger className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="24h">Last 24h</SelectItem>
              <SelectItem value="7d">Last 7 days</SelectItem>
              <SelectItem value="30d">Last 30 days</SelectItem>
              <SelectItem value="90d">Last 90 days</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="outline" size="icon" onClick={fetchAll}>
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {dashboard && (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1">
                <Search className="h-3 w-3" /> Searches
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatNumber(dashboard.search.total)}</div>
              <p className="text-xs text-muted-foreground">{dashboard.search.uniqueUsers} users</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1">
                <Bot className="h-3 w-3" /> Agent Runs
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatNumber(dashboard.agents.total)}</div>
              <p className="text-xs text-muted-foreground">{dashboard.agents.successRate}% success</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1">
                <Coins className="h-3 w-3" /> Token Cost
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatCost(dashboard.tokens.cost)}</div>
              <p className="text-xs text-muted-foreground">{formatNumber(dashboard.tokens.total)} tokens</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1">
                <AlertCircle className="h-3 w-3" /> Zero Results
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{dashboard.search.zeroResultRate}%</div>
              <p className="text-xs text-muted-foreground">avg {dashboard.search.avgResults} results</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1">
                <Users className="h-3 w-3" /> Active Users
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatNumber(dashboard.activity.activeUsers)}</div>
              <p className="text-xs text-muted-foreground">{dashboard.activity.chats} chats</p>
            </CardContent>
          </Card>
        </div>
      )}

      <Tabs defaultValue="search" className="space-y-4">
        <TabsList>
          <TabsTrigger value="search">Search</TabsTrigger>
          <TabsTrigger value="agents">Agents</TabsTrigger>
          <TabsTrigger value="tokens">Tokens</TabsTrigger>
          <TabsTrigger value="costs">Org Costs</TabsTrigger>
          <TabsTrigger value="gaps">Knowledge Gaps</TabsTrigger>
        </TabsList>

        <TabsContent value="search" className="space-y-4">
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => handleExport('search')} disabled={exporting}>
              <Download className="h-4 w-4 mr-2" />
              Export
            </Button>
          </div>

          {searchData && (
            <div className="grid md:grid-cols-2 gap-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Popular Queries</CardTitle>
                  <CardDescription>Most frequent searches</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {searchData.popularQueries.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No search data yet</p>
                  ) : (
                    searchData.popularQueries.map((q, i) => (
                      <div key={i} className="flex items-center justify-between">
                        <span className="text-sm truncate max-w-[200px]">{q.query}</span>
                        <Badge variant="secondary">{q.count}</Badge>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Zero Result Queries</CardTitle>
                  <CardDescription>Searches with no results</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {searchData.zeroResultQueries.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No zero-result queries</p>
                  ) : (
                    searchData.zeroResultQueries.map((q, i) => (
                      <div key={i} className="flex items-center justify-between">
                        <span className="text-sm truncate max-w-[200px]">{q.query}</span>
                        <Badge variant="destructive">{q.count}</Badge>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card className="md:col-span-2">
                <CardHeader>
                  <CardTitle className="text-lg">Search Volume by Day</CardTitle>
                </CardHeader>
                <CardContent>
                  {searchData.searchesByDay.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No data</p>
                  ) : (
                    <div className="h-32 flex items-end gap-1">
                      {searchData.searchesByDay.slice(-14).map((d, i) => {
                        const max = Math.max(...searchData.searchesByDay.map((x) => x.count)) || 1;
                        const height = (d.count / max) * 100;
                        return (
                          <div key={i} className="flex-1 flex flex-col items-center">
                            <div
                              className="w-full bg-primary/80 rounded-t"
                              style={{ height: `${height}%`, minHeight: d.count > 0 ? 4 : 0 }}
                              title={`${d.date}: ${d.count}`}
                            />
                            <span className="text-[10px] text-muted-foreground mt-1">
                              {d.date.split('-').slice(1).join('/')}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        <TabsContent value="agents" className="space-y-4">
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => handleExport('agents')} disabled={exporting}>
              <Download className="h-4 w-4 mr-2" />
              Export
            </Button>
          </div>

          {agentData && (
            <div className="grid md:grid-cols-2 gap-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Top Agents</CardTitle>
                  <CardDescription>Most active agents</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {agentData.topAgents.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No agent data yet</p>
                  ) : (
                    agentData.topAgents.map((a, i) => (
                      <div key={i} className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium">{a.agentName}</span>
                          <span className="text-sm text-muted-foreground">{a.runs} runs</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Progress value={a.successRate} className="h-2 flex-1" />
                          <span className="text-xs text-muted-foreground">{a.successRate}%</span>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Run Status</CardTitle>
                  <CardDescription>Distribution by status</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {Object.entries(agentData.runsByStatus).length === 0 ? (
                    <p className="text-sm text-muted-foreground">No data</p>
                  ) : (
                    Object.entries(agentData.runsByStatus).map(([status, count]) => (
                      <div key={status} className="flex items-center justify-between">
                        <span className="text-sm capitalize">{status}</span>
                        <Badge
                          variant={status === 'completed' ? 'default' : status === 'failed' ? 'destructive' : 'secondary'}
                        >
                          {count}
                        </Badge>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card className="md:col-span-2">
                <CardHeader>
                  <CardTitle className="text-lg">Agent Runs by Day</CardTitle>
                </CardHeader>
                <CardContent>
                  {agentData.runsByDay.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No data</p>
                  ) : (
                    <div className="h-32 flex items-end gap-1">
                      {agentData.runsByDay.slice(-14).map((d, i) => {
                        const max = Math.max(...agentData.runsByDay.map((x) => x.count)) || 1;
                        const height = (d.count / max) * 100;
                        const successHeight = (d.successCount / max) * 100;
                        return (
                          <div key={i} className="flex-1 flex flex-col items-center">
                            <div className="w-full relative" style={{ height: `${height}%`, minHeight: d.count > 0 ? 4 : 0 }}>
                              <div className="absolute inset-0 bg-muted rounded-t" />
                              <div
                                className="absolute bottom-0 left-0 right-0 bg-primary/80 rounded-t"
                                style={{ height: `${(d.successCount / d.count) * 100 || 0}%` }}
                              />
                            </div>
                            <span className="text-[10px] text-muted-foreground mt-1">
                              {d.date.split('-').slice(1).join('/')}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        <TabsContent value="tokens" className="space-y-4">
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => handleExport('tokens')} disabled={exporting}>
              <Download className="h-4 w-4 mr-2" />
              Export
            </Button>
          </div>

          {tokenData && (
            <div className="grid md:grid-cols-2 gap-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Usage by Model</CardTitle>
                  <CardDescription>Token consumption per model</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {tokenData.byModel.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No token data yet</p>
                  ) : (
                    tokenData.byModel.map((m, i) => (
                      <div key={i} className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium">{m.model}</span>
                          <span className="text-sm text-muted-foreground">{formatCost(m.cost)}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Progress
                            value={(m.tokens / (tokenData.totalTokens || 1)) * 100}
                            className="h-2 flex-1"
                          />
                          <span className="text-xs text-muted-foreground">{formatNumber(m.tokens)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Usage by Feature</CardTitle>
                  <CardDescription>Token consumption by call type</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {tokenData.byFeature.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No data</p>
                  ) : (
                    tokenData.byFeature.map((f, i) => (
                      <div key={i} className="flex items-center justify-between">
                        <span className="text-sm">{f.feature}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-muted-foreground">{formatNumber(f.tokens)}</span>
                          <Badge variant="outline">{formatCost(f.cost)}</Badge>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card className="md:col-span-2">
                <CardHeader>
                  <CardTitle className="text-lg">Token Cost by Day</CardTitle>
                </CardHeader>
                <CardContent>
                  {tokenData.byDay.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No data</p>
                  ) : (
                    <div className="h-32 flex items-end gap-1">
                      {tokenData.byDay.slice(-14).map((d, i) => {
                        const max = Math.max(...tokenData.byDay.map((x) => x.cost)) || 1;
                        const height = (d.cost / max) * 100;
                        return (
                          <div key={i} className="flex-1 flex flex-col items-center">
                            <div
                              className="w-full bg-amber-500/80 rounded-t"
                              style={{ height: `${height}%`, minHeight: d.cost > 0 ? 4 : 0 }}
                              title={`${d.date}: ${formatCost(d.cost)}`}
                            />
                            <span className="text-[10px] text-muted-foreground mt-1">
                              {d.date.split('-').slice(1).join('/')}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        <TabsContent value="costs" className="space-y-4">
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => handleExport('costs')} disabled={exporting}>
              <Download className="h-4 w-4 mr-2" />
              Export
            </Button>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {/* Cost Summary */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Building2 className="h-4 w-4" />
                  Organization Cost Summary
                </CardTitle>
                <CardDescription>Total costs for this organization</CardDescription>
              </CardHeader>
              <CardContent>
                {!orgCostData ? (
                  <p className="text-sm text-muted-foreground">No cost data yet</p>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-3 gap-4">
                      <div className="text-center p-3 bg-muted/30 rounded-lg">
                        <p className="text-2xl font-bold text-amber-500">{formatCost(orgCostData.totalCost)}</p>
                        <p className="text-xs text-muted-foreground">Total Cost</p>
                      </div>
                      <div className="text-center p-3 bg-muted/30 rounded-lg">
                        <p className="text-2xl font-bold">{formatNumber(orgCostData.totalTokens)}</p>
                        <p className="text-xs text-muted-foreground">Tokens</p>
                      </div>
                      <div className="text-center p-3 bg-muted/30 rounded-lg">
                        <p className="text-2xl font-bold">{formatNumber(orgCostData.totalCalls)}</p>
                        <p className="text-xs text-muted-foreground">API Calls</p>
                      </div>
                    </div>
                    {orgCostData.byModel.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-sm font-medium">By Model</p>
                        {orgCostData.byModel.slice(0, 5).map((m, i) => (
                          <div key={i} className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">{m.model}</span>
                            <span>{formatCost(m.cost)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Usage Trends */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Calendar className="h-4 w-4" />
                  Week-over-Week Trends
                </CardTitle>
                <CardDescription>Usage changes compared to last week</CardDescription>
              </CardHeader>
              <CardContent>
                {!usageTrends ? (
                  <p className="text-sm text-muted-foreground">No trend data yet</p>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-3 gap-4">
                      <div className="text-center p-3 bg-muted/30 rounded-lg">
                        <div className="flex items-center justify-center gap-1">
                          {usageTrends.trends.costChange > 0 ? (
                            <TrendingUp className="h-4 w-4 text-red-500" />
                          ) : usageTrends.trends.costChange < 0 ? (
                            <TrendingDown className="h-4 w-4 text-green-500" />
                          ) : (
                            <Minus className="h-4 w-4 text-muted-foreground" />
                          )}
                          <p className={`text-lg font-bold ${usageTrends.trends.costChange > 0 ? 'text-red-500' : usageTrends.trends.costChange < 0 ? 'text-green-500' : ''}`}>
                            {usageTrends.trends.costChange > 0 ? '+' : ''}{usageTrends.trends.costChange.toFixed(1)}%
                          </p>
                        </div>
                        <p className="text-xs text-muted-foreground">Cost</p>
                      </div>
                      <div className="text-center p-3 bg-muted/30 rounded-lg">
                        <div className="flex items-center justify-center gap-1">
                          {usageTrends.trends.tokenChange > 0 ? (
                            <TrendingUp className="h-4 w-4 text-blue-500" />
                          ) : usageTrends.trends.tokenChange < 0 ? (
                            <TrendingDown className="h-4 w-4 text-muted-foreground" />
                          ) : (
                            <Minus className="h-4 w-4 text-muted-foreground" />
                          )}
                          <p className="text-lg font-bold">
                            {usageTrends.trends.tokenChange > 0 ? '+' : ''}{usageTrends.trends.tokenChange.toFixed(1)}%
                          </p>
                        </div>
                        <p className="text-xs text-muted-foreground">Tokens</p>
                      </div>
                      <div className="text-center p-3 bg-muted/30 rounded-lg">
                        <div className="flex items-center justify-center gap-1">
                          {usageTrends.trends.callsChange > 0 ? (
                            <TrendingUp className="h-4 w-4 text-purple-500" />
                          ) : usageTrends.trends.callsChange < 0 ? (
                            <TrendingDown className="h-4 w-4 text-muted-foreground" />
                          ) : (
                            <Minus className="h-4 w-4 text-muted-foreground" />
                          )}
                          <p className="text-lg font-bold">
                            {usageTrends.trends.callsChange > 0 ? '+' : ''}{usageTrends.trends.callsChange.toFixed(1)}%
                          </p>
                        </div>
                        <p className="text-xs text-muted-foreground">Calls</p>
                      </div>
                    </div>
                    {usageTrends.weeks.length > 0 && (
                      <div className="h-24 flex items-end gap-1">
                        {usageTrends.weeks.map((w, i) => {
                          const max = Math.max(...usageTrends.weeks.map((x) => x.totalCost)) || 1;
                          const height = (w.totalCost / max) * 100;
                          return (
                            <div key={i} className="flex-1 flex flex-col items-center">
                              <div
                                className="w-full bg-amber-500/80 rounded-t"
                                style={{ height: `${height}%`, minHeight: w.totalCost > 0 ? 4 : 0 }}
                                title={`${w.weekStart}: ${formatCost(w.totalCost)}`}
                              />
                              <span className="text-[9px] text-muted-foreground mt-1">
                                {w.weekStart.split('-').slice(1).join('/')}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Cost by Day */}
            {orgCostData && orgCostData.byDay.length > 0 && (
              <Card className="md:col-span-2">
                <CardHeader>
                  <CardTitle className="text-lg">Daily Cost Breakdown</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="h-32 flex items-end gap-1">
                    {orgCostData.byDay.slice(-14).map((d, i) => {
                      const max = Math.max(...orgCostData.byDay.map((x) => x.cost)) || 1;
                      const height = (d.cost / max) * 100;
                      return (
                        <div key={i} className="flex-1 flex flex-col items-center">
                          <div
                            className="w-full bg-primary/80 rounded-t"
                            style={{ height: `${height}%`, minHeight: d.cost > 0 ? 4 : 0 }}
                            title={`${d.date}: ${formatCost(d.cost)}`}
                          />
                          <span className="text-[10px] text-muted-foreground mt-1">
                            {d.date.split('-').slice(1).join('/')}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </TabsContent>

        <TabsContent value="gaps" className="space-y-4">
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => handleExport('gaps')} disabled={exporting}>
              <Download className="h-4 w-4 mr-2" />
              Export
            </Button>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Knowledge Gaps</CardTitle>
                <CardDescription>Queries with poor results (potential content to add)</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {!dashboard || dashboard.knowledgeGaps.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No knowledge gaps identified</p>
                ) : (
                  dashboard.knowledgeGaps.map((g, i) => (
                    <div key={i} className="flex items-center justify-between py-1 border-b last:border-0">
                      <div>
                        <span className="text-sm font-medium">{g.query}</span>
                        <p className="text-xs text-muted-foreground">avg {g.avgResults} results</p>
                      </div>
                      <Badge variant="outline">{g.searchCount} searches</Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Trending Queries</CardTitle>
                <CardDescription>Recent search trends</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {!dashboard || dashboard.trending.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No trending data</p>
                ) : (
                  dashboard.trending.map((t, i) => (
                    <div key={i} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {t.trend === 'up' && <TrendingUp className="h-4 w-4 text-green-500" />}
                        {t.trend === 'down' && <TrendingDown className="h-4 w-4 text-red-500" />}
                        {t.trend === 'stable' && <Minus className="h-4 w-4 text-muted-foreground" />}
                        <span className="text-sm">{t.query}</span>
                      </div>
                      <Badge variant="secondary">{t.count}</Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
