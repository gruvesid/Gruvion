'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';

// react-grid-layout uses `window` — must be loaded client-side only
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ResponsiveGridLayout = dynamic<any>(
  () => import('react-grid-layout').then((mod) => mod.ResponsiveGridLayout ?? mod.default),
  { ssr: false }
);

import { useApi } from '@/hooks/useApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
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
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  ArrowLeft,
  Loader2,
  Play,
  Save,
  RefreshCw,
  Trash2,
  TrendingUp,
  TrendingDown,
  Minus as TrendNeutral,
  BarChart2,
  Table as TableIcon,
  Type,
  Hash,
  GripVertical,
  Pencil,
  Zap,
  ChevronUp,
  ChevronDown,
  Minus,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
} from 'recharts';

// ─── Types ────────────────────────────────────────────────────────────────────

type ComponentType = 'kpi' | 'text' | 'table' | 'chart' | 'divider';
type ChartType = 'bar' | 'line' | 'area' | 'pie' | 'donut' | 'horizontal_bar' | 'radar';

interface DashComponent {
  id: string;
  dashboard_id: string;
  project_id: string;
  type: ComponentType;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string | null;
  prompt: string | null;
  config: { chart_type?: ChartType };
  lastResult: { type: string; data: KpiData | TextData | TableData | ChartData } | null;
  last_run_at: string | null;
}

interface KpiData { value: string | number; label: string; unit?: string; trend?: 'up' | 'down' | 'neutral'; }
interface TextData { content: string; }
interface TableData { columns: string[]; rows: (string | number)[][]; }
interface ChartData { chart_type: ChartType; labels: string[]; datasets: { label: string; data: number[] }[]; }

// ─── Palette ──────────────────────────────────────────────────────────────────

const PALETTE: { type: ComponentType; label: string; icon: React.ReactNode; defaultW: number; defaultH: number; defaultPrompt: string }[] = [
  { type: 'kpi',     label: 'KPI Tile',    icon: <Hash className="h-3.5 w-3.5" />,      defaultW: 3,  defaultH: 2, defaultPrompt: 'Show the total escalation count as a KPI.' },
  { type: 'text',    label: 'Insight Text', icon: <Type className="h-3.5 w-3.5" />,      defaultW: 6,  defaultH: 3, defaultPrompt: 'Provide a 2-paragraph executive insight on project health and client sentiment.' },
  { type: 'table',   label: 'Table',        icon: <TableIcon className="h-3.5 w-3.5" />, defaultW: 6,  defaultH: 4, defaultPrompt: 'Show a table of all signal types and their counts.' },
  { type: 'chart',   label: 'Chart',        icon: <BarChart2 className="h-3.5 w-3.5" />, defaultW: 6,  defaultH: 4, defaultPrompt: 'Show a bar chart of escalation, appreciation, and risk signal counts.' },
  { type: 'divider', label: 'Divider',      icon: <Minus className="h-3.5 w-3.5" />,     defaultW: 12, defaultH: 1, defaultPrompt: '' },
];

const CHART_TYPES: { value: ChartType; label: string }[] = [
  { value: 'bar',            label: 'Bar (Vertical)' },
  { value: 'horizontal_bar', label: 'Bar (Horizontal)' },
  { value: 'line',           label: 'Line' },
  { value: 'area',           label: 'Area' },
  { value: 'pie',            label: 'Pie' },
  { value: 'donut',          label: 'Donut' },
  { value: 'radar',          label: 'Radar' },
];

const PROMPT_IDEAS: Record<ComponentType, string[]> = {
  kpi:     ['Escalation count this week', 'Client satisfaction score (0-100)', 'Total emails processed', 'Average sentiment score'],
  text:    ['Executive summary of project health', 'What risks should I be aware of?', 'Suggestions to keep project on track', 'Client sentiment analysis'],
  table:   ['Signal types with counts', 'Health factors breakdown', 'Top risk keywords found'],
  chart:   ['Signal counts over time (line)', 'Escalation vs appreciation (bar/donut)', 'Sentiment trend (area)', 'Risk distribution (pie)'],
  divider: [],
};

