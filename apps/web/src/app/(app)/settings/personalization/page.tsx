'use client';

import { useEffect, useState, useCallback } from 'react';
import { Sparkles, ArrowLeft, Loader2, Trash2, Eye, MousePointer, FileText, Clock, BarChart3, RefreshCw } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useApi } from '@/hooks/useApi';
import Link from 'next/link';

interface PersonalizationSignals {
  recentDocuments: Array<{
    resourceId: string;
    resourceTitle: string | null;
    viewedAt: string;
    viewCount: number;
  }>;
  topSources: Array<{
    sourceType: string;
    viewCount: number;
    preference: number;
  }>;
  clickSignals: Array<{
    query: string;
    clickedDocId: string;
    clickedAt: string;
  }>;
  totalViews: number;
  totalClicks: number;
}

interface PersonalizationBoosts {
  recencyBoosts: Record<string, number>;
  sourcePreferences: Record<string, number>;
  clickBoosts: Record<string, number>;
}

export default function PersonalizationPage() {
  const { apiFetch, isReady } = useApi();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [signals, setSignals] = useState<PersonalizationSignals | null>(null);
  const [boosts, setBoosts] = useState<PersonalizationBoosts | null>(null);

  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const fetchSignals = useCallback(async () => {
    if (!isReady) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch('/v1/analytics/personalization/signals');
      setSignals(data.signals);
      setBoosts(data.boosts);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, isReady]);

  useEffect(() => {
    fetchSignals();
  }, [fetchSignals]);

  const handleClearSignals = async () => {
    setClearing(true);
    try {
      await apiFetch('/v1/analytics/personalization/clear', { method: 'DELETE' });
      setClearDialogOpen(false);
      fetchSignals();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setClearing(false);
    }
  };

  const formatRelativeTime = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  };

  return (
    <div className="min-h-full overflow-y-auto scrollbar-premium p-4 sm:p-6 lg:p-8">
      <div className="max-w-4xl mx-auto">
        <header className="mb-6">
          <div className="flex items-center gap-2 mb-2">
            <Button variant="ghost" size="sm" asChild className="h-8 px-2">
              <Link href="/settings">
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
            <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-muted-foreground" />
              Personalization
            </h1>
          </div>
          <p className="text-sm text-muted-foreground">
            View and manage your search personalization signals. These improve search relevance based on your activity.
          </p>
        </header>

        {loading ? (
          <div className="flex items-center justify-center py-20 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin mr-2" />
            Loading personalization data...
          </div>
        ) : error ? (
          <div className="flex items-center justify-center py-20 text-destructive">
            {error}
          </div>
        ) : (
          <div className="space-y-6">
            {/* Summary Stats */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Card className="border border-border/60 rounded-lg">
                <CardContent className="p-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-blue-500/10 rounded-lg">
                      <Eye className="h-4 w-4 text-blue-500" />
                    </div>
                    <div>
                      <p className="text-2xl font-semibold">{signals?.totalViews || 0}</p>
                      <p className="text-xs text-muted-foreground">Total Views</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              <Card className="border border-border/60 rounded-lg">
                <CardContent className="p-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-emerald-500/10 rounded-lg">
                      <MousePointer className="h-4 w-4 text-emerald-500" />
                    </div>
                    <div>
                      <p className="text-2xl font-semibold">{signals?.totalClicks || 0}</p>
                      <p className="text-xs text-muted-foreground">Click Signals</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              <Card className="border border-border/60 rounded-lg">
                <CardContent className="p-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-purple-500/10 rounded-lg">
                      <FileText className="h-4 w-4 text-purple-500" />
                    </div>
                    <div>
                      <p className="text-2xl font-semibold">{signals?.recentDocuments?.length || 0}</p>
                      <p className="text-xs text-muted-foreground">Recent Docs</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              <Card className="border border-border/60 rounded-lg">
                <CardContent className="p-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-amber-500/10 rounded-lg">
                      <BarChart3 className="h-4 w-4 text-amber-500" />
                    </div>
                    <div>
                      <p className="text-2xl font-semibold">{signals?.topSources?.length || 0}</p>
                      <p className="text-xs text-muted-foreground">Source Prefs</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Actions */}
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={fetchSignals} className="h-9">
                <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                Refresh
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-9 text-destructive hover:text-destructive"
                onClick={() => setClearDialogOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                Clear All Signals
              </Button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Recent Documents */}
              <Card className="border border-border/80 shadow-sm rounded-xl">
                <CardHeader className="py-4 px-5">
                  <CardTitle className="text-base font-medium flex items-center gap-2">
                    <Clock className="h-4 w-4 text-muted-foreground" />
                    Recently Viewed Documents
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Documents you've viewed are boosted in search
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-5 pb-5">
                  {!signals?.recentDocuments?.length ? (
                    <p className="text-sm text-muted-foreground py-4 text-center">No recent documents</p>
                  ) : (
                    <div className="space-y-3 max-h-64 overflow-y-auto">
                      {signals.recentDocuments.slice(0, 10).map((doc, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-3 py-2 border-b border-border/40 last:border-0">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium truncate">
                              {doc.resourceTitle || doc.resourceId.slice(0, 20) + '...'}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {doc.viewCount} view{doc.viewCount !== 1 ? 's' : ''} · {formatRelativeTime(doc.viewedAt)}
                            </p>
                          </div>
                          {boosts?.recencyBoosts?.[doc.resourceId] && (
                            <Badge variant="secondary" className="text-[9px] px-1.5 py-0 shrink-0">
                              +{((boosts.recencyBoosts[doc.resourceId] - 1) * 100).toFixed(0)}%
                            </Badge>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Source Preferences */}
              <Card className="border border-border/80 shadow-sm rounded-xl">
                <CardHeader className="py-4 px-5">
                  <CardTitle className="text-base font-medium flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-muted-foreground" />
                    Source Preferences
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Sources you frequently use get boosted
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-5 pb-5">
                  {!signals?.topSources?.length ? (
                    <p className="text-sm text-muted-foreground py-4 text-center">No source preferences yet</p>
                  ) : (
                    <div className="space-y-4">
                      {signals.topSources.map((source, idx) => {
                        const maxViews = Math.max(...signals.topSources.map((s) => s.viewCount));
                        const percentage = (source.viewCount / maxViews) * 100;
                        return (
                          <div key={idx} className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-sm font-medium capitalize">{source.sourceType}</span>
                              <div className="flex items-center gap-2">
                                <span className="text-xs text-muted-foreground">{source.viewCount} views</span>
                                {boosts?.sourcePreferences?.[source.sourceType] && (
                                  <Badge variant="secondary" className="text-[9px] px-1.5 py-0">
                                    +{((boosts.sourcePreferences[source.sourceType] - 1) * 100).toFixed(0)}%
                                  </Badge>
                                )}
                              </div>
                            </div>
                            <Progress value={percentage} className="h-2" />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Click Signals */}
              <Card className="border border-border/80 shadow-sm rounded-xl lg:col-span-2">
                <CardHeader className="py-4 px-5">
                  <CardTitle className="text-base font-medium flex items-center gap-2">
                    <MousePointer className="h-4 w-4 text-muted-foreground" />
                    Click-Through Signals
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Documents you clicked from search results are learned for future queries
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-5 pb-5">
                  {!signals?.clickSignals?.length ? (
                    <p className="text-sm text-muted-foreground py-4 text-center">No click signals recorded</p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-48 overflow-y-auto">
                      {signals.clickSignals.slice(0, 10).map((click, idx) => (
                        <div key={idx} className="flex items-center gap-3 p-2 bg-muted/30 rounded-lg">
                          <MousePointer className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium truncate">Query: "{click.query}"</p>
                            <p className="text-[10px] text-muted-foreground">
                              {formatRelativeTime(click.clickedAt)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* How it works */}
              <Card className="border border-border/80 shadow-sm rounded-xl lg:col-span-2 bg-muted/20">
                <CardHeader className="py-4 px-5">
                  <CardTitle className="text-base font-medium">How Personalization Works</CardTitle>
                </CardHeader>
                <CardContent className="px-5 pb-5">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                    <div>
                      <p className="font-medium mb-1">Recency Boost</p>
                      <p className="text-xs text-muted-foreground">
                        Documents you've recently viewed get a temporary boost in search results, helping you find things you were working on.
                      </p>
                    </div>
                    <div>
                      <p className="font-medium mb-1">Source Preferences</p>
                      <p className="text-xs text-muted-foreground">
                        If you frequently access content from specific sources (Confluence, Drive, etc.), those sources are prioritized.
                      </p>
                    </div>
                    <div>
                      <p className="font-medium mb-1">Click Learning</p>
                      <p className="text-xs text-muted-foreground">
                        When you click a search result, the system learns that document is relevant for similar queries in the future.
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* Clear Confirmation Dialog */}
        <Dialog open={clearDialogOpen} onOpenChange={setClearDialogOpen}>
          <DialogContent className="sm:max-w-[400px]">
            <DialogHeader>
              <DialogTitle>Clear Personalization Data</DialogTitle>
              <DialogDescription>
                This will remove all your personalization signals including recent documents, source preferences, and click history. Search results will no longer be personalized until new data is collected.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setClearDialogOpen(false)}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={handleClearSignals} disabled={clearing}>
                {clearing ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
                Clear All
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
