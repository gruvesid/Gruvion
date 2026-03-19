'use client';

import { useState, useEffect } from 'react';
import { useApi } from '@/hooks/useApi';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Plus, RefreshCw, Loader2, Mail, Activity, ChevronRight, BarChart2,
  Building2, Tag, Bell, Filter, ChevronLeft, CheckCircle2, AlertCircle,
} from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

interface PulseProject {
  id: string;
  name: string;
  connectorId: string;
  connectorInstanceId: string;
  monitoringEmail?: string;
  status: string;
  lastIngestedAt?: string;
  createdAt: string;
  health?: { score: string; scoreNumeric: number } | null;
  config?: {
    client_name?: string;
    priority?: string;
    description?: string;
  };
}

interface EmailConnector {
  id: string;
  name: string;
  connectorId: string;
}

const CONNECTOR_TYPES = [
  { value: 'gmail', label: 'Gmail', queryDefault: 'is:inbox' },
  { value: 'outlook', label: 'Outlook', queryDefault: '' },
];

const PRIORITY_OPTIONS = [
  { value: 'tier1', label: 'Tier 1 — Critical', color: 'text-red-600' },
  { value: 'tier2', label: 'Tier 2 — Standard', color: 'text-amber-600' },
  { value: 'tier3', label: 'Tier 3 — Low', color: 'text-muted-foreground' },
];

const STEPS = [
  { id: 1, label: 'Account Details', icon: Building2 },
  { id: 2, label: 'Email Source', icon: Filter },
  { id: 3, label: 'Alerts & Signals', icon: Bell },
];

function buildSearchQuery(connectorType: string, fromEmail: string, subjectFilter: string, manual: string): string {
  if (manual.trim()) return manual.trim();
  const parts: string[] = [];
  if (connectorType === 'gmail') parts.push('is:inbox');
  if (fromEmail.trim()) parts.push(`from:${fromEmail.trim()}`);
  if (subjectFilter.trim()) parts.push(`subject:${subjectFilter.trim()}`);
  return parts.join(' ') || (connectorType === 'gmail' ? 'is:inbox' : '');
}

