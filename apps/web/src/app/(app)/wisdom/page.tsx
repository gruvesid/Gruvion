'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import {
  Send,
  Bot,
  User,
  Loader2,
  Sparkles,
  BarChart3,
  PieChart as PieChartIcon,
  Database,
  AlertCircle,
  Download,
  Save,
  FileText,
  TrendingUp,
  BookOpen,
  Trash2,
  ChevronRight,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Rectangle,
  LineChart,
  Line,
  AreaChart,
  Area,
} from 'recharts';
import html2canvas from 'html2canvas';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { useApi } from '@/hooks/useApi';
import { useConnections } from '@/hooks/useConnections';
import { hasFeature } from '@/lib/features';
import { OrbitLoader } from '@/components/orbit-loader';

/** Build chart data { name, value }[] from table. Picks best label column and first numeric column (or count). */
function tableToChartData(
  columns: { key: string; label: string }[],
  rows: Record<string, unknown>[]
): { name: string; value: number }[] {
  if (!columns.length || !rows.length) return [];
  const labelCol = columns.find((c) =>
    /name|label|title|account|contact|stage|type|category/i.test(c.key) || /name|label|title/i.test(c.label)
  ) || columns[0];
  const valueCol = columns.find((c) => {
    if (c.key === labelCol.key) return false;
    const first = rows[0]?.[c.key];
    return typeof first === 'number' || (typeof first === 'string' && /^\d+(\.\d+)?$/.test(String(first)));
  });
  return rows.map((row) => {
    const name = String(row[labelCol.key] ?? '').slice(0, 30) || '(empty)';
    let value = 0;
    if (valueCol && row[valueCol.key] != null) {
      const v = row[valueCol.key];
      value = typeof v === 'number' ? v : Number(v) || 0;
    } else {
      value = 1;
    }
    return { name, value };
  });
}

// Vibrant, distinct palette for bar and pie charts (works on light and dark backgrounds)
const CHART_COLORS = [
  '#2563eb', // blue-600
  '#059669', // emerald-600
  '#7c3aed', // violet-600
  '#db2777', // pink-600
  '#d97706', // amber-600
  '#0891b2', // cyan-600
  '#4f46e5', // indigo-600
  '#0d9488', // teal-600
  '#dc2626', // red-600
  '#65a30d', // lime-600
];

/** Exclude Id and standard system fields (Created Date, Last Modified Date, System Modstamp, Deleted) from table display */
const SYSTEM_FIELD_KEYS = new Set(['CreatedDate', 'LastModifiedDate', 'SystemModstamp', 'IsDeleted', 'Deleted']);
const SYSTEM_LABEL_REGEX = /^(created date|last modified date|system modstamp|deleted|delete)$/i;
function filterDisplayColumns(columns: { key: string; label: string }[]) {
  return columns.filter((c) => {
    if (c.key === 'Id' || c.key.endsWith('Id')) return false;
    if (SYSTEM_FIELD_KEYS.has(c.key)) return false;
    if (SYSTEM_LABEL_REGEX.test(String(c.label || c.key).trim())) return false;
    return true;
  });
}

interface WisdomMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  table?: { columns: { key: string; label: string }[]; rows: Record<string, unknown>[] };
  chartType?: 'table' | 'bar' | 'pie' | 'line' | 'donut' | 'area' | null;
  query?: string;
}

interface OrgOption {
  id: string;
  orgName: string;
  orgId: string;
}

interface SyncedInfo {
  synced: boolean;
  status: string;
  message?: string;
  objects?: { apiName: string; label: string; recordCount: number }[];
}

interface SavedReport {
  id: string;
  title: string;
  reportType: string;
  config: { message?: string; query?: string };
  createdAt: string;
}

