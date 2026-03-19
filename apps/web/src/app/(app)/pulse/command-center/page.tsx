'use client';

import { useState, useEffect, useCallback } from 'react';
import { useApi } from '@/hooks/useApi';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  ArrowLeft, Loader2, RefreshCw, Sparkles, Building2, TrendingUp, TrendingDown,
  Minus, AlertTriangle, CheckCircle2, AlertCircle, Search, Filter, ArrowUpRight,
  Mail, Cpu,
} from 'lucide-react';
import Link from 'next/link';

interface AccountCard {
  id: string;
  name: string;
  clientName: string | null;
  priority: string;
  connectorId: string;
  status: string;
  lastIngestedAt: string | null;
  health: { score: 'green' | 'amber' | 'red'; scoreNumeric: number; computedAt: string } | null;
  signals: { escalation: number; risk: number; appreciation: number };
  openActions: number;
  trend: 'improving' | 'worsening' | 'stable';
}

interface CommandCenterData {
  summary: { red: number; amber: number; green: number; noData: number; total: number };
  accounts: AccountCard[];
}

const PRIORITY_LABEL: Record<string, string> = {
  tier1: 'Tier 1',
  tier2: 'Tier 2',
  tier3: 'Tier 3',
};

const PRIORITY_ORDER: Record<string, number> = { tier1: 0, tier2: 1, tier3: 2 };

function HealthDot({ score, animated }: { score: 'green' | 'amber' | 'red'; animated?: boolean }) {
  const base = 'inline-block w-2.5 h-2.5 rounded-full flex-shrink-0';
  const color = score === 'green' ? 'bg-emerald-500' : score === 'amber' ? 'bg-amber-500' : 'bg-red-500';
  return <span className={`${base} ${color} ${animated && score === 'red' ? 'animate-pulse' : ''}`} />;
}

function TrendIcon({ trend }: { trend: 'improving' | 'worsening' | 'stable' }) {
  if (trend === 'improving') return <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />;
  if (trend === 'worsening') return <TrendingDown className="h-3.5 w-3.5 text-red-500" />;
  return <Minus className="h-3.5 w-3.5 text-muted-foreground" />;
}

function formatRelative(s?: string | null) {
  if (!s) return 'Never';
  const diff = Date.now() - new Date(s).getTime();
  const h = Math.floor(diff / 3600000);
  if (h < 1) return 'Just now';
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(s).toLocaleDateString();
}

const AUTO_REFRESH_MS = 5 * 60 * 1000; // 5 minutes