export default function PulsePage() {
  const api = useApi();
  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<PulseProject[]>([]);
  const [allConnectors, setAllConnectors] = useState<EmailConnector[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [ingesting, setIngesting] = useState<string | null>(null);
  const [step, setStep] = useState(1);

  // Step 1: Account Details
  const [name, setName] = useState('');
  const [clientName, setClientName] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('tier2');

  // Step 2: Email Source
  const [connectorType, setConnectorType] = useState<'gmail' | 'outlook'>('gmail');
  const [connectorInstanceId, setConnectorInstanceId] = useState('');
  const [fromEmail, setFromEmail] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [manualQuery, setManualQuery] = useState('');
  const [showManualQuery, setShowManualQuery] = useState(false);
  const [maxEmails, setMaxEmails] = useState(100);

  // Step 3: Alerts & Signals
  const [alertEmails, setAlertEmails] = useState('');
  const [amberThreshold, setAmberThreshold] = useState(3);
  const [redThreshold, setRedThreshold] = useState(5);
  const [windowDays, setWindowDays] = useState(7);

  const filteredConnectors = allConnectors.filter((c) => c.connectorId === connectorType);
  const builtQuery = buildSearchQuery(connectorType, fromEmail, subjectFilter, manualQuery);

  const fetchProjects = async () => {
    try {
      const res = await api.get('/v1/pulse/projects');
      const data = await res.json();
      setProjects(data.projects ?? []);
    } catch (e) {
      console.error('Failed to fetch projects:', e);
      setProjects([]);
    }
  };

  const fetchConnectors = async () => {
    try {
      const res = await api.get('/v1/pulse/connectors/all');
      const data = await res.json();
      setAllConnectors(data.connectors ?? []);
    } catch (e) {
      console.error('Failed to fetch connectors:', e);
      setAllConnectors([]);
    }
  };

  useEffect(() => {
    if (!api.isReady) { setLoading(true); return; }
    setLoading(false);
    fetchProjects();
    fetchConnectors();
  }, [api.isReady]);

  useEffect(() => {
    setConnectorInstanceId('');
    setManualQuery('');
  }, [connectorType]);

  const resetForm = () => {
    setStep(1);
    setName(''); setClientName(''); setDescription(''); setPriority('tier2');
    setConnectorType('gmail'); setConnectorInstanceId('');
    setFromEmail(''); setSubjectFilter(''); setManualQuery(''); setShowManualQuery(false); setMaxEmails(100);
    setAlertEmails(''); setAmberThreshold(3); setRedThreshold(5); setWindowDays(7);
  };

  const handleCreate = async () => {
    if (!name.trim() || !connectorInstanceId) return;
    setCreating(true);
    try {
      await api.post('/v1/pulse/projects', {
        name: name.trim(),
        connectorId: connectorType,
        connectorInstanceId,
        config: {
          client_name: clientName.trim() || undefined,
          description: description.trim() || undefined,
          priority,
          search_query: builtQuery || (connectorType === 'gmail' ? 'is:inbox' : ''),
          monitoring_email: fromEmail.trim() || undefined,
          max_emails_per_poll: maxEmails,
          alert_emails: alertEmails.trim() || undefined,
          escalation_amber_threshold: amberThreshold,
          escalation_red_threshold: redThreshold,
          health_window_days: windowDays,
        },
      });
      setShowCreate(false);
      resetForm();
      fetchProjects();
    } catch (e) {
      console.error('Create failed:', e);
      alert((e as Error).message || 'Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  const handleIngest = async (projectId: string) => {
    setIngesting(projectId);
    try {
      await api.post(`/v1/pulse/projects/${projectId}/ingest`, { sync: true });
      fetchProjects();
    } catch (e) {
      console.error('Ingest failed:', e);
      alert((e as Error).message || 'Ingestion failed');
    } finally {
      setIngesting(null);
    }
  };

  const formatDate = (s?: string) => {
    if (!s) return '—';
    try {
      const d = new Date(s);
      return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch { return s; }
  };

  const healthColor = (score?: string) => score === 'red' ? 'text-red-600' : score === 'amber' ? 'text-amber-600' : 'text-emerald-600';
  const healthBg = (score?: string) => score === 'red' ? 'bg-red-500/10' : score === 'amber' ? 'bg-amber-500/10' : 'bg-emerald-500/10';
  const connectorLabel = (connectorId: string) => connectorId === 'outlook' ? 'Outlook' : 'Gmail';
  const priorityColor = (p?: string) => p === 'tier1' ? 'text-red-500' : p === 'tier2' ? 'text-amber-500' : 'text-muted-foreground';
  const priorityLabel = (p?: string) => PRIORITY_OPTIONS.find(o => o.value === p)?.label?.split('—')[1]?.trim() ?? '';

  const canProceedStep1 = name.trim().length > 0;
  const canProceedStep2 = !!connectorInstanceId;
  const isLastStep = step === 3;

  return (
    <div className="flex flex-col gap-6 p-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <Activity className="h-6 w-6 text-emerald-500" />
            Pulse
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            Project signal intelligence — monitor client emails for escalation, sentiment, and risk.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/pulse/compare">
            <Button variant="outline">
              <BarChart2 className="h-4 w-4 mr-2" />
              Compare
            </Button>
          </Link>
          <Button onClick={() => { resetForm(); setShowCreate(true); }}>
            <Plus className="h-4 w-4 mr-2" />
            New Project
          </Button>
        </div>
      </div>

      {/* Project List */}
      {loading ? (
        <Card><CardContent className="flex items-center justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></CardContent></Card>
      ) : projects.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Mail className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium">No projects yet</h3>
            <p className="text-muted-foreground text-sm mt-1 max-w-sm">
              Create a project to monitor a client Gmail or Outlook inbox for escalation signals, sentiment trends, and health indicators.
            </p>
            <Button className="mt-4" onClick={() => { resetForm(); setShowCreate(true); }}>
              <Plus className="h-4 w-4 mr-2" />
              Create First Project
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {projects.map((p) => (
            <Card key={p.id} className="hover:border-muted-foreground/30 transition-colors">
              <CardContent className="flex items-center justify-between py-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`rounded-lg p-2 shrink-0 ${healthBg(p.health?.score)}`}>
                    <Activity className={`h-5 w-5 ${healthColor(p.health?.score)}`} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-medium truncate">{p.name}</h3>
                      {p.config?.priority && (
                        <span className={cn('text-[10px] font-semibold shrink-0', priorityColor(p.config.priority))}>
                          {p.config.priority.toUpperCase()}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground truncate">
                      {p.config?.client_name && <span className="font-medium">{p.config.client_name} · </span>}
                      {p.health ? (
                        <span className={`font-medium ${healthColor(p.health.score)}`}>{p.health.score.toUpperCase()} · </span>
                      ) : null}
                      <span className="text-xs opacity-70">{connectorLabel(p.connectorId)}</span>
                      {' · '}Last ingested: {formatDate(p.lastIngestedAt)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button variant="outline" size="sm" onClick={() => handleIngest(p.id)} disabled={!!ingesting}>
                    {ingesting === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <><RefreshCw className="h-4 w-4 mr-1" />Ingest</>}
                  </Button>
                  <Link href={`/pulse/projects/${p.id}`}>
                    <Button variant="ghost" size="sm"><ChevronRight className="h-4 w-4" /></Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create Project Dialog — Multi-Step Wizard */}
      <Dialog open={showCreate} onOpenChange={(o) => { if (!o) { setShowCreate(false); resetForm(); } }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>New Pulse Project</DialogTitle>
          </DialogHeader>

          {/* Step Indicator */}
          <div className="flex items-center gap-0 mb-2">
            {STEPS.map((s, i) => {
              const Icon = s.icon;
              const done = step > s.id;
              const active = step === s.id;
              return (
                <div key={s.id} className="flex items-center flex-1 min-w-0">
                  <div className={cn(
                    'flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium transition-colors flex-1 min-w-0',
                    active ? 'bg-primary text-primary-foreground' : done ? 'text-emerald-600' : 'text-muted-foreground'
                  )}>
                    {done ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> : <Icon className="h-3.5 w-3.5 shrink-0" />}
                    <span className="truncate hidden sm:block">{s.label}</span>
                  </div>
                  {i < STEPS.length - 1 && <div className="w-4 h-px bg-border shrink-0 mx-1" />}
                </div>
              );
            })}
          </div>

          {/* ── Step 1: Account Details ── */}
          {step === 1 && (
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label>Project name <span className="text-red-500">*</span></Label>
                <Input
                  placeholder="e.g. Project Alpha — Q2 2026"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoFocus
                />
                <p className="text-xs text-muted-foreground">Internal name for this monitoring project.</p>
              </div>

              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5" />Client / Account name</Label>
                <Input
                  placeholder="e.g. Acme Corp"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">Who is this project for? Shown on the project list.</p>
              </div>

              <div className="space-y-1.5">
                <Label>Description</Label>
                <Input
                  placeholder="e.g. Monitor delivery status & client escalations"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5"><Tag className="h-3.5 w-3.5" />Account priority</Label>
                <div className="grid grid-cols-3 gap-2">
                  {PRIORITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => setPriority(opt.value)}
                      className={cn(
                        'border rounded-lg px-3 py-2.5 text-xs font-medium text-left transition-all',
                        priority === opt.value
                          ? 'border-primary bg-primary/5 text-foreground'
                          : 'border-border text-muted-foreground hover:border-muted-foreground/50'
                      )}
                    >
                      <span className={cn('block font-bold mb-0.5', opt.color)}>{opt.value.toUpperCase()}</span>
                      <span>{opt.label.split('—')[1]?.trim()}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ── Step 2: Email Source ── */}
          {step === 2 && (
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label>Email provider</Label>
                <div className="grid grid-cols-2 gap-2">
                  {CONNECTOR_TYPES.map((t) => (
                    <button
                      key={t.value}
                      onClick={() => setConnectorType(t.value as 'gmail' | 'outlook')}
                      className={cn(
                        'border rounded-lg px-4 py-2.5 text-sm font-medium transition-all',
                        connectorType === t.value
                          ? 'border-primary bg-primary/5'
                          : 'border-border text-muted-foreground hover:border-muted-foreground/50'
                      )}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>{connectorType === 'gmail' ? 'Gmail' : 'Outlook'} connector <span className="text-red-500">*</span></Label>
                <Select value={connectorInstanceId} onValueChange={setConnectorInstanceId}>
                  <SelectTrigger>
                    <SelectValue placeholder={`Select ${connectorType === 'gmail' ? 'Gmail' : 'Outlook'} account`} />
                  </SelectTrigger>
                  <SelectContent>
                    {filteredConnectors.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {filteredConnectors.length === 0 && (
                  <p className="text-xs text-amber-600 flex items-center gap-1">
                    <AlertCircle className="h-3 w-3" />
                    No {connectorType === 'gmail' ? 'Gmail' : 'Outlook'} connectors found. Add one in Connectors first.
                  </p>
                )}
              </div>

              {/* Email Filter Builder */}
              <div className="rounded-lg border bg-muted/20 p-3 space-y-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Email filter</p>

                <div className="space-y-1.5">
                  <Label className="text-xs">Monitor emails from (sender)</Label>
                  <Input
                    type="email"
                    placeholder="e.g. client@acmecorp.com"
                    value={fromEmail}
                    onChange={(e) => setFromEmail(e.target.value)}
                    className="h-8 text-sm"
                  />
                  <p className="text-xs text-muted-foreground">Filter to emails from a specific person or domain.</p>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Subject contains keyword</Label>
                  <Input
                    placeholder="e.g. Project Alpha, Delivery, Support"
                    value={subjectFilter}
                    onChange={(e) => setSubjectFilter(e.target.value)}
                    className="h-8 text-sm"
                  />
                  <p className="text-xs text-muted-foreground">Only pick up emails with this keyword in the subject line.</p>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Max emails per sync</Label>
                  <Input
                    type="number"
                    min={10}
                    max={200}
                    value={maxEmails}
                    onChange={(e) => setMaxEmails(Math.max(10, Math.min(200, parseInt(e.target.value) || 100)))}
                    className="h-8 text-sm w-24"
                  />
                </div>

                <button
                  onClick={() => setShowManualQuery(!showManualQuery)}
                  className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2"
                >
                  {showManualQuery ? 'Hide' : 'Advanced: override with manual query'}
                </button>
                {showManualQuery && (
                  <div className="space-y-1">
                    <Input
                      placeholder={connectorType === 'gmail' ? 'e.g. is:inbox from:client@example.com label:project' : 'Leave blank for inbox'}
                      value={manualQuery}
                      onChange={(e) => setManualQuery(e.target.value)}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                )}

                {/* Query preview */}
                <div className="rounded bg-background border px-3 py-2">
                  <p className="text-[10px] text-muted-foreground mb-0.5">Query preview</p>
                  <p className="text-xs font-mono text-foreground">{builtQuery || <span className="text-muted-foreground italic">all inbox emails</span>}</p>
                </div>
              </div>
            </div>
          )}

          {/* ── Step 3: Alerts & Signals ── */}
          {step === 3 && (
            <div className="space-y-4 py-2">
              <div className="rounded-lg border bg-muted/20 p-3 space-y-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Health thresholds</p>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Window (days)</Label>
                    <Input type="number" min={1} max={90} value={windowDays}
                      onChange={(e) => setWindowDays(Math.max(1, Math.min(90, parseInt(e.target.value) || 7)))}
                      className="h-8 text-sm" />
                    <p className="text-[10px] text-muted-foreground">Days of data</p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-amber-600">Amber at</Label>
                    <Input type="number" min={1} max={20} value={amberThreshold}
                      onChange={(e) => setAmberThreshold(Math.max(1, Math.min(20, parseInt(e.target.value) || 3)))}
                      className="h-8 text-sm" />
                    <p className="text-[10px] text-muted-foreground">escalations</p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-red-600">Red at</Label>
                    <Input type="number" min={1} max={50} value={redThreshold}
                      onChange={(e) => setRedThreshold(Math.max(1, Math.min(50, parseInt(e.target.value) || 5)))}
                      className="h-8 text-sm" />
                    <p className="text-[10px] text-muted-foreground">escalations</p>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5"><Bell className="h-3.5 w-3.5" />Alert recipients</Label>
                <Input
                  type="text"
                  placeholder="e.g. manager@company.com, team@company.com"
                  value={alertEmails}
                  onChange={(e) => setAlertEmails(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Comma-separated emails to notify when health turns RED. Leave blank to notify only yourself.
                </p>
              </div>

              {/* Summary */}
              <div className="rounded-lg border bg-muted/30 p-3 space-y-1.5 text-xs">
                <p className="font-semibold text-muted-foreground uppercase tracking-wide text-[10px] mb-2">Project summary</p>
                <div className="grid grid-cols-2 gap-1">
                  <span className="text-muted-foreground">Project</span><span className="font-medium truncate">{name}</span>
                  {clientName && <><span className="text-muted-foreground">Client</span><span className="font-medium">{clientName}</span></>}
                  <span className="text-muted-foreground">Priority</span><span className="font-medium">{priorityLabel(priority) || priority}</span>
                  <span className="text-muted-foreground">Provider</span><span className="font-medium capitalize">{connectorType}</span>
                  <span className="text-muted-foreground">Query</span><span className="font-mono truncate">{builtQuery || 'inbox'}</span>
                  <span className="text-muted-foreground">Amber at</span><span className="font-medium text-amber-600">{amberThreshold} escalations</span>
                  <span className="text-muted-foreground">Red at</span><span className="font-medium text-red-600">{redThreshold} escalations</span>
                </div>
              </div>
            </div>
          )}

          {/* Navigation */}
          <div className="flex items-center justify-between pt-2 border-t">
            <Button variant="outline" size="sm" onClick={() => step > 1 ? setStep(step - 1) : (setShowCreate(false), resetForm())}>
              <ChevronLeft className="h-4 w-4 mr-1" />
              {step === 1 ? 'Cancel' : 'Back'}
            </Button>
            <span className="text-xs text-muted-foreground">Step {step} of {STEPS.length}</span>
            {isLastStep ? (
              <Button size="sm" onClick={handleCreate} disabled={creating || !name.trim() || !connectorInstanceId}>
                {creating ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <CheckCircle2 className="h-4 w-4 mr-1" />}
                Create project
              </Button>
            ) : (
              <Button size="sm"
                onClick={() => setStep(step + 1)}
                disabled={step === 1 ? !canProceedStep1 : step === 2 ? !canProceedStep2 : false}
              >
                Next <ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