const CHART_COLORS = ['#22c55e', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#14b8a6'];

// ─── Renderers ────────────────────────────────────────────────────────────────

function KpiRenderer({ data }: { data: KpiData }) {
  const TrendIcon = data.trend === 'up' ? TrendingUp : data.trend === 'down' ? TrendingDown : TrendNeutral;
  const trendColor = data.trend === 'up' ? 'text-emerald-500' : data.trend === 'down' ? 'text-orange-400' : 'text-muted-foreground';
  return (
    <div className="flex flex-col justify-center h-full p-3">
      <div className="flex items-end gap-2">
        <span className="text-4xl font-bold tabular-nums">
          {data.value}
          {data.unit ? <span className="text-lg ml-1 font-normal text-muted-foreground">{data.unit}</span> : null}
        </span>
        <TrendIcon className={`h-5 w-5 mb-1 ${trendColor}`} />
      </div>
      <p className="text-sm text-muted-foreground mt-1">{data.label}</p>
    </div>
  );
}

function TextRenderer({ data }: { data: TextData }) {
  return (
    <div className="h-full overflow-auto p-3">
      <p className="text-sm leading-relaxed whitespace-pre-wrap">{data.content}</p>
    </div>
  );
}

function TableRenderer({ data }: { data: TableData }) {
  return (
    <div className="h-full overflow-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b">
            {data.columns.map((col, i) => (
              <th key={i} className="text-left px-3 py-2 font-medium text-muted-foreground sticky top-0 bg-background">{col}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((row, ri) => (
            <tr key={ri} className="border-b border-muted/30 hover:bg-muted/30">
              {row.map((cell, ci) => <td key={ci} className="px-3 py-2">{String(cell)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChartRenderer({ data, configChartType }: { data: ChartData; configChartType?: ChartType }) {
  const chartType = configChartType || data.chart_type || 'bar';

  if (chartType === 'pie' || chartType === 'donut') {
    const pieData = data.labels.map((label, i) => ({ name: label, value: data.datasets[0]?.data[i] ?? 0 }));
    const innerRadius = chartType === 'donut' ? '55%' : 0;
    return (
      <div className="h-full w-full px-2 py-2">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius="75%" innerRadius={innerRadius} paddingAngle={2} label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`} labelLine={false}>
              {pieData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
            </Pie>
            <Tooltip contentStyle={{ fontSize: 11 }} />
            <Legend wrapperStyle={{ fontSize: 10 }} />
          </PieChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'radar') {
    const radarData = data.labels.map((label, i) => {
      const point: Record<string, unknown> = { subject: label };
      data.datasets.forEach((ds) => { point[ds.label] = ds.data[i] ?? 0; });
      return point;
    });
    return (
      <div className="h-full w-full px-2 py-2">
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={radarData}>
            <PolarGrid />
            <PolarAngleAxis dataKey="subject" tick={{ fontSize: 10 }} />
            {data.datasets.map((ds, i) => (
              <Radar key={ds.label} name={ds.label} dataKey={ds.label} stroke={CHART_COLORS[i % CHART_COLORS.length]} fill={CHART_COLORS[i % CHART_COLORS.length]} fillOpacity={0.2} />
            ))}
            <Legend wrapperStyle={{ fontSize: 10 }} />
            <Tooltip contentStyle={{ fontSize: 11 }} />
          </RadarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'horizontal_bar') {
    const chartData = data.labels.map((label, i) => {
      const point: Record<string, unknown> = { label };
      data.datasets.forEach((ds) => { point[ds.label] = ds.data[i] ?? 0; });
      return point;
    });
    return (
      <div className="h-full w-full px-2 py-2">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" className="opacity-30" horizontal={false} />
            <XAxis type="number" tick={{ fontSize: 10 }} />
            <YAxis type="category" dataKey="label" tick={{ fontSize: 10 }} width={80} />
            <Tooltip contentStyle={{ fontSize: 11 }} />
            <Legend wrapperStyle={{ fontSize: 10 }} />
            {data.datasets.map((ds, i) => (
              <Bar key={ds.label} dataKey={ds.label} fill={CHART_COLORS[i % CHART_COLORS.length]} radius={[0, 3, 3, 0]} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  const chartData = data.labels.map((label, i) => {
    const point: Record<string, unknown> = { label };
    data.datasets.forEach((ds) => { point[ds.label] = ds.data[i] ?? 0; });
    return point;
  });
  const ChartComp = chartType === 'line' ? LineChart : chartType === 'area' ? AreaChart : BarChart;

  return (
    <div className="h-full w-full px-2 py-2">
      <ResponsiveContainer width="100%" height="100%">
        <ChartComp data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
          <XAxis dataKey="label" tick={{ fontSize: 10 }} />
          <YAxis tick={{ fontSize: 10 }} />
          <Tooltip contentStyle={{ fontSize: 11 }} />
          <Legend wrapperStyle={{ fontSize: 10 }} />
          {data.datasets.map((ds, i) => {
            const color = CHART_COLORS[i % CHART_COLORS.length];
            if (chartType === 'line') return <Line key={ds.label} type="monotone" dataKey={ds.label} stroke={color} strokeWidth={2} dot={false} />;
            if (chartType === 'area') return <Area key={ds.label} type="monotone" dataKey={ds.label} stroke={color} fill={`${color}33`} strokeWidth={2} />;
            return <Bar key={ds.label} dataKey={ds.label} fill={color} radius={[3, 3, 0, 0]} />;
          })}
        </ChartComp>
      </ResponsiveContainer>
    </div>
  );
}

function ComponentRenderer({ comp, running }: { comp: DashComponent; running: boolean }) {
  if (comp.type === 'divider') return <div className="w-full border-t border-muted my-2" />;
  if (running) return <div className="flex items-center justify-center h-full"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (!comp.lastResult) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center px-4">
        <Zap className="h-6 w-6 text-muted-foreground/50 mb-2" />
        <p className="text-xs text-muted-foreground">No data yet — click Edit to set a prompt</p>
      </div>
    );
  }
  const { type, data } = comp.lastResult;
  if (type === 'kpi') return <KpiRenderer data={data as KpiData} />;
  if (type === 'text') return <TextRenderer data={data as TextData} />;
  if (type === 'table') return <TableRenderer data={data as TableData} />;
  if (type === 'chart') return <ChartRenderer data={data as ChartData} configChartType={comp.config?.chart_type} />;
  return <div className="p-3 text-xs text-muted-foreground">{JSON.stringify(data)}</div>;
}

// ─── Stepper ──────────────────────────────────────────────────────────────────
function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <div className="flex items-center gap-1">
        <button className="p-1 rounded border hover:bg-muted disabled:opacity-30" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min}><ChevronDown className="h-3 w-3" /></button>
        <span className="w-8 text-center text-sm font-medium tabular-nums">{value}</span>
        <button className="p-1 rounded border hover:bg-muted disabled:opacity-30" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max}><ChevronUp className="h-3 w-3" /></button>
      </div>
    </div>
  );
}

// ─── Edit Modal ───────────────────────────────────────────────────────────────
interface EditForm { title: string; prompt: string; chart_type: ChartType; w: number; h: number; }

function ComponentEditModal({
  open,
  comp,
  onClose,
  onSave,
  onSaveAndRun,
  saving,
  saveRunning,
}: {
  open: boolean;
  comp: DashComponent | null;
  onClose: () => void;
  onSave: (form: EditForm) => Promise<void>;
  onSaveAndRun: (form: EditForm) => Promise<void>;
  saving: boolean;
  saveRunning: boolean;
}) {
  const [form, setForm] = useState<EditForm>({ title: '', prompt: '', chart_type: 'bar', w: 4, h: 3 });

  useEffect(() => {
    if (comp) {
      setForm({
        title: comp.title ?? '',
        prompt: comp.prompt ?? '',
        chart_type: (comp.config?.chart_type as ChartType) ?? 'bar',
        w: comp.w,
        h: comp.h,
      });
    }
  }, [comp]);

  if (!comp) return null;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="h-4 w-4" />
            Edit Component
            <Badge variant="outline" className="text-xs ml-1">{comp.type}</Badge>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Title</Label>
            <Input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="Component title" className="h-9" />
          </div>

          {comp.type !== 'divider' && (
            <div className="space-y-1.5">
              <Label className="text-xs">Prompt</Label>
              <Textarea
                value={form.prompt}
                onChange={(e) => setForm((f) => ({ ...f, prompt: e.target.value }))}
                placeholder="Describe what to show in plain English. E.g. 'Show escalation count as a big number'"
                rows={5}
                className="resize-none text-sm"
              />
              <p className="text-xs text-muted-foreground">The AI will query your email signal data to answer this.</p>
              {PROMPT_IDEAS[comp.type]?.length > 0 && (
                <Card className="bg-muted/30 mt-1">
                  <CardContent className="p-2.5">
                    <p className="text-xs font-medium text-muted-foreground mb-1.5">Prompt ideas</p>
                    <div className="flex flex-wrap gap-1.5">
                      {PROMPT_IDEAS[comp.type].map((idea) => (
                        <button
                          key={idea}
                          className="text-xs px-2 py-0.5 rounded-full border hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                          onClick={() => setForm((f) => ({ ...f, prompt: idea }))}
                        >
                          {idea}
                        </button>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {comp.type === 'chart' && (
            <div className="space-y-1.5">
              <Label className="text-xs">Chart type</Label>
              <Select value={form.chart_type} onValueChange={(v) => setForm((f) => ({ ...f, chart_type: v as ChartType }))}>
                <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CHART_TYPES.map((ct) => <SelectItem key={ct.value} value={ct.value}>{ct.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <Stepper label="Width (cols)" value={form.w} min={2} max={12} onChange={(v) => setForm((f) => ({ ...f, w: v }))} />
            <Stepper label="Height (rows)" value={form.h} min={1} max={12} onChange={(v) => setForm((f) => ({ ...f, h: v }))} />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving || saveRunning}>Cancel</Button>
          <Button variant="outline" onClick={() => onSave(form)} disabled={saving || saveRunning}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Save className="h-3.5 w-3.5 mr-1" />}
            Save
          </Button>
          {comp.type !== 'divider' && (
            <Button onClick={() => onSaveAndRun(form)} disabled={saving || saveRunning || !form.prompt.trim()}>
              {saveRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Play className="h-3.5 w-3.5 mr-1" />}
              Save & Run
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function PulseDashboardEditorPage() {
  const params = useParams();
  const api = useApi();
  const projectId = params.id as string;
  const dashId = params.dashId as string;

  const [dashName, setDashName] = useState('');
  const [components, setComponents] = useState<DashComponent[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveRunning, setSaveRunning] = useState(false);
  const [runningAll, setRunningAll] = useState(false);
  const [runningComp, setRunningComp] = useState<string | null>(null);
  const [editingComp, setEditingComp] = useState<DashComponent | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasWidth, setCanvasWidth] = useState(1200);

  // Palette drag-to-canvas state
  const dragPaletteRef = useRef<typeof PALETTE[0] | null>(null);
  const [dropPreview, setDropPreview] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  // Convert pixel position relative to canvas into grid col/row
  const pixelToGrid = useCallback((clientX: number, clientY: number) => {
    const el = canvasRef.current;
    if (!el) return { col: 0, row: 0 };
    const rect = el.getBoundingClientRect();
    const scrollTop = el.scrollTop;
    const padding = 16; // p-4
    const cols = 12;
    const rowH = 80 + 8; // rowHeight + margin
    const colW = (canvasWidth - padding * 2) / cols;
    const relX = clientX - rect.left - padding;
    const relY = clientY - rect.top + scrollTop - padding;
    return {
      col: Math.max(0, Math.min(cols - 1, Math.floor(relX / colW))),
      row: Math.max(0, Math.floor(relY / rowH)),
    };
  }, [canvasWidth]);

  useEffect(() => {
    if (!canvasRef.current) return;
    const ro = new ResizeObserver((entries) => {
      setCanvasWidth(entries[0]?.contentRect.width ?? 1200);
    });
    ro.observe(canvasRef.current);
    return () => ro.disconnect();
  }, []);

  const fetchDashboard = useCallback(async () => {
    if (!api.isReady || !dashId) return;
    try {
      const res = await api.get(`/v1/pulse/projects/${projectId}/dashboards/${dashId}`);
      const data = await res.json();
      if (!res.ok) return;
      setDashName(data.dashboard?.name ?? 'Dashboard');
      setComponents(data.components ?? []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [api.isReady, dashId, projectId]);

  useEffect(() => { fetchDashboard(); }, [fetchDashboard]);

  useEffect(() => {
    if (refreshTimerRef.current) clearInterval(refreshTimerRef.current);
    refreshTimerRef.current = setInterval(() => { handleRunAll(true); }, 10 * 60 * 1000);
    return () => { if (refreshTimerRef.current) clearInterval(refreshTimerRef.current); };
  }, [dashId]);

  const handleAddComponent = async (paletteDef: typeof PALETTE[0], atX?: number, atY?: number) => {
    const x = atX ?? 0;
    const y = atY ?? components.reduce((m, c) => Math.max(m, c.y + c.h), 0);
    // Clamp width so it doesn't exceed 12 cols from drop position
    const w = Math.min(paletteDef.defaultW, 12 - x);
    try {
      const res = await api.post(`/v1/pulse/projects/${projectId}/dashboards/${dashId}/components`, {
        type: paletteDef.type,
        x, y, w, h: paletteDef.defaultH,
        title: paletteDef.label,
        prompt: paletteDef.defaultPrompt,
        config: paletteDef.type === 'chart' ? { chart_type: 'bar' } : {},
      });
      const data = await res.json();
      await fetchDashboard();
      if (paletteDef.type !== 'divider' && data.component) {
        setEditingComp(data.component);
      }
    } catch (e) { console.error(e); }
  };

  // Canvas drop handlers for palette drag
  const handleCanvasDragOver = useCallback((e: React.DragEvent) => {
    if (!dragPaletteRef.current) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const { col, row } = pixelToGrid(e.clientX, e.clientY);
    const p = dragPaletteRef.current;
    setDropPreview({ x: col, y: row, w: Math.min(p.defaultW, 12 - col), h: p.defaultH });
  }, [pixelToGrid]);

  const handleCanvasDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    const p = dragPaletteRef.current;
    if (!p) return;
    const { col, row } = pixelToGrid(e.clientX, e.clientY);
    setDropPreview(null);
    dragPaletteRef.current = null;
    await handleAddComponent(p, col, row);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pixelToGrid, components]);

  const handleSaveComponent = async (form: EditForm) => {
    if (!editingComp) return;
    setSaving(true);
    try {
      await api.patch(`/v1/pulse/projects/${projectId}/dashboards/${dashId}/components/${editingComp.id}`, {
        title: form.title,
        prompt: form.prompt,
        w: form.w,
        h: form.h,
        config: { chart_type: form.chart_type },
      });
      await fetchDashboard();
      setEditingComp(null);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndRun = async (form: EditForm) => {
    if (!editingComp) return;
    setSaveRunning(true);
    try {
      await api.patch(`/v1/pulse/projects/${projectId}/dashboards/${dashId}/components/${editingComp.id}`, {
        title: form.title,
        prompt: form.prompt,
        w: form.w,
        h: form.h,
        config: { chart_type: form.chart_type },
      });
      await api.post(`/v1/pulse/projects/${projectId}/dashboards/${dashId}/components/${editingComp.id}/run`);
      await fetchDashboard();
      setEditingComp(null);
    } catch (e) {
      alert((e as Error).message || 'Save & Run failed.');
    } finally {
      setSaveRunning(false);
    }
  };

  const handleRunComponent = async (compId: string) => {
    setRunningComp(compId);
    try {
      await api.post(`/v1/pulse/projects/${projectId}/dashboards/${dashId}/components/${compId}/run`);
      await fetchDashboard();
    } catch (e) {
      alert((e as Error).message || 'Run failed.');
    } finally {
      setRunningComp(null);
    }
  };

  const handleRunAll = async (silent = false) => {
    if (!silent) setRunningAll(true);
    try {
      await api.post(`/v1/pulse/projects/${projectId}/dashboards/${dashId}/run-all`);
      await fetchDashboard();
    } catch (e) {
      if (!silent) alert((e as Error).message || 'Run all failed.');
    } finally {
      if (!silent) setRunningAll(false);
    }
  };

  const handleDeleteComponent = async (compId: string) => {
    try {
      await api.delete(`/v1/pulse/projects/${projectId}/dashboards/${dashId}/components/${compId}`);
      if (editingComp?.id === compId) setEditingComp(null);
      await fetchDashboard();
    } catch (e) { console.error(e); }
  };

  const handleSaveName = async () => {
    await api.patch(`/v1/pulse/projects/${projectId}/dashboards/${dashId}`, { name: dashName });
  };

  const handleLayoutChange = async (layout: { i: string; x: number; y: number; w: number; h: number }[]) => {
    await Promise.all(
      layout.map((item) => {
        const comp = components.find((c) => c.id === item.i);
        if (!comp) return Promise.resolve();
        if (comp.x === item.x && comp.y === item.y && comp.w === item.w && comp.h === item.h) return Promise.resolve();
        return api.patch(`/v1/pulse/projects/${projectId}/dashboards/${dashId}/components/${item.i}`, {
          x: item.x, y: item.y, w: item.w, h: item.h,
        }).catch(() => {});
      })
    );
    setComponents((prev) =>
      prev.map((c) => {
        const item = layout.find((l) => l.i === c.id);
        return item ? { ...c, x: item.x, y: item.y, w: item.w, h: item.h } : c;
      })
    );
  };

  const gridLayout = components.map((c) => ({ i: c.id, x: c.x, y: c.y, w: c.w, h: c.h, minW: 2, minH: 1 }));

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full py-24">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-background">

      {/* ─── Top bar ─────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between border-b px-4 py-2 bg-background z-10 flex-shrink-0">
        <div className="flex items-center gap-3">
          <Link href={`/pulse/projects/${projectId}/dashboards`}>
            <Button variant="ghost" size="icon"><ArrowLeft className="h-4 w-4" /></Button>
          </Link>
          <input
            className="text-lg font-semibold bg-transparent border-none outline-none focus:ring-0 w-56"
            value={dashName}
            onChange={(e) => setDashName(e.target.value)}
            onBlur={handleSaveName}
          />
        </div>

        {/* ── Component Palette (inline in top bar) ── */}
        <div className="flex items-center gap-1 px-3 border-x">
          <span className="text-xs text-muted-foreground mr-2 font-medium uppercase tracking-wide">Add:</span>
          {PALETTE.map((p) => (
            <button
              key={p.type}
              draggable
              onDragStart={(e) => {
                dragPaletteRef.current = p;
                e.dataTransfer.effectAllowed = 'copy';
                e.dataTransfer.setData('text/plain', p.type);
              }}
              onDragEnd={() => { dragPaletteRef.current = null; setDropPreview(null); }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs hover:bg-muted transition-colors border border-transparent hover:border-border cursor-grab active:cursor-grabbing select-none"
              onClick={() => handleAddComponent(p)}
              title={`Drag to canvas or click to add ${p.label}`}
            >
              <span className="text-muted-foreground">{p.icon}</span>
              {p.label}
            </button>
          ))}
        </div>

        <Button size="sm" onClick={() => handleRunAll()} disabled={runningAll}>
          {runningAll ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <RefreshCw className="h-4 w-4 mr-1" />}
          Run All
        </Button>
      </div>

      {/* ─── Canvas (full width) ─────────────────────────────────────────── */}
      <div
        ref={canvasRef}
        className="flex-1 overflow-auto bg-muted/10 p-4 relative"
        onDragOver={handleCanvasDragOver}
        onDragLeave={(e) => { if (!canvasRef.current?.contains(e.relatedTarget as Node)) setDropPreview(null); }}
        onDrop={handleCanvasDrop}
      >
        {/* Drop preview ghost */}
        {dropPreview && (() => {
          const cols = 12;
          const padding = 16;
          const colW = (canvasWidth - padding * 2) / cols;
          const rowH = 80 + 8;
          const left = padding + dropPreview.x * colW + dropPreview.x * 0; // margin handled by colW
          const top = padding + dropPreview.y * rowH;
          const width = dropPreview.w * colW - 8;
          const height = dropPreview.h * (80 + 8) - 8;
          return (
            <div
              className="absolute pointer-events-none z-20 rounded-xl border-2 border-dashed border-primary/60 bg-primary/10"
              style={{ left, top, width, height }}
            />
          );
        })()}

        {components.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 text-center">
            <BarChart2 className="h-10 w-10 text-muted-foreground/40 mb-3" />
            <p className="text-muted-foreground font-medium">Canvas is empty</p>
            <p className="text-sm text-muted-foreground/60 mt-1">Drag a component from the top bar or click to add it.</p>
          </div>
        ) : (
          <ResponsiveGridLayout
            className="layout"
            width={canvasWidth}
            layouts={{ lg: gridLayout }}
            breakpoints={{ lg: 1200, md: 996, sm: 768 }}
            cols={{ lg: 12, md: 10, sm: 6 }}
            rowHeight={80}
            margin={[8, 8]}
            onLayoutChange={handleLayoutChange}
            draggableHandle=".drag-handle"
            resizeHandles={['se']}
            isDraggable
            isResizable
          >
            {components.map((comp) => {
              const isRunning = runningComp === comp.id;
              return (
                <div
                  key={comp.id}
                  className={`group relative rounded-xl border bg-background overflow-hidden transition-all
                    border-border hover:border-primary/40 hover:shadow-sm
                    ${comp.type === 'divider' ? 'bg-transparent border-transparent hover:border-muted' : ''}`}
                >
                  {comp.type === 'divider' ? (
                    <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                      <button
                        className="p-1 hover:bg-muted rounded"
                        onClick={(e) => { e.stopPropagation(); handleDeleteComponent(comp.id); }}
                        title="Remove divider"
                      >
                        <Trash2 className="h-3 w-3 text-muted-foreground" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between px-3 py-1.5 border-b bg-muted/20 select-none">
                      <div className="flex items-center gap-1.5 overflow-hidden">
                        <GripVertical className="drag-handle h-3 w-3 text-muted-foreground/40 cursor-grab active:cursor-grabbing flex-shrink-0" />
                        <span className="text-xs font-medium truncate">{comp.title || comp.type}</span>
                        <Badge variant="outline" className="text-[10px] h-4 px-1 flex-shrink-0">{comp.type}</Badge>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button
                          className="p-1 hover:bg-muted rounded opacity-60 hover:opacity-100"
                          onClick={(e) => { e.stopPropagation(); setEditingComp(comp); }}
                          title="Edit"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          className="p-1 hover:bg-muted rounded opacity-60 hover:opacity-100"
                          onClick={(e) => { e.stopPropagation(); handleRunComponent(comp.id); }}
                          title="Run"
                        >
                          <Play className="h-3 w-3" />
                        </button>
                        <button
                          className="p-1 hover:bg-muted/80 rounded opacity-60 hover:opacity-100"
                          onClick={(e) => { e.stopPropagation(); handleDeleteComponent(comp.id); }}
                          title="Delete"
                        >
                          <Trash2 className="h-3 w-3 text-muted-foreground" />
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="absolute inset-0 top-[33px] bottom-0" style={comp.type === 'divider' ? { top: 0 } : {}}>
                    <ComponentRenderer comp={comp} running={isRunning} />
                  </div>

                  {comp.last_run_at && comp.type !== 'divider' && (
                    <div className="absolute bottom-1 right-2 text-[10px] text-muted-foreground/40 pointer-events-none">
                      {new Date(comp.last_run_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  )}
                </div>
              );
            })}
          </ResponsiveGridLayout>
        )}
      </div>

      {/* ─── Edit Modal ──────────────────────────────────────────────────── */}
      <ComponentEditModal
        open={!!editingComp}
        comp={editingComp}
        onClose={() => setEditingComp(null)}
        onSave={handleSaveComponent}
        onSaveAndRun={handleSaveAndRun}
        saving={saving}
        saveRunning={saveRunning}
      />
    </div>
  );
}
