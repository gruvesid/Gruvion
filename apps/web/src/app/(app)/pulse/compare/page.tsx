'use client';

import { useState, useEffect } from 'react';
import { useApi } from '@/hooks/useApi';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, Loader2, Activity, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import Link from 'next/link';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';

interface Project {
  id: string;
  name: string;
  connectorId: string;
  status: string;
  health?: { score: string; scoreNumeric: number } | null;
}

interface ProjectStats {
  id: string;
  name: string;
  health: { score: string; scoreNumeric: number } | null;
  emailCount: number;
  escalations: number;
  risks: number;
  appreciations: number;
  avgSentiment: number | null;
  history: { score_numeric: number; computed_at: string }[];
}

const HEALTH_COLORS: Record<string, string> = {
  green: '#10b981',
  amber: '#d97706',
  red: '#ef4444',
};

const PROJECT_LINE_COLORS = ['#6366f1', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4'];

export default function PulseComparePage() {
  const api = useApi();
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [stats, setStats] = useState<ProjectStats[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingStats, setLoadingStats] = useState(false);
  const [maxWarning, setMaxWarning] = useState(false);

  const MAX_COMPARE = 6;

  useEffect(() => {
    if (!api.isReady) return;
    (async () => {
      try {
        const res = await api.get('/v1/pulse/projects');
        const data = await res.json();
        const projs: Project[] = data.projects ?? [];
        setProjects(projs);
        // Default: select up to 4 projects
        setSelected(new Set(projs.slice(0, 4).map((p) => p.id)));
      } catch (e) {
        console.error(e);
      } finally {
        setLoadingProjects(false);
      }
    })();
  }, [api.isReady]);

  useEffect(() => {
    if (!api.isReady || selected.size === 0) { setStats([]); return; }
    setLoadingStats(true);
    const ids = Array.from(selected);
    Promise.allSettled(
      ids.map(async (pid) => {
        const proj = projects.find((p) => p.id === pid);
        const [detailRes, healthRes] = await Promise.all([
          api.get(`/v1/pulse/projects/${pid}`),
          api.get(`/v1/pulse/projects/${pid}/health`),
        ]);
        const detail = detailRes.ok ? await detailRes.json() : null;
        const healthHistory = healthRes.ok ? await healthRes.json() : null;
        return {
          id: pid,
          name: proj?.name ?? pid,
          health: detail?.health ?? null,
          emailCount: detail?.stats?.emailCount ?? 0,
          escalations: detail?.stats?.signals?.escalation ?? 0,
          risks: detail?.stats?.signals?.risk ?? 0,
          appreciations: detail?.stats?.signals?.appreciation ?? 0,
          avgSentiment: detail?.stats?.avgSentiment ?? null,
          history: ((healthHistory?.history ?? []) as { score_numeric: number; computed_at: string }[]).reverse().slice(-20),
        } as ProjectStats;
      })
    ).then((results) => {
      setStats(results.filter((r) => r.status === 'fulfilled').map((r) => (r as PromiseFulfilledResult<ProjectStats>).value));
      setLoadingStats(false);
    });
  }, [api.isReady, selected]);

  const toggleProject = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        setMaxWarning(false);
      } else {
        if (next.size >= MAX_COMPARE) {
          setMaxWarning(true);
          return prev;
        }
        next.add(id);
        setMaxWarning(false);
      }
      return next;
    });
  };

  const formatDate = (s?: string) => {
    if (!s) return '—';
    try { return new Date(s).toLocaleDateString(); } catch { return s; }
  };

  const healthBadge = (score?: string | null) => {
    const s = score ?? 'unknown';
    const cls = s === 'green' ? 'bg-emerald-500/20 text-emerald-700 border-emerald-400'
      : s === 'amber' ? 'bg-amber-500/20 text-amber-700 border-amber-400'
      : s === 'red' ? 'bg-red-500/20 text-red-700 border-red-400'
      : 'bg-muted text-muted-foreground';
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border ${cls}`}>
        <span className={`w-1.5 h-1.5 rounded-full ${s === 'green' ? 'bg-emerald-500' : s === 'amber' ? 'bg-amber-500' : s === 'red' ? 'bg-red-500' : 'bg-muted-foreground'}`} />
        {s.toUpperCase()}
      </span>
    );
  };

  // Build sparkline data: align by index (most recent = right)
  const chartData = (() => {
    const maxLen = Math.max(...stats.map((s) => s.history.length), 1);
    return Array.from({ length: maxLen }, (_, i) => {
      const pt: Record<string, number | string> = { idx: String(i + 1) };
      for (const s of stats) {
        const offset = maxLen - s.history.length;
        const h = s.history[i - offset];
        if (h) pt[s.name] = h.score_numeric;
      }
      return pt;
    });
  })();

  return (
    <div className="flex flex-col gap-6 p-6 max-w-6xl mx-auto">
      <div className="flex items-center gap-3">
        <Link href="/pulse">
          <Button variant="ghost" size="icon">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <Activity className="h-5 w-5 text-emerald-500" />
            Compare Projects
          </h1>
          <p className="text-sm text-muted-foreground">Side-by-side health and signal comparison across projects.</p>
        </div>
      </div>

      {/* Project selector */}
      {loadingProjects ? (
        <div className="flex items-center justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Select projects to compare</CardTitle>
            <p className="text-xs text-muted-foreground">{selected.size} / {MAX_COMPARE} selected</p>
          </CardHeader>
          <CardContent>
            {maxWarning && (
              <div className="mb-3 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                <span className="font-semibold">Max {MAX_COMPARE} projects.</span> Deselect one before adding another.
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {projects.map((p) => (
                <button
                  key={p.id}
                  onClick={() => toggleProject(p.id)}
                  disabled={!selected.has(p.id) && selected.size >= MAX_COMPARE}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-sm border transition-colors ${
                    selected.has(p.id)
                      ? 'bg-primary text-primary-foreground border-primary'
                      : !selected.has(p.id) && selected.size >= MAX_COMPARE
                      ? 'border-input opacity-40 cursor-not-allowed'
                      : 'border-input hover:bg-muted'
                  }`}
                >
                  {p.name}
                  {p.health && (
                    <span className={`w-2 h-2 rounded-full ${p.health.score === 'green' ? 'bg-emerald-400' : p.health.score === 'amber' ? 'bg-amber-400' : 'bg-red-400'}`} />
                  )}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {loadingStats ? (
        <div className="flex items-center justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : stats.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground text-sm">Select at least one project to compare.</CardContent>
        </Card>
      ) : (
        <>
          {/* Summary table */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Health summary</CardTitle>
              <CardDescription>Current health status and signal counts for selected projects.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-muted-foreground">
                      <th className="text-left py-2 pr-4 font-medium">Project</th>
                      <th className="text-center py-2 pr-4 font-medium">Health</th>
                      <th className="text-center py-2 pr-4 font-medium">Score</th>
                      <th className="text-center py-2 pr-4 font-medium">Emails</th>
                      <th className="text-center py-2 pr-4 font-medium">Escalations</th>
                      <th className="text-center py-2 pr-4 font-medium">Risks</th>
                      <th className="text-center py-2 pr-4 font-medium">Appreciation</th>
                      <th className="text-center py-2 font-medium">Avg sentiment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.map((s, idx) => (
                      <tr key={s.id} className="border-b last:border-0 hover:bg-muted/30 transition-colors">
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: PROJECT_LINE_COLORS[idx % PROJECT_LINE_COLORS.length] }} />
                            <Link href={`/pulse/projects/${s.id}`} className="font-medium hover:underline">{s.name}</Link>
                          </div>
                        </td>
                        <td className="py-3 pr-4 text-center">{healthBadge(s.health?.score)}</td>
                        <td className="py-3 pr-4 text-center font-mono">{s.health ? (s.health.scoreNumeric * 100).toFixed(0) + '%' : '—'}</td>
                        <td className="py-3 pr-4 text-center">{s.emailCount}</td>
                        <td className="py-3 pr-4 text-center">
                          <span className={s.escalations > 0 ? 'text-amber-600 font-semibold' : ''}>{s.escalations}</span>
                        </td>
                        <td className="py-3 pr-4 text-center">
                          <span className={s.risks > 0 ? 'text-red-600 font-semibold' : ''}>{s.risks}</span>
                        </td>
                        <td className="py-3 pr-4 text-center">
                          <span className={s.appreciations > 0 ? 'text-emerald-600 font-semibold' : ''}>{s.appreciations}</span>
                        </td>
                        <td className="py-3 text-center">
                          {s.avgSentiment != null ? (
                            <span className="flex items-center justify-center gap-1">
                              {s.avgSentiment > 0.1 ? (
                                <TrendingUp className="h-3 w-3 text-emerald-500" />
                              ) : s.avgSentiment < -0.1 ? (
                                <TrendingDown className="h-3 w-3 text-red-500" />
                              ) : (
                                <Minus className="h-3 w-3 text-muted-foreground" />
                              )}
                              {s.avgSentiment.toFixed(2)}
                            </span>
                          ) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Health trend chart */}
          {chartData.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Activity className="h-4 w-4" />
                  Health score over time
                </CardTitle>
                <CardDescription>Last 20 health computations per project (higher = healthier).</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-[280px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" className="opacity-40" />
                      <XAxis dataKey="idx" tick={{ fontSize: 10 }} />
                      <YAxis domain={[0, 1]} tick={{ fontSize: 10 }} />
                      <Tooltip
                        contentStyle={{ fontSize: 11 }}
                        formatter={(v: number) => [Number(v).toFixed(2), '']}
                      />
                      <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                      {stats.map((s, idx) => (
                        <Line
                          key={s.id}
                          type="monotone"
                          dataKey={s.name}
                          stroke={PROJECT_LINE_COLORS[idx % PROJECT_LINE_COLORS.length]}
                          strokeWidth={2}
                          dot={false}
                          connectNulls
                        />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Signal breakdown bars */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Signal breakdown</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {stats.map((s, idx) => {
                  const total = s.escalations + s.risks + s.appreciations || 1;
                  const color = PROJECT_LINE_COLORS[idx % PROJECT_LINE_COLORS.length];
                  return (
                    <div key={s.id}>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />
                        <span className="text-sm font-medium">{s.name}</span>
                        <span className="text-xs text-muted-foreground ml-auto">{s.escalations + s.risks + s.appreciations} signals total</span>
                      </div>
                      <div className="flex h-3 rounded-full overflow-hidden">
                        {s.escalations > 0 && (
                          <div className="bg-amber-500" style={{ width: `${(s.escalations / total) * 100}%` }} title={`${s.escalations} escalations`} />
                        )}
                        {s.risks > 0 && (
                          <div className="bg-red-500" style={{ width: `${(s.risks / total) * 100}%` }} title={`${s.risks} risks`} />
                        )}
                        {s.appreciations > 0 && (
                          <div className="bg-emerald-500" style={{ width: `${(s.appreciations / total) * 100}%` }} title={`${s.appreciations} appreciations`} />
                        )}
                      </div>
                      <div className="flex gap-3 mt-1 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-amber-500 inline-block" />{s.escalations} escalations</span>
                        <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block" />{s.risks} risks</span>
                        <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />{s.appreciations} appreciation</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