export default function WisdomAIPage() {
  const { data: session } = useSession();
  const { apiFetch, isReady } = useApi();
  const { hasLLM, hasVector, loading: connectionsLoading } = useConnections();

  const canAccess = hasFeature(
    {
      plan: session?.user?.plan || 'free',
      trialEndsAt: session?.user?.trialEndsAt ?? null,
      features: session?.user?.features,
    },
    'wisdom_ai'
  );
  const [orgs, setOrgs] = useState<OrgOption[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [syncedInfo, setSyncedInfo] = useState<SyncedInfo | null>(null);
  const [messages, setMessages] = useState<WisdomMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingOrgs, setLoadingOrgs] = useState(true);
  const [savedReports, setSavedReports] = useState<SavedReport[]>([]);
  const [savingReport, setSavingReport] = useState(false);
  const [deletingReportId, setDeletingReportId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chartExportRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const scrollToBottom = () => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  useEffect(() => { scrollToBottom(); }, [messages]);

  const loadOrgs = useCallback(async () => {
    try {
      const data = await apiFetch('/api/orgs');
      const list: OrgOption[] = (data.orgs || []).map((o: any) => ({
        id: o.id,
        orgName: o.orgName || o.orgId || 'Unnamed',
        orgId: o.orgId,
      }));
      setOrgs(list);
      if (list.length > 0 && !selectedOrgId) setSelectedOrgId(list[0].id);
    } catch (e) {
      console.error('Failed to load orgs', e);
    } finally {
      setLoadingOrgs(false);
    }
  }, [apiFetch, selectedOrgId]);

  useEffect(() => {
    if (!isReady) return;
    loadOrgs();
  }, [isReady, loadOrgs]);

  const loadSyncedData = useCallback(async (orgId: string) => {
    if (!orgId) return;
    try {
      const data = await apiFetch(`/api/wisdom/orgs/${orgId}/synced-data`);
      setSyncedInfo({
        synced: data.synced === true,
        status: data.status || 'pending',
        message: data.message,
        objects: data.objects || [],
      });
    } catch {
      setSyncedInfo({ synced: false, status: 'pending', message: 'Could not load sync status.', objects: [] });
    }
  }, [apiFetch]);

  useEffect(() => {
    if (!selectedOrgId) return;
    loadSyncedData(selectedOrgId);
  }, [selectedOrgId, loadSyncedData]);

  const loadSavedReports = useCallback(async () => {
    if (!selectedOrgId) return;
    try {
      const data = await apiFetch(`/api/wisdom/orgs/${selectedOrgId}/reports`);
      setSavedReports((data.reports as SavedReport[]) || []);
    } catch {
      setSavedReports([]);
    }
  }, [apiFetch, selectedOrgId]);

  useEffect(() => {
    if (!selectedOrgId || !syncedInfo?.synced) return;
    loadSavedReports();
  }, [selectedOrgId, syncedInfo?.synced, loadSavedReports]);

  const messagesScrollRef = useRef<HTMLDivElement>(null);

  const handleRunQuery = useCallback(
    async (message: string) => {
      const trimmed = typeof message === 'string' ? message.trim() : '';
      if (!trimmed || !selectedOrgId) return;
      const userMsg: WisdomMessage = { id: `u-${Date.now()}`, role: 'user', content: trimmed };
      setMessages((prev) => [...prev, userMsg]);
      setLoading(true);
      try {
        const data = await apiFetch('/api/wisdom/query', {
          method: 'POST',
          body: JSON.stringify({ orgId: selectedOrgId, message: trimmed, history: [] }),
        });
        const assistantMsg: WisdomMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.answer || 'No response.',
          table: data.table || undefined,
          chartType: data.chartType || null,
          query: trimmed,
        };
        setMessages((prev) => [...prev, assistantMsg]);
        // Scroll to the new result after React has rendered
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
          messagesScrollRef.current?.scrollTo?.({ top: messagesScrollRef.current.scrollHeight, behavior: 'smooth' });
        }, 150);
      } catch (e: any) {
        setMessages((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: 'assistant', content: `Error: ${e.message || 'Request failed'}.` },
        ]);
        setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 150);
      } finally {
        setLoading(false);
      }
    },
    [apiFetch, selectedOrgId]
  );

  const handleExportCSV = (msg: WisdomMessage) => {
    if (!msg.table?.columns?.length || !msg.table?.rows?.length) return;
    const cols = filterDisplayColumns(msg.table.columns);
    const header = cols.map((c) => c.label || c.key).join(',');
    const rows = msg.table.rows.map((r) => cols.map((c) => `"${String(r[c.key] ?? '').replace(/"/g, '""')}"`).join(','));
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `wisdom-export-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleExportChartPNG = async (msgId: string) => {
    const el = chartExportRefs.current[msgId];
    if (!el) return;
    try {
      const canvas = await html2canvas(el, { backgroundColor: 'hsl(var(--background))', scale: 2 });
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `wisdom-chart-${Date.now()}.png`;
      a.click();
    } catch (e) {
      console.error('Export chart failed', e);
    }
  };

  const handleDeleteReport = useCallback(
    async (reportId: string) => {
      if (!selectedOrgId || !confirm('Delete this saved report?')) return;
      setDeletingReportId(reportId);
      try {
        await apiFetch(`/api/wisdom/orgs/${selectedOrgId}/reports/${reportId}`, { method: 'DELETE' });
        setSavedReports((prev) => prev.filter((r) => r.id !== reportId));
      } catch (e: any) {
        console.error('Delete report failed', e);
        alert(e.message || 'Failed to delete report');
      } finally {
        setDeletingReportId(null);
      }
    },
    [apiFetch, selectedOrgId]
  );

  const handleSaveReport = async (msg: WisdomMessage) => {
    const idx = messages.findIndex((m) => m.id === msg.id);
    const prevMsg = idx > 0 ? messages[idx - 1] : null;
    const query = msg.query || (prevMsg?.role === 'user' ? prevMsg.content : '');
    if (!query || !selectedOrgId) return;
    const title = prompt('Report title:', query.slice(0, 50) + (query.length > 50 ? '...' : '')) || query.slice(0, 50);
    if (!title) return;
    setSavingReport(true);
    try {
      await apiFetch(`/api/wisdom/orgs/${selectedOrgId}/reports`, {
        method: 'POST',
        body: JSON.stringify({
          title,
          reportType: 'wisdom',
          config: { message: query, chartType: msg.chartType },
        }),
      });
      await loadSavedReports();
    } finally {
      setSavingReport(false);
    }
  };

  const handleSend = async () => {
    if (!input.trim() || loading || !selectedOrgId) return;

    const userMsg: WisdomMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: input.trim(),
    };
    const history = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const data = await apiFetch('/api/wisdom/query', {
        method: 'POST',
        body: JSON.stringify({
          orgId: selectedOrgId,
          message: userMsg.content,
          history,
        }),
      });

      const assistantMsg: WisdomMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.answer || 'No response.',
        table: data.table || undefined,
        chartType: data.chartType || null,
        query: userMsg.content,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (e: any) {
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'assistant', content: `Error: ${e.message || 'Request failed'}.` },
      ]);
    } finally {
      setLoading(false);
    }
  };

  if (!canAccess) {
    return (
      <div className="flex flex-col justify-center items-center min-h-[400px] gap-4 p-8 text-center">
        <Sparkles className="h-16 w-16 text-muted-foreground/50" />
        <h2 className="text-xl font-semibold">Sense</h2>
        <p className="text-muted-foreground max-w-md">
          Sense is available on Pro, Premium, and Trial plans. Request a trial or upgrade your plan to access this feature.
        </p>
        <Button asChild>
          <a href="/ask-trial">Request a trial</a>
        </Button>
      </div>
    );
  }

  if (loadingOrgs) {
    return (
      <div className="flex justify-center items-center min-h-[400px]">
        <OrbitLoader size="md" text="Loading..." />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full max-w-5xl mx-auto p-4 md:p-6 gap-4">
      <div className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Sparkles className="h-7 w-7 text-primary" />
          Sense
        </h1>
        <p className="text-sm text-muted-foreground max-w-2xl">
          Making sense of your business data.
        </p>
      </div>

      {!connectionsLoading && (!hasLLM || !hasVector) && (
        <Alert className="border-amber-300 bg-amber-50/50 dark:bg-amber-900/10">
          <AlertCircle className="h-4 w-4 text-amber-600" />
          <AlertDescription className="text-amber-700 dark:text-amber-400">
            {!hasLLM && !hasVector ? (
              <>Sense requires an LLM and a Vector database.{' '}
                <Link href="/llm" className="font-semibold underline">Connect an LLM</Link> and{' '}
                <Link href="/vector" className="font-semibold underline">Connect a Vector database</Link> to use Sense.</>
            ) : !hasLLM ? (
              <>Sense requires an LLM.{' '}
                <Link href="/llm" className="font-semibold underline">Connect an LLM</Link> in the sidebar to use Sense.</>
            ) : (
              <>Sense requires a Vector database.{' '}
                <Link href="/vector" className="font-semibold underline">Connect a Vector database</Link> in the sidebar to use Sense.</>
            )}
          </AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col gap-4">
        <Card className="border-border/60 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Database className="h-4 w-4" />
              Select connected org
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            <Select value={selectedOrgId} onValueChange={setSelectedOrgId}>
              <SelectTrigger className="w-full md:w-[260px]">
                <SelectValue placeholder="Choose an org..." />
              </SelectTrigger>
              <SelectContent>
                {orgs.map((org) => (
                  <SelectItem key={org.id} value={org.id}>
                    {org.orgName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {syncedInfo && (
              <span className="text-sm text-muted-foreground">
                {syncedInfo.synced ? (
                  <>Synced: {syncedInfo.objects?.length ?? 0} objects</>
                ) : (
                  <span className="flex items-center gap-1 text-amber-600">
                    <AlertCircle className="h-4 w-4" />
                    {syncedInfo.message || 'Sync database first from the org detail page.'}
                  </span>
                )}
              </span>
            )}
          </CardContent>
        </Card>

        <Card className="h-fit border-border/60 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <BookOpen className="h-4 w-4" />
              Saved reports
            </CardTitle>
            <p className="text-xs text-muted-foreground">View any report — data refreshes from latest sync.</p>
          </CardHeader>
          <CardContent className="space-y-2 overflow-y-auto max-h-[280px]">
            {savedReports.length === 0 && (
              <p className="text-xs text-muted-foreground">No saved reports. Run a query and click &quot;Save report&quot;.</p>
            )}
            {savedReports.map((r) => (
              <div key={r.id} className="group flex items-center justify-between gap-2 rounded-md border border-border/60 px-2 py-1.5 bg-muted/20 hover:bg-muted/40 hover:border-primary/30 transition-colors">
                <span className="text-xs font-medium truncate flex-1" title={r.title}>{r.title}</span>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs min-h-[44px] sm:min-h-7 gap-1 group-hover:text-primary transition-colors"
                    onClick={() => {
                      const query = r.config?.message ?? r.config?.query ?? '';
                      if (query) handleRunQuery(query);
                    }}
                    disabled={loading || !(r.config?.message ?? r.config?.query)}
                  >
                    View
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 min-h-[44px] min-w-[44px] sm:min-h-7 sm:min-w-7 text-destructive hover:text-destructive hover:bg-destructive/10"
                    onClick={() => handleDeleteReport(r.id)}
                    disabled={deletingReportId === r.id}
                    title="Delete report"
                  >
                    {deletingReportId === r.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="flex-1 flex flex-col min-h-[420px] border-border/60 shadow-sm">
        <CardContent className="flex flex-col flex-1 min-h-0 p-4">
          <div ref={messagesScrollRef} className="flex-1 overflow-y-auto space-y-4 mb-4 min-h-0">
            {messages.length === 0 && (
              <div className="text-center text-muted-foreground py-8 text-sm">
                Ask anything about your data, e.g. &quot;Show me Account records&quot;, &quot;List Contacts&quot;, &quot;Bar chart of Opportunities by Stage&quot;.
              </div>
            )}
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={cn(
                  'flex gap-3',
                  msg.role === 'user' ? 'justify-end' : 'justify-start'
                )}
              >
                {msg.role === 'assistant' && (
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                    <Bot className="h-4 w-4 text-primary" />
                  </div>
                )}
                <div
                  className={cn(
                    'rounded-lg px-4 py-2 max-w-[85%]',
                    msg.role === 'user'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted/50'
                  )}
                >
                  <div className="prose prose-sm dark:prose-invert max-w-none">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                  </div>
                  {msg.role === 'assistant' && msg.table && msg.table.rows?.length > 0 && (() => {
                    const displayColumns = filterDisplayColumns(msg.table!.columns);
                    const chartData = tableToChartData(msg.table!.columns, msg.table!.rows);
                    const hasChart = chartData.length > 0 && ['bar', 'pie', 'line', 'donut', 'area'].includes(msg.chartType || '');
                    return (
                      <div className="mt-3 overflow-x-auto space-y-3">
                        {hasChart && (
                          <div
                            className="mb-4 p-3 rounded-lg bg-background border border-border"
                            ref={(r) => { chartExportRefs.current[msg.id] = r; }}
                          >
                            {msg.chartType === 'bar' && (
                              <>
                                <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
                                  <BarChart3 className="h-4 w-4" /> Bar chart
                                </div>
                                <div className="h-[280px] w-full min-w-[320px]">
                                  <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={chartData} margin={{ top: 8, right: 8, left: 8, bottom: 8 }}>
                                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.6} />
                                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'hsl(var(--foreground))' }} angle={-45} textAnchor="end" height={60} />
                                      <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--foreground))' }} />
                                      <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }} labelStyle={{ color: 'hsl(var(--foreground))', fontWeight: 600 }} />
                                      <Bar dataKey="value" name="Count" radius={[6, 6, 0, 0]} shape={(props: any) => {
                                        const { x, y, width, height, index } = props;
                                        return <Rectangle x={x} y={y} width={width} height={height} radius={[6, 6, 0, 0]} fill={CHART_COLORS[(index ?? 0) % CHART_COLORS.length]} />;
                                      }} />
                                    </BarChart>
                                  </ResponsiveContainer>
                                </div>
                              </>
                            )}
                            {msg.chartType === 'line' && (
                              <>
                                <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
                                  <TrendingUp className="h-4 w-4" /> Line chart
                                </div>
                                <div className="h-[280px] w-full min-w-[320px]">
                                  <ResponsiveContainer width="100%" height="100%">
                                    <LineChart data={chartData} margin={{ top: 8, right: 8, left: 8, bottom: 8 }}>
                                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.6} />
                                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'hsl(var(--foreground))' }} angle={-45} textAnchor="end" height={60} />
                                      <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--foreground))' }} />
                                      <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px' }} />
                                      <Line type="monotone" dataKey="value" name="Count" stroke={CHART_COLORS[0]} strokeWidth={2} dot={{ fill: CHART_COLORS[0] }} />
                                    </LineChart>
                                  </ResponsiveContainer>
                                </div>
                              </>
                            )}
                            {msg.chartType === 'area' && (
                              <>
                                <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
                                  <BarChart3 className="h-4 w-4" /> Area chart
                                </div>
                                <div className="h-[280px] w-full min-w-[320px]">
                                  <ResponsiveContainer width="100%" height="100%">
                                    <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 8, bottom: 8 }}>
                                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.6} />
                                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'hsl(var(--foreground))' }} angle={-45} textAnchor="end" height={60} />
                                      <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--foreground))' }} />
                                      <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px' }} />
                                      <Area type="monotone" dataKey="value" name="Count" fill={CHART_COLORS[0]} fillOpacity={0.6} stroke={CHART_COLORS[0]} strokeWidth={2} />
                                    </AreaChart>
                                  </ResponsiveContainer>
                                </div>
                              </>
                            )}
                            {(msg.chartType === 'pie' || msg.chartType === 'donut') && (
                              <>
                                <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
                                  <PieChartIcon className="h-4 w-4" /> {msg.chartType === 'donut' ? 'Donut' : 'Pie'} chart
                                </div>
                                <div className="h-[280px] w-full min-w-[260px]">
                                  <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                      <Pie
                                        data={chartData}
                                        dataKey="value"
                                        nameKey="name"
                                        cx="50%"
                                        cy="50%"
                                        outerRadius={92}
                                        innerRadius={msg.chartType === 'donut' ? 52 : 0}
                                        paddingAngle={2}
                                        stroke="hsl(var(--background))"
                                        strokeWidth={1.5}
                                        label={({ name, percent }) => `${name?.slice(0, 14)} ${((percent ?? 0) * 100).toFixed(0)}%`}
                                        labelLine={{ stroke: 'hsl(var(--muted-foreground))', strokeWidth: 1 }}
                                      >
                                        {chartData.map((_, i) => (
                                          <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} stroke="none" />
                                        ))}
                                      </Pie>
                                      <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }} formatter={(value, name) => [value ?? 0, name ?? '']} />
                                      <Legend layout="vertical" align="right" verticalAlign="middle" formatter={(value) => <span style={{ color: 'hsl(var(--foreground))', fontSize: 12 }}>{value}</span>} />
                                    </PieChart>
                                  </ResponsiveContainer>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2 items-center">
                          {hasChart && (
                            <Button type="button" variant="outline" size="sm" onClick={() => handleExportChartPNG(msg.id)} className="text-xs">
                              <Download className="h-3.5 w-3.5 mr-1" /> Export chart (PNG)
                            </Button>
                          )}
                          <Button type="button" variant="outline" size="sm" onClick={() => handleExportCSV(msg)} className="text-xs">
                            <FileText className="h-3.5 w-3.5 mr-1" /> Export table (CSV)
                          </Button>
                          {msg.query && (
                            <Button type="button" variant="outline" size="sm" onClick={() => handleSaveReport(msg)} disabled={savingReport} className="text-xs">
                              {savingReport ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
                              Save report
                            </Button>
                          )}
                        </div>
                        <div className="rounded-md border border-border overflow-hidden">
                          <table className="w-full text-sm border-collapse">
                            <thead>
                              <tr className="bg-muted/50">
                                {displayColumns.map((col) => (
                                  <th key={col.key} className="border-b border-border px-3 py-2 text-left font-medium text-foreground">
                                    {col.label || col.key}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {msg.table!.rows.slice(0, 50).map((row, i) => (
                                <tr key={i} className="border-b border-border/50 hover:bg-muted/30">
                                  {displayColumns.map((col) => (
                                    <td key={col.key} className="px-3 py-2 text-foreground/90">
                                      {String(row[col.key] ?? '')}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {msg.table!.rows.length > 50 && (
                          <p className="text-xs text-muted-foreground">Showing first 50 of {msg.table!.rows.length} rows.</p>
                        )}
                      </div>
                    );
                  })()}
                </div>
                {msg.role === 'user' && (
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-muted flex items-center justify-center">
                    <User className="h-4 w-4 text-muted-foreground" />
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="flex gap-3 justify-start">
                <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                  <Bot className="h-4 w-4 text-primary" />
                </div>
                <div className="rounded-lg px-4 py-2 bg-muted/50 flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span className="text-sm">Thinking...</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="flex gap-2">
            <Textarea
              placeholder="Ask about your data (tables, charts, reports)..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              className="min-h-[44px] max-h-32 resize-none"
              disabled={loading || !selectedOrgId}
              rows={2}
            />
            <Button
              onClick={handleSend}
              disabled={loading || !input.trim() || !selectedOrgId}
              className="shrink-0"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </div>
        </CardContent>
          </Card>
      </div>
    </div>
  );
}