export default function CommandCenterPage() {
  // Destructure stable method references — the whole `api` object is a new
  // reference every render, so capturing it in useCallback deps triggers
  // infinite re-renders. `get` and `post` come from a stable useMemo inside
  // useApi and never change identity after mount.
  const { get, post, isReady } = useApi();
  const [data, setData] = useState<CommandCenterData | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [ingestingId, setIngestingId] = useState<string | null>(null);
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [healthFilter, setHealthFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');

  const fetchData = useCallback(async () => {
    try {
      const res = await get('/v1/pulse/command-center');
      if (res.ok) {
        const d = await res.json();
        setData(d);
        setLastUpdated(new Date());
      }
    } catch (e) {
      console.error('Command center fetch failed:', e);
    } finally {
      setLoading(false);
    }
  }, [get]);

  useEffect(() => {
    if (!isReady) return;
    setLoading(true);
    fetchData();
    const timer = setInterval(fetchData, AUTO_REFRESH_MS);
    return () => clearInterval(timer);
  }, [isReady, fetchData]);

  const handleIngest = async (accountId: string, e: React.MouseEvent) => {
    e.preventDefault();
    setIngestingId(accountId);
    try {
      await post(`/v1/pulse/projects/${accountId}/ingest`, { sync: false });
      setTimeout(fetchData, 2000);
    } catch {}
    finally { setIngestingId(null); }
  };

  const handleGenerateSummary = async (accountId: string, e: React.MouseEvent) => {
    e.preventDefault();
    setGeneratingId(accountId);
    try {
      await post(`/v1/pulse/projects/${accountId}/summaries/generate`, { periodDays: 7 });
    } catch {}
    finally { setGeneratingId(null); }
  };

  const filtered = (data?.accounts ?? []).filter((a) => {
    const term = search.toLowerCase();
    const matchSearch = !term ||
      a.name.toLowerCase().includes(term) ||
      (a.clientName ?? '').toLowerCase().includes(term);
    const matchHealth = healthFilter === 'all' || (a.health?.score ?? 'none') === healthFilter || (healthFilter === 'none' && !a.health);
    const matchPriority = priorityFilter === 'all' || a.priority === priorityFilter;
    return matchSearch && matchHealth && matchPriority;
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const s = data?.summary;

  return (
    <div className="flex flex-col gap-6 p-6 max-w-7xl mx-auto">

      {/* ── Header ── */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <Link href="/pulse">
            <Button variant="ghost" size="icon"><ArrowLeft className="h-4 w-4" /></Button>
          </Link>
          <div>
            <h1 className="text-xl font-semibold">Command Center</h1>
            <p className="text-sm text-muted-foreground">All accounts at a glance — sorted by risk</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {lastUpdated && (
            <span className="text-xs text-muted-foreground hidden sm:block">
              Updated {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <Button variant="outline" size="sm" onClick={() => { setLoading(true); void fetchData(); }}>
            <RefreshCw className="h-4 w-4 mr-1" />Refresh
          </Button>
        </div>
      </div>

      {/* ── Summary Bar ── */}
      {s && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div
            onClick={() => setHealthFilter(healthFilter === 'red' ? 'all' : 'red')}
            className={`flex items-center gap-3 rounded-xl border px-4 py-3 cursor-pointer transition-colors ${healthFilter === 'red' ? 'bg-red-50 border-red-300 dark:bg-red-950/40 dark:border-red-700' : 'hover:bg-muted/50'}`}
          >
            <span className="w-3 h-3 rounded-full bg-red-500 animate-pulse flex-shrink-0" />
            <div>
              <p className="text-2xl font-bold text-red-600">{s.red}</p>
              <p className="text-xs text-muted-foreground">RED</p>
            </div>
          </div>
          <div
            onClick={() => setHealthFilter(healthFilter === 'amber' ? 'all' : 'amber')}
            className={`flex items-center gap-3 rounded-xl border px-4 py-3 cursor-pointer transition-colors ${healthFilter === 'amber' ? 'bg-amber-50 border-amber-300 dark:bg-amber-950/40 dark:border-amber-700' : 'hover:bg-muted/50'}`}
          >
            <span className="w-3 h-3 rounded-full bg-amber-500 flex-shrink-0" />
            <div>
              <p className="text-2xl font-bold text-amber-600">{s.amber}</p>
              <p className="text-xs text-muted-foreground">AMBER</p>
            </div>
          </div>
          <div
            onClick={() => setHealthFilter(healthFilter === 'green' ? 'all' : 'green')}
            className={`flex items-center gap-3 rounded-xl border px-4 py-3 cursor-pointer transition-colors ${healthFilter === 'green' ? 'bg-emerald-50 border-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-700' : 'hover:bg-muted/50'}`}
          >
            <span className="w-3 h-3 rounded-full bg-emerald-500 flex-shrink-0" />
            <div>
              <p className="text-2xl font-bold text-emerald-600">{s.green}</p>
              <p className="text-xs text-muted-foreground">GREEN</p>
            </div>
          </div>
          {s.noData > 0 && (
            <div className="flex items-center gap-3 rounded-xl border px-4 py-3">
              <span className="w-3 h-3 rounded-full bg-muted flex-shrink-0" />
              <div>
                <p className="text-2xl font-bold text-muted-foreground">{s.noData}</p>
                <p className="text-xs text-muted-foreground">No data</p>
              </div>
            </div>
          )}
          <div className="flex items-center gap-3 rounded-xl border px-4 py-3 bg-muted/20">
            <Building2 className="h-5 w-5 text-muted-foreground flex-shrink-0" />
            <div>
              <p className="text-2xl font-bold">{s.total}</p>
              <p className="text-xs text-muted-foreground">Total</p>
            </div>
          </div>
        </div>
      )}

      {/* ── Filters ── */}
      <div className="flex gap-3 flex-wrap items-center">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search accounts..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-1">
          <Filter className="h-4 w-4 text-muted-foreground" />
          {(['all', 'tier1', 'tier2', 'tier3'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setPriorityFilter(t)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${priorityFilter === t ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-muted'}`}
            >
              {t === 'all' ? 'All tiers' : PRIORITY_LABEL[t]}
            </button>
          ))}
        </div>
        {(healthFilter !== 'all' || priorityFilter !== 'all' || search) && (
          <Button variant="ghost" size="sm" onClick={() => { setHealthFilter('all'); setPriorityFilter('all'); setSearch(''); }}>
            Clear filters
          </Button>
        )}
      </div>

      {/* ── Account Grid ── */}
      {filtered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          {data?.accounts.length === 0 ? (
            <div className="space-y-3">
              <p className="text-lg font-medium">No accounts yet</p>
              <p className="text-sm">Create your first Pulse project to start monitoring accounts.</p>
              <Link href="/pulse">
                <Button size="sm">Create project</Button>
              </Link>
            </div>
          ) : (
            <p>No accounts match your filters.</p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((account) => (
            <AccountCardComponent
              key={account.id}
              account={account}
              ingestingId={ingestingId}
              generatingId={generatingId}
              onIngest={handleIngest}
              onGenerateSummary={handleGenerateSummary}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function AccountCardComponent({
  account,
  ingestingId,
  generatingId,
  onIngest,
  onGenerateSummary,
}: {
  account: AccountCard;
  ingestingId: string | null;
  generatingId: string | null;
  onIngest: (id: string, e: React.MouseEvent) => void;
  onGenerateSummary: (id: string, e: React.MouseEvent) => void;
}) {
  const health = account.health;
  const borderColor = !health
    ? 'border-border'
    : health.score === 'red'
      ? 'border-red-400/70'
      : health.score === 'amber'
        ? 'border-amber-400/70'
        : 'border-emerald-400/40';

  const PRIORITY_COLORS: Record<string, string> = {
    tier1: 'text-red-600 border-red-400',
    tier2: 'text-amber-600 border-amber-400',
    tier3: 'text-muted-foreground border-border',
  };

  return (
    <Link href={`/pulse/projects/${account.id}`} className="block group">
      <div className={`rounded-xl border-2 p-4 bg-card hover:shadow-md transition-all duration-200 h-full flex flex-col gap-3 ${borderColor}`}>

        {/* Top row: health + trend + priority */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {health ? (
              <HealthDot score={health.score} animated />
            ) : (
              <span className="w-2.5 h-2.5 rounded-full bg-muted flex-shrink-0" />
            )}
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {health?.score ?? 'No data'}
            </span>
            <TrendIcon trend={account.trend} />
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <Badge variant="outline" className={`text-xs ${PRIORITY_COLORS[account.priority] ?? ''}`}>
              {PRIORITY_LABEL[account.priority] ?? account.priority}
            </Badge>
            {account.status === 'paused' && (
              <Badge variant="outline" className="text-xs text-muted-foreground">Paused</Badge>
            )}
          </div>
        </div>

        {/* Account name */}
        <div className="min-w-0">
          <p className="font-semibold text-base leading-tight truncate group-hover:text-primary transition-colors">
            {account.clientName || account.name}
          </p>
          {account.clientName && (
            <p className="text-xs text-muted-foreground truncate">{account.name}</p>
          )}
        </div>

        {/* Signal counts */}
        <div className="flex gap-3 text-sm">
          <div className="flex items-center gap-1">
            <AlertTriangle className="h-3.5 w-3.5 text-red-500" />
            <span className="font-medium text-red-600">{account.signals.escalation}</span>
            <span className="text-xs text-muted-foreground">escalations</span>
          </div>
          <div className="flex items-center gap-1">
            <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
            <span className="font-medium text-amber-600">{account.signals.risk}</span>
            <span className="text-xs text-muted-foreground">risks</span>
          </div>
          <div className="flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            <span className="font-medium text-emerald-600">{account.signals.appreciation}</span>
          </div>
        </div>

        {/* Bottom row: last ingested + open actions + quick actions */}
        <div className="flex items-center justify-between mt-auto pt-2 border-t border-border/50">
          <div className="text-xs text-muted-foreground space-y-0.5">
            <p className="flex items-center gap-1">
              <Mail className="h-3 w-3" />
              {formatRelative(account.lastIngestedAt)}
            </p>
            {account.openActions > 0 && (
              <p className="text-amber-600 font-medium">{account.openActions} open actions</p>
            )}
          </div>
          <div className="flex gap-1.5" onClick={(e) => e.preventDefault()}>
            <button
              onClick={(e) => onIngest(account.id, e)}
              disabled={ingestingId === account.id}
              className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
              title="Ingest emails"
            >
              {ingestingId === account.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              onClick={(e) => onGenerateSummary(account.id, e)}
              disabled={generatingId === account.id}
              className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
              title="Generate summary"
            >
              {generatingId === account.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
            </button>
            <span className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors" title="View account">
              <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
