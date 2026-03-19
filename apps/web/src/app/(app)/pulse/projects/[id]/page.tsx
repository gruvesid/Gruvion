'use client';

import { useState, useEffect, useRef } from 'react';
import { useParams } from 'next/navigation';
import { useApi } from '@/hooks/useApi';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  ArrowLeft, Loader2, Mail, RefreshCw, AlertTriangle, FileText, Download, Sparkles,
  TrendingUp, AlertCircle, Activity, Settings, Pause, Play, History, LayoutDashboard,
  Bell, Zap, Plus, Trash2, ChevronRight, X, ToggleLeft, ToggleRight, Pencil, Check,
  CheckCircle2, Building2, Search, Cpu, Info, Users, ChevronDown, ChevronUp,
  Clock, MessageSquare, Send, Database, ExternalLink, CloudUpload,
} from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  LineChart, Line, ReferenceLine, BarChart, Bar, Legend,
} from 'recharts';

interface PulseEmail {
  id: string;
  external_id: string;
  subject?: string;
  sender_email?: string;
  sender_name?: string;
  received_at: string;
  ingested_at?: string;
}

interface PulseProject {
  id: string;
  name: string;
  connectorId: string;
  connectorInstanceId?: string;
  status: string;
  lastIngestedAt?: string;
  config?: {
    client_name?: string;
    description?: string;
    priority?: string;
    monitoring_email?: string;
    search_query?: string;
    max_emails_per_poll?: number;
    health_window_days?: number;
    escalation_amber_threshold?: number;
    escalation_red_threshold?: number;
    alert_emails?: string;
    slack_webhook_url?: string;
    teams_webhook_url?: string;
    orbit_workflow_ids?: string;
    redact_pii?: boolean;
    filter_keywords?: string[];
    team_members?: string[];
  };
  stats?: {
    emailCount: number;
    signals: Record<string, number>;
    avgSentiment: number | null;
  };
  health?: {
    score: 'green' | 'amber' | 'red';
    scoreNumeric: number;
    factors?: Record<string, number>;
    computedAt?: string;
  } | null;
}

interface SignalItem {
  id?: string;
  email_id?: string;
  signal_type: string;
  subtype: string;
  confidence?: number;
  snippet?: string;
  raw_span?: string;
  closing_only?: number;
  created_at?: string;
  subject?: string;
  sender_name?: string;
  sender_email?: string;
  body_plain?: string;
  received_at?: string;
  llm_intent?: string | null;
  llm_reason?: string | null;
  llm_confidence?: number | null;
  velocity_delta?: number | null;
  sentiment_score?: number | null;
  sentiment_label?: string | null;
  feedback?: string;
}

interface SummaryItem {
  id: string;
  period_start: string;
  period_end: string;
  summary_text: string;
  riskThemes?: string[];
  suggestedActions?: string[];
  created_at?: string;
}

interface IngestLogItem {
  id: string;
  status: 'running' | 'success' | 'error';
  new_count: number;
  skipped_count: number;
  error_message?: string;
  started_at: string;
  completed_at?: string;
}

interface EmailDetail {
  email: Record<string, unknown>;
  signals: { id: string; signal_type: string; subtype: string; confidence: number; snippet: string }[];
  sentiment: { score: number; label: string; velocity_delta?: number } | null;
  thread: { id: string; subject?: string; sender_email?: string; received_at: string }[];
}

interface CustomRule {
  id: string;
  name: string;
  signal_type: string;
  keywords: string[];
  regex?: string;
  confidence: number;
  active: boolean;
}

interface SlaRule {
  id: string;
  name: string;
  window_hours: number;
  applies_to: string;
  alert_email: string | null;
  active: boolean;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const PRIORITY_LABELS: Record<string, { label: string; color: string }> = {
  tier1: { label: 'Tier 1 — Strategic', color: 'text-red-600 border-red-400' },
  tier2: { label: 'Tier 2 — Growth', color: 'text-amber-600 border-amber-400' },
  tier3: { label: 'Tier 3 — Standard', color: 'text-muted-foreground border-border' },
};

const BUILTIN_RULES = [
  { type: 'escalation', subtypes: ['urgent', 'deadline', 'complaint', 'legal_threat', 'executive_escalation'], keywords: 'urgent, ASAP, legal action, lawsuit, escalate, CEO, VP, executive' },
  { type: 'risk', subtypes: ['churn_risk', 'budget_concern', 'competitor_mention', 'delay_concern'], keywords: 'cancel, terminate, alternative, competitor, budget cut, delay, overdue' },
  { type: 'appreciation', subtypes: ['praise', 'renewal_intent', 'upsell_interest'], keywords: 'thank you, great work, love it, expand, renew, happy with' },
];

export default function PulseProjectPage() {
  const params = useParams();
  const api = useApi();
  const id = params.id as string;

  const [project, setProject] = useState<PulseProject | null>(null);
  const [emails, setEmails] = useState<PulseEmail[]>([]);
  const [signals, setSignals] = useState<{ byType: { signal_type: string; subtype: string; count: number }[]; recent: SignalItem[]; emailCounts?: { escalation: number; risk: number; appreciation: number } } | null>(null);
  const [loading, setLoading] = useState(true);
  const [ingesting, setIngesting] = useState(false);
  const [reextracting, setReextracting] = useState(false);
  const [reextractResult, setReextractResult] = useState<{ processed: number; failed: number; message: string } | null>(null);
  const [recomputing, setRecomputing] = useState(false);
  const [summaries, setSummaries] = useState<SummaryItem[]>([]);
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [sentimentTrend, setSentimentTrend] = useState<{ date: string; avg: number; count: number }[]>([]);
  const [signalTrend, setSignalTrend] = useState<{ date: string; escalation: number; risk: number; appreciation: number }[]>([]);
  const [signalTrendTab, setSignalTrendTab] = useState<'signals' | 'sentiment'>('signals');
  const [riskKeywords, setRiskKeywords] = useState<{ type: string; keyword: string; count: number }[]>([]);
  const [healthHistory, setHealthHistory] = useState<{ score: string; score_numeric: number; computed_at: string }[]>([]);
  const [ingestLog, setIngestLog] = useState<IngestLogItem[]>([]);

  // Contact-level view
  const [contacts, setContacts] = useState<{
    senderEmail: string; senderName: string; emailCount: number; lastEmailAt: string;
    escalations: number; risks: number; appreciation: number; avgSentiment: number | null;
    riskLevel: 'high' | 'medium' | 'low'; isTopEscalator: boolean;
  }[]>([]);
  const [contactsExpanded, setContactsExpanded] = useState(false);
  const [contactEmailFilter, setContactEmailFilter] = useState<string | null>(null);

  // Project info editing
  const [editingInfo, setEditingInfo] = useState(false);
  const [infoSettings, setInfoSettings] = useState({
    client_name: '',
    description: '',
    priority: 'tier2',
    monitoring_email: '',
    search_query: '',
    max_emails_per_poll: 100,
    competitor_names: '',
    crm_connector_instance_id: '',
    filter_keywords: '',
    team_members: '',
  });
  const [savingInfo, setSavingInfo] = useState(false);

  // Health/alert settings
  const [healthSettings, setHealthSettings] = useState({
    health_window_days: 7,
    escalation_amber_threshold: 3,
    escalation_red_threshold: 5,
    alert_emails: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);

  // Webhook settings
  const [webhookSettings, setWebhookSettings] = useState({ slack_webhook_url: '', teams_webhook_url: '', orbit_workflow_ids: '' });

  // Email drill-down
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [emailDetail, setEmailDetail] = useState<EmailDetail | null>(null);
  const [loadingEmail, setLoadingEmail] = useState(false);
  const [showReply, setShowReply] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replySent, setReplySent] = useState(false);

  // Action items
  const [actionItems, setActionItems] = useState<{
    id: string; title: string; notes: string | null; status: string; priority: string; due_date: string | null; summary_id: string | null; created_at: string;
  }[]>([]);
  const [showAddAction, setShowAddAction] = useState(false);
  const [newAction, setNewAction] = useState({ title: '', priority: 'medium', due_date: '', notes: '' });
  const [savingAction, setSavingAction] = useState(false);
  const [creatingActionsFromSummary, setCreatingActionsFromSummary] = useState<string | null>(null);

  // Custom signal rules
  const [customRules, setCustomRules] = useState<CustomRule[]>([]);
  const [showAddRule, setShowAddRule] = useState(false);
  const [newRule, setNewRule] = useState({ name: '', signal_type: 'escalation', keywords: '', regex: '', confidence: 0.8 });
  const [savingRule, setSavingRule] = useState(false);
  const [showBuiltinRef, setShowBuiltinRef] = useState(false);
  const [showScoreCalc, setShowScoreCalc] = useState(false);
  const [showSignalPipeline, setShowSignalPipeline] = useState(false);

  // SLA rules
  const [slaRules, setSlaRules] = useState<SlaRule[]>([]);
  const [showAddSlaRule, setShowAddSlaRule] = useState(false);
  const [newSlaRule, setNewSlaRule] = useState({ name: '', window_hours: 24, applies_to: 'all', alert_email: '' });
  const [savingSlaRule, setSavingSlaRule] = useState(false);

  // Digest toggle
  const [digestEnabled, setDigestEnabled] = useState(true);
  const [togglingDigest, setTogglingDigest] = useState(false);

  // Email search + load more
  const [emailSearch, setEmailSearch] = useState('');
  const [emailOffset, setEmailOffset] = useState(0);
  const [hasMoreEmails, setHasMoreEmails] = useState(false);

  // Signal quality feedback stats
  const [feedbackStats, setFeedbackStats] = useState<{ stats: Record<string, number>; total: number; accuracy: number | null } | null>(null);

  // Bulk signal feedback
  const [selectedSignalIds, setSelectedSignalIds] = useState<Set<string>>(new Set());
  const [expandedSignalIds, setExpandedSignalIds] = useState<Set<string>>(new Set());
  const [fullEmailSignal, setFullEmailSignal] = useState<SignalItem | null>(null);
  const [bulkFeedbackLoading, setBulkFeedbackLoading] = useState(false);
  const handleBulkFeedback = async (feedback: string) => {
    if (selectedSignalIds.size === 0) return;
    setBulkFeedbackLoading(true);
    try {
      await api.patch(`/v1/pulse/projects/${id}/signals/bulk-feedback`, {
        signal_ids: Array.from(selectedSignalIds),
        feedback,
      });
      setSelectedSignalIds(new Set());
      fetchData();
    } catch { /* ignore */ } finally {
      setBulkFeedbackLoading(false);
    }
  };
  const [loadingMoreEmails, setLoadingMoreEmails] = useState(false);

  // AI Chat panel
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const stored = localStorage.getItem(`pulse_chat_${id}`);
      return stored ? (JSON.parse(stored) as ChatMessage[]) : [];
    } catch { return []; }
  });
  const [chatQuery, setChatQuery] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatStreaming, setChatStreaming] = useState(false);
  const [chatIndexing, setChatIndexing] = useState(false);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  // Persist chat messages to localStorage keyed by project
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try { localStorage.setItem(`pulse_chat_${id}`, JSON.stringify(chatMessages.slice(-50))); } catch {}
  }, [chatMessages, id]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (chatOpen) chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages, chatOpen]);
  const [chatIndexed, setChatIndexed] = useState(false);

  // CRM push
  const [crmPushing, setCrmPushing] = useState<string | null>(null);
  const [crmConnectorId, setCrmConnectorId] = useState('');

  const fetchData = async () => {
    if (!id) return;
    try {
      const [projRes, emailsRes, signalsRes, summariesRes, trendRes, signalTrendRes, riskRes, healthRes, logRes, rulesRes, contactsRes, actionsRes, slaRulesRes, feedbackStatsRes] = await Promise.all([
        api.get(`/v1/pulse/projects/${id}`),
        api.get(`/v1/pulse/projects/${id}/emails?limit=50&offset=0`),
        api.get(`/v1/pulse/projects/${id}/signals`),
        api.get(`/v1/pulse/projects/${id}/summaries?limit=5`),
        api.get(`/v1/pulse/projects/${id}/sentiment-trend?days=30`),
        api.get(`/v1/pulse/projects/${id}/signal-trend?days=30`),
        api.get(`/v1/pulse/projects/${id}/risk-keywords`),
        api.get(`/v1/pulse/projects/${id}/health`),
        api.get(`/v1/pulse/projects/${id}/ingest-log?limit=10`),
        api.get(`/v1/pulse/projects/${id}/rules`),
        api.get(`/v1/pulse/projects/${id}/contacts`),
        api.get(`/v1/pulse/projects/${id}/actions`),
        api.get(`/v1/pulse/projects/${id}/sla-rules`),
        api.get(`/v1/pulse/projects/${id}/signals/feedback-stats`),
      ]);
      if (!projRes.ok) { setProject(null); return; }
      const projData = await projRes.json();
      const emailsData = await emailsRes.json();
      const signalsData = signalsRes.ok ? await signalsRes.json() : null;
      setProject(projData);
      const cfg = projData.config ?? {};
      setInfoSettings({
        client_name: cfg.client_name ?? '',
        description: cfg.description ?? '',
        priority: cfg.priority ?? 'tier2',
        monitoring_email: cfg.monitoring_email ?? '',
        search_query: cfg.search_query ?? '',
        max_emails_per_poll: cfg.max_emails_per_poll ?? 100,
        competitor_names: Array.isArray(cfg.competitor_names) ? cfg.competitor_names.join(', ') : (cfg.competitor_names ?? ''),
        crm_connector_instance_id: cfg.crm_connector_instance_id ?? '',
        filter_keywords: Array.isArray(cfg.filter_keywords) ? cfg.filter_keywords.join(', ') : (cfg.filter_keywords ?? ''),
        team_members: Array.isArray(cfg.team_members) ? cfg.team_members.join(', ') : (cfg.team_members ?? ''),
      });
      setHealthSettings({
        health_window_days: cfg.health_window_days ?? 7,
        escalation_amber_threshold: cfg.escalation_amber_threshold ?? 3,
        escalation_red_threshold: cfg.escalation_red_threshold ?? 5,
        alert_emails: cfg.alert_emails ?? '',
      });
      setWebhookSettings({
        slack_webhook_url: cfg.slack_webhook_url ?? '',
        teams_webhook_url: cfg.teams_webhook_url ?? '',
        orbit_workflow_ids: cfg.orbit_workflow_ids ?? '',
      });
      const fetchedEmails = emailsData.emails ?? [];
      setEmails(fetchedEmails);
      setEmailOffset(fetchedEmails.length);
      setHasMoreEmails(fetchedEmails.length >= 50);
      setSignals(signalsData);
      const sumData = summariesRes.ok ? await summariesRes.json() : null;
      setSummaries(sumData?.summaries ?? []);
      const trendData = trendRes.ok ? await trendRes.json() : null;
      setSentimentTrend(trendData?.data ?? []);
      const sigTrendData = signalTrendRes.ok ? await signalTrendRes.json() : null;
      setSignalTrend(sigTrendData?.data ?? []);
      const contactsData = contactsRes.ok ? await contactsRes.json() : null;
      setContacts(contactsData?.contacts ?? []);
      const actionsData = actionsRes.ok ? await actionsRes.json() : null;
      setActionItems(actionsData?.actions ?? []);
      const riskData = riskRes.ok ? await riskRes.json() : null;
      setRiskKeywords(riskData?.keywords ?? []);
      const healthData = healthRes.ok ? await healthRes.json() : null;
      setHealthHistory((healthData?.history ?? []).reverse());
      const logData = logRes.ok ? await logRes.json() : null;
      setIngestLog(logData?.log ?? []);
      const rulesData = rulesRes.ok ? await rulesRes.json() : null;
      setCustomRules(rulesData?.rules ?? []);
      const slaData = slaRulesRes.ok ? await slaRulesRes.json() : null;
      setSlaRules(slaData?.rules ?? []);
      const fbData = feedbackStatsRes.ok ? await feedbackStatsRes.json() : null;
      setFeedbackStats(fbData ?? null);
      // Digest status comes from project config
      if (projData) {
        const digestVal = (projData as Record<string, unknown>).digest_enabled;
        setDigestEnabled(digestVal !== 0 && digestVal !== false);
        const cfg2 = projData.config ?? {};
        setCrmConnectorId(cfg2.crm_connector_instance_id ?? '');
      }
    } catch (e) {
      console.error('Fetch failed:', e);
      setProject(null);
      setEmails([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!api.isReady || !id) return;
    setLoading(true);
    fetchData();
  }, [api.isReady, id]);

  const handleSaveInfo = async () => {
    setSavingInfo(true);
    try {
      await api.patch(`/v1/pulse/projects/${id}`, {
        config: {
          ...(project?.config ?? {}),
          client_name: infoSettings.client_name.trim() || undefined,
          description: infoSettings.description.trim() || undefined,
          priority: infoSettings.priority || undefined,
          monitoring_email: infoSettings.monitoring_email.trim() || undefined,
          search_query: infoSettings.search_query.trim() || undefined,
          max_emails_per_poll: infoSettings.max_emails_per_poll || 100,
          competitor_names: infoSettings.competitor_names
            ? infoSettings.competitor_names.split(',').map((s) => s.trim()).filter(Boolean)
            : undefined,
          crm_connector_instance_id: (infoSettings as Record<string, unknown>).crm_connector_instance_id || undefined,
          filter_keywords: infoSettings.filter_keywords
            ? infoSettings.filter_keywords.split(',').map((s) => s.trim()).filter(Boolean)
            : undefined,
          team_members: infoSettings.team_members
            ? infoSettings.team_members.split(',').map((s) => s.trim()).filter(Boolean)
            : undefined,
        },
      });
      setEditingInfo(false);
      fetchData();
      toast.success('Project info saved');
    } catch (e) {
      toast.error((e as Error).message || 'Failed to save project info');
    } finally {
      setSavingInfo(false);
    }
  };

  const handleRecomputeHealth = async () => {
    setRecomputing(true);
    const tid = toast.loading('Computing health score…');
    try {
      await api.post(`/v1/pulse/projects/${id}/health/recompute`);
      fetchData();
      toast.success('Health score updated', { id: tid });
    } catch (e) {
      toast.error((e as Error).message || 'Health recompute failed', { id: tid });
    } finally {
      setRecomputing(false);
    }
  };

  const handleGenerateSummary = async () => {
    setGeneratingSummary(true);
    const tid = toast.loading('Generating executive summary…');
    try {
      await api.post(`/v1/pulse/projects/${id}/summaries/generate`, { periodDays: 7 });
      fetchData();
      toast.success('Summary generated', { id: tid });
    } catch (e) {
      toast.error((e as Error).message || 'Summary failed — ensure AI service is running', { id: tid });
    } finally {
      setGeneratingSummary(false);
    }
  };

  const [exportingCsv, setExportingCsv] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const handleExport = async (format: 'csv' | 'pdf') => {
    if (format === 'csv') setExportingCsv(true);
    else setExportingPdf(true);
    const tid = toast.loading(`Exporting ${format.toUpperCase()}…`);
    try {
      const res = await api.apiFetch?.(`/v1/pulse/projects/${id}/export?format=${format}`, { returnRawResponse: true });
      if (!res?.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pulse-${project?.name?.replace(/[^a-zA-Z0-9]/g, '-') || 'export'}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`${format.toUpperCase()} downloaded`, { id: tid });
    } catch (e) {
      toast.error((e as Error).message || 'Export failed', { id: tid });
    } finally {
      if (format === 'csv') setExportingCsv(false);
      else setExportingPdf(false);
    }
  };

  const handleSaveHealthSettings = async () => {
    const slackUrl = webhookSettings.slack_webhook_url.trim();
    const teamsUrl = webhookSettings.teams_webhook_url.trim();
    const urlPattern = /^https?:\/\/.+/i;
    if (slackUrl && !urlPattern.test(slackUrl)) {
      toast.error('Slack webhook URL must start with https://');
      return;
    }
    if (teamsUrl && !urlPattern.test(teamsUrl)) {
      toast.error('Teams webhook URL must start with https://');
      return;
    }

    setSavingSettings(true);
    try {
      await api.patch(`/v1/pulse/projects/${id}`, {
        config: {
          ...(project?.config ?? {}),
          health_window_days: healthSettings.health_window_days,
          escalation_amber_threshold: healthSettings.escalation_amber_threshold,
          escalation_red_threshold: healthSettings.escalation_red_threshold,
          alert_emails: healthSettings.alert_emails.trim() || undefined,
          slack_webhook_url: slackUrl || undefined,
          teams_webhook_url: teamsUrl || undefined,
          orbit_workflow_ids: webhookSettings.orbit_workflow_ids.trim() || undefined,
        },
      });
      await api.post(`/v1/pulse/projects/${id}/health/recompute`);
      fetchData();
      toast.success('Health settings saved and score recomputed');
    } catch (e) {
      toast.error((e as Error).message || 'Failed to save settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!project) return;
    const newStatus = project.status === 'active' ? 'paused' : 'active';
    setTogglingStatus(true);
    const tid = toast.loading(newStatus === 'paused' ? 'Pausing project…' : 'Resuming project…');
    try {
      await api.patch(`/v1/pulse/projects/${id}`, { status: newStatus });
      fetchData();
      toast.success(newStatus === 'paused' ? 'Project paused' : 'Project resumed', { id: tid });
    } catch (e) {
      toast.error((e as Error).message || 'Failed to update status', { id: tid });
    } finally {
      setTogglingStatus(false);
    }
  };

  const [resettingEmails, setResettingEmails] = useState(false);
  const handleResetAndReingest = async () => {
    setResettingEmails(true);
    const tid = toast.loading('Clearing all email data…');
    try {
      await api.post(`/v1/pulse/projects/${id}/reset-emails`);
      toast.loading('Email data cleared. Ingesting fresh with new filters…', { id: tid });
      const res = await api.post(`/v1/pulse/projects/${id}/ingest`, { sync: true });
      const data = await res.json().catch(() => ({})) as { error?: string; result?: { newCount?: number; skippedCount?: number; error?: string } };
      if (!res.ok || data.error) throw new Error(data.error || `Ingestion failed (${res.status})`);
      if (data.result?.error) throw new Error(data.result.error);
      fetchData();
      const newCount = data.result?.newCount ?? 0;
      const skipped = data.result?.skippedCount ?? 0;
      toast.success(
        `Reset complete — ingested ${newCount} email(s) matching your filters (${skipped} skipped)`,
        { id: tid }
      );
    } catch (e) {
      toast.error((e as Error).message || 'Reset & re-ingest failed', { id: tid });
    } finally {
      setResettingEmails(false);
    }
  };

  const handleIngest = async () => {
    setIngesting(true);
    const tid = toast.loading('Ingesting emails from mailbox…');
    try {
      const res = await api.post(`/v1/pulse/projects/${id}/ingest`, { sync: true });
      const data = await res.json().catch(() => ({})) as { error?: string; result?: { newCount?: number; skippedCount?: number; error?: string } };
      if (!res.ok || data.error) {
        throw new Error(data.error || `Ingestion failed (${res.status})`);
      }
      // Surface any connector-level error even when HTTP 200
      if (data.result?.error) {
        throw new Error(data.result.error);
      }
      fetchData();
      const newCount = data.result?.newCount ?? 0;
      const skipped = data.result?.skippedCount ?? 0;
      toast.success(`Ingested ${newCount} new email(s), ${skipped} skipped`, { id: tid });
    } catch (e) {
      toast.error((e as Error).message || 'Ingestion failed', { id: tid });
    } finally {
      setIngesting(false);
    }
  };

  const handleReextract = async () => {
    setReextracting(true);
    setReextractResult(null);
    const tid = toast.loading('Re-running AI signal analysis on all emails… this may take a moment');
    try {
      const res = await api.post(`/v1/pulse/projects/${id}/signals/reextract?force=true`);
      const data = await res.json() as { processed?: number; failed?: number; message?: string };
      setReextractResult(data as { processed: number; failed: number; message: string });
      fetchData();
      if ((data.failed ?? 0) > 0) {
        toast.warning(`AI re-analysis complete: ${data.processed ?? 0} processed, ${data.failed} failed`, { id: tid });
      } else {
        toast.success(`AI re-analysis complete — LLM signals extracted for ${data.processed ?? 0} email(s)`, { id: tid });
      }
    } catch (e) {
      toast.error((e as Error).message || 'Signal re-extraction failed', { id: tid });
    } finally {
      setReextracting(false);
    }
  };

  const handleOpenEmail = async (emailId: string) => {
    setSelectedEmailId(emailId);
    setEmailDetail(null);
    setLoadingEmail(true);
    try {
      const res = await api.get(`/v1/pulse/projects/${id}/emails/${emailId}`);
      const data = await res.json();
      setEmailDetail(data);
    } catch (e) {
      console.error('Failed to load email detail:', e);
    } finally {
      setLoadingEmail(false);
    }
  };

  const handleCloseEmail = () => {
    setSelectedEmailId(null);
    setEmailDetail(null);
    setShowReply(false);
    setReplyBody('');
    setReplySent(false);
  };

  const handleSendReply = async () => {
    if (!replyBody.trim() || !selectedEmailId) return;
    setSendingReply(true);
    try {
      const res = await api.post(`/v1/pulse/projects/${id}/emails/${selectedEmailId}/reply`, { body: replyBody.trim() });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Send failed');
      }
      setReplySent(true);
      setShowReply(false);
      setReplyBody('');
    } catch (e) {
      toast.error((e as Error).message || 'Failed to send reply');
    } finally {
      setSendingReply(false);
    }
  };

  const handleAddRule = async () => {
    if (!newRule.name.trim()) return;
    setSavingRule(true);
    try {
      const keywords = newRule.keywords.split(',').map((k) => k.trim()).filter(Boolean);
      await api.post(`/v1/pulse/projects/${id}/rules`, {
        name: newRule.name.trim(),
        signal_type: newRule.signal_type,
        keywords,
        regex: newRule.regex.trim() || undefined,
        confidence: newRule.confidence,
      });
      setNewRule({ name: '', signal_type: 'escalation', keywords: '', regex: '', confidence: 0.8 });
      setShowAddRule(false);
      fetchData();
      toast.success('Custom rule added');
    } catch (e) {
      toast.error((e as Error).message || 'Failed to add rule');
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRule = async (ruleId: string, active: boolean) => {
    try {
      await api.patch(`/v1/pulse/projects/${id}/rules/${ruleId}`, { active: !active });
      fetchData();
    } catch (e) {
      console.error('Failed to toggle rule:', e);
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    if (!confirm('Delete this custom rule?')) return;
    try {
      await api.delete(`/v1/pulse/projects/${id}/rules/${ruleId}`);
      fetchData();
    } catch (e) {
      console.error('Failed to delete rule:', e);
    }
  };

  // ── SLA rules handlers ──────────────────────────────────────────────────────
  const handleAddSlaRule = async () => {
    if (!newSlaRule.name.trim()) return;
    setSavingSlaRule(true);
    try {
      await api.post(`/v1/pulse/projects/${id}/sla-rules`, {
        name: newSlaRule.name.trim(),
        window_hours: newSlaRule.window_hours,
        applies_to: newSlaRule.applies_to,
        alert_email: newSlaRule.alert_email.trim() || undefined,
      });
      setNewSlaRule({ name: '', window_hours: 24, applies_to: 'all', alert_email: '' });
      setShowAddSlaRule(false);
      fetchData();
      toast.success('SLA rule added');
    } catch (e) {
      toast.error((e as Error).message || 'Failed to add SLA rule');
    } finally {
      setSavingSlaRule(false);
    }
  };

  const handleToggleSlaRule = async (ruleId: string, active: boolean) => {
    try {
      await api.patch(`/v1/pulse/projects/${id}/sla-rules/${ruleId}`, { active: !active });
      fetchData();
    } catch {}
  };

  const handleDeleteSlaRule = async (ruleId: string) => {
    if (!confirm('Delete this SLA rule?')) return;
    try {
      await api.delete(`/v1/pulse/projects/${id}/sla-rules/${ruleId}`);
      fetchData();
    } catch {}
  };

  // ── Digest toggle ────────────────────────────────────────────────────────────
  const handleToggleDigest = async () => {
    setTogglingDigest(true);
    try {
      await api.patch(`/v1/pulse/projects/${id}/digest`, { enabled: !digestEnabled });
      setDigestEnabled((v) => !v);
      toast.success(digestEnabled ? 'Digest disabled' : 'Digest enabled');
    } catch (e) {
      toast.error((e as Error).message || 'Failed to update digest setting');
    } finally {
      setTogglingDigest(false);
    }
  };

  // ── Load more emails ─────────────────────────────────────────────────────────
  const handleLoadMoreEmails = async () => {
    setLoadingMoreEmails(true);
    try {
      const res = await api.get(`/v1/pulse/projects/${id}/emails?limit=50&offset=${emailOffset}`);
      const data = await res.json();
      const newEmails = data.emails ?? [];
      setEmails((prev) => [...prev, ...newEmails]);
      setEmailOffset((o) => o + newEmails.length);
      setHasMoreEmails(newEmails.length >= 50);
    } catch {}
    finally { setLoadingMoreEmails(false); }
  };

  // ── AI Chat ──────────────────────────────────────────────────────────────────
  const handleIndexEmails = async () => {
    setChatIndexing(true);
    try {
      const res = await api.post(`/v1/pulse/projects/${id}/index`);
      const data = await res.json();
      setChatIndexed(true);
      toast.success(`Indexed ${data.indexed ?? 0} email(s) for AI chat`);
    } catch (e) {
      toast.error((e as Error).message || 'Indexing failed — AI service may be offline');
    } finally {
      setChatIndexing(false);
    }
  };

  const handleSendChat = async () => {
    const q = chatQuery.trim();
    if (!q || chatLoading) return;
    setChatQuery('');
    // Add user message + empty assistant placeholder
    setChatMessages((prev) => [...prev, { role: 'user', content: q }, { role: 'assistant', content: '' }]);
    setChatLoading(true);
    setChatStreaming(true);
    const abortCtrl = new AbortController();
    try {
      const stream = api.apiStream(`/v1/pulse/projects/${id}/chat/stream`, {
        method: 'POST',
        body: JSON.stringify({ query: q, history: chatMessages.slice(-6) }),
        signal: abortCtrl.signal,
      });
      // Typewriter: animate each character at ~20ms/char (≈ 50 chars/sec, natural Claude speed)
      const typeChar = (char: string) =>
        new Promise<void>((resolve) => {
          setChatMessages((prev) => {
            const msgs = [...prev];
            msgs[msgs.length - 1] = {
              role: 'assistant',
              content: msgs[msgs.length - 1].content + char,
            };
            return msgs;
          });
          setTimeout(resolve, 20);
        });

      for await (const chunk of stream) {
        if (chunk.error) throw new Error(chunk.error);
        if (chunk.delta) {
          for (const char of chunk.delta as string) {
            if (abortCtrl.signal.aborted) break;
            await typeChar(char);
          }
        }
      }
    } catch (e) {
      setChatMessages((prev) => {
        const msgs = [...prev];
        const last = msgs[msgs.length - 1];
        if (last?.role === 'assistant' && last.content === '') {
          msgs[msgs.length - 1] = { role: 'assistant', content: `⚠ ${(e as Error).message}` };
        } else {
          msgs.push({ role: 'assistant', content: `⚠ ${(e as Error).message}` });
        }
        return msgs;
      });
    } finally {
      setChatLoading(false);
      setChatStreaming(false);
      abortCtrl.abort();
    }
  };

  // ── CRM Push ─────────────────────────────────────────────────────────────────
  const handlePushToCrm = async (signalId: string) => {
    const connId = crmConnectorId.trim();
    if (!connId) {
      toast.error('No CRM connector configured. Add a Salesforce connector instance ID in Project Info → CRM Connector.');
      return;
    }
    setCrmPushing(signalId);
    const tid = toast.loading('Pushing signal to Salesforce…');
    try {
      const res = await api.post(`/v1/pulse/projects/${id}/signals/${signalId}/push-to-crm`, {
        crmConnectorInstanceId: connId,
      });
      const data = await res.json() as { pushed?: boolean; error?: string };
      if (!data.pushed) throw new Error(data.error || 'Push failed');
      toast.success('Signal pushed to Salesforce as a Task', { id: tid });
    } catch (e) {
      toast.error((e as Error).message || 'CRM push failed', { id: tid });
    } finally {
      setCrmPushing(null);
    }
  };

  const handleAddAction = async () => {
    if (!newAction.title.trim()) return;
    setSavingAction(true);
    try {
      await api.post(`/v1/pulse/projects/${id}/actions`, {
        title: newAction.title.trim(),
        priority: newAction.priority,
        due_date: newAction.due_date || null,
        notes: newAction.notes.trim() || null,
      });
      setNewAction({ title: '', priority: 'medium', due_date: '', notes: '' });
      setShowAddAction(false);
      fetchData();
      toast.success('Action item added');
    } catch (e) {
      toast.error((e as Error).message || 'Failed to add action');
    } finally {
      setSavingAction(false);
    }
  };

  const handleUpdateActionStatus = async (actionId: string, status: string) => {
    try {
      await api.patch(`/v1/pulse/projects/${id}/actions/${actionId}`, { status });
      fetchData();
    } catch {}
  };

  const handleDeleteAction = async (actionId: string) => {
    try {
      await api.delete(`/v1/pulse/projects/${id}/actions/${actionId}`);
      fetchData();
    } catch {}
  };

  const handleCreateActionsFromSummary = async (summaryId: string) => {
    setCreatingActionsFromSummary(summaryId);
    try {
      const res = await api.post(`/v1/pulse/projects/${id}/actions/from-summary/${summaryId}`);
      const data = await res.json();
      toast.success(data.message || 'Action items created from summary');
      fetchData();
    } catch (e) {
      toast.error((e as Error).message || 'Failed to create actions');
    } finally {
      setCreatingActionsFromSummary(null);
    }
  };

  const formatDate = (s?: string) => {
    if (!s) return '—';
    try { return new Date(s).toLocaleString(); } catch { return s; }
  };

  const formatDuration = (start?: string, end?: string) => {
    if (!start || !end) return null;
    const ms = new Date(end).getTime() - new Date(start).getTime();
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-6 p-6 max-w-5xl mx-auto">
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex flex-col gap-6 p-6 max-w-5xl mx-auto">
        <p className="text-muted-foreground">Project not found.</p>
        <Link href="/pulse">
          <Button variant="outline"><ArrowLeft className="h-4 w-4 mr-2" />Back to Pulse</Button>
        </Link>
      </div>
    );
  }

  const isPaused = project.status === 'paused';
  const emailCount = project.stats?.emailCount ?? 0;
  const totalSignals = Object.values(project.stats?.signals ?? {}).reduce((a, b) => a + b, 0);
  const hasData = emailCount > 0;
  const hasSignals = totalSignals > 0;
  const priority = project.config?.priority ?? 'tier2';
  const priorityInfo = PRIORITY_LABELS[priority] ?? PRIORITY_LABELS.tier2;

  return (
    <div className="flex flex-col gap-6 p-6 max-w-5xl mx-auto">

      {/* ── Header ── */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <Link href="/pulse">
            <Button variant="ghost" size="icon"><ArrowLeft className="h-4 w-4" /></Button>
          </Link>
          <div>
            <h1 className="text-xl font-semibold flex items-center gap-2">
              {project.name}
              {isPaused && <Badge variant="outline" className="text-xs text-amber-600 border-amber-400">Paused</Badge>}
              <Badge variant="outline" className={`text-xs ${priorityInfo.color}`}>{priorityInfo.label}</Badge>
            </h1>
            {project.config?.client_name && (
              <p className="text-sm text-muted-foreground flex items-center gap-1">
                <Building2 className="h-3.5 w-3.5" />{project.config.client_name}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleToggleStatus} disabled={togglingStatus}>
            {togglingStatus ? <Loader2 className="h-4 w-4 animate-spin" /> : isPaused ? <><Play className="h-4 w-4 mr-1" />Resume</> : <><Pause className="h-4 w-4 mr-1" />Pause</>}
          </Button>
          <Link href={`/pulse/projects/${id}/dashboards`}>
            <Button variant="outline" size="sm"><LayoutDashboard className="h-4 w-4 mr-1" />Dashboards</Button>
          </Link>
        </div>
      </div>

      {/* ── Status Tiles ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium mb-2">Connection</p>
          <p className="text-sm font-semibold capitalize">{project.connectorId || 'Not set'}</p>
          <span className={`inline-flex items-center mt-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${project.connectorId ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400' : 'bg-muted text-muted-foreground'}`}>
            {project.connectorId ? 'Connected' : 'Not connected'}
          </span>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium mb-2">Emails</p>
          <p className="text-2xl font-bold">{emailCount}</p>
          <span className={`inline-flex items-center mt-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${hasData ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400' : 'bg-muted text-muted-foreground'}`}>
            {hasData ? 'Ingested' : 'No emails yet'}
          </span>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium mb-2">Signals</p>
          <p className="text-2xl font-bold">{totalSignals}</p>
          <span className={`inline-flex items-center mt-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${hasSignals ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400' : 'bg-muted text-muted-foreground'}`}>
            {hasSignals ? 'Extracted' : 'Not extracted'}
          </span>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium mb-2">Last Sync</p>
          <p className="text-sm font-semibold">{project.lastIngestedAt ? new Date(project.lastIngestedAt).toLocaleDateString() : '—'}</p>
          <p className="text-xs text-muted-foreground mt-1">{project.lastIngestedAt ? new Date(project.lastIngestedAt).toLocaleTimeString() : 'Never synced'}</p>
        </div>
      </div>

      {/* Re-extract result banner */}
      {reextractResult && (
        <div className={`rounded-lg border px-4 py-3 text-sm flex items-start gap-3 ${reextractResult.failed > 0 ? 'bg-amber-50 border-amber-200 dark:bg-amber-950/30 dark:border-amber-800' : 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800'}`}>
          <CheckCircle2 className="h-4 w-4 mt-0.5 flex-shrink-0 text-emerald-600" />
          <div className="flex-1">
            <p className="font-medium">{reextractResult.message}</p>
            {reextractResult.failed > 0 && (
              <p className="text-xs text-muted-foreground mt-0.5">{reextractResult.failed} emails failed extraction.</p>
            )}
          </div>
          <button onClick={() => setReextractResult(null)} className="text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* ── Step 1: Configure Project ── */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500 text-white">Step 1</span>
                Configure Project Settings
              </CardTitle>
              <CardDescription className="mt-1">Set up client info, email source, search filters and monitoring preferences. Update anytime.</CardDescription>
            </div>
            {!editingInfo ? (
              <Button variant="ghost" size="sm" onClick={() => setEditingInfo(true)}>
                <Pencil className="h-3.5 w-3.5 mr-1" />Edit
              </Button>
            ) : (
              <div className="flex gap-2">
                <Button size="sm" onClick={handleSaveInfo} disabled={savingInfo}>
                  {savingInfo ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Check className="h-3.5 w-3.5 mr-1" />}
                  Save
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditingInfo(false)}>Cancel</Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {!editingInfo ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-3 text-sm">
              <div>
                <p className="text-xs text-muted-foreground mb-0.5">Client / account</p>
                <p className="font-medium">{project.config?.client_name || <span className="text-muted-foreground italic">Not set</span>}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-0.5">Priority tier</p>
                <Badge variant="outline" className={`text-xs ${priorityInfo.color}`}>{priorityInfo.label}</Badge>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-0.5">Email source</p>
                <p className="font-medium capitalize">{project.connectorId || '—'}</p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-xs text-muted-foreground mb-0.5 flex items-center gap-1"><Search className="h-3 w-3" />Search / filter query</p>
                <code className="text-xs bg-muted px-2 py-1 rounded block font-mono break-all">
                  {project.config?.search_query || (project.connectorId === 'gmail' ? 'is:inbox' : '(all mail)')}
                </code>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-0.5">Max emails per poll</p>
                <p className="font-medium">{project.config?.max_emails_per_poll ?? 100}</p>
              </div>
              {project.config?.monitoring_email && (
                <div className="sm:col-span-2">
                  <p className="text-xs text-muted-foreground mb-0.5">Monitoring contact</p>
                  <p className="font-medium">{project.config.monitoring_email}</p>
                </div>
              )}
              {project.config?.description && (
                <div className="sm:col-span-3">
                  <p className="text-xs text-muted-foreground mb-0.5">Description</p>
                  <p>{project.config.description}</p>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Label>Client / account name</Label>
                  <Input
                    placeholder="e.g. Acme Corp"
                    value={infoSettings.client_name}
                    onChange={(e) => setInfoSettings((s) => ({ ...s, client_name: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Priority tier</Label>
                  <div className="flex gap-2">
                    {(['tier1', 'tier2', 'tier3'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setInfoSettings((s) => ({ ...s, priority: t }))}
                        className={`flex-1 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors ${infoSettings.priority === t ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-muted border-border'}`}
                      >
                        {t === 'tier1' ? 'Tier 1 — Strategic' : t === 'tier2' ? 'Tier 2 — Growth' : 'Tier 3 — Standard'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="space-y-1">
                <Label>Description</Label>
                <Input
                  placeholder="Brief notes about this monitoring project"
                  value={infoSettings.description}
                  onChange={(e) => setInfoSettings((s) => ({ ...s, description: e.target.value }))}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Label className="flex items-center gap-1"><Search className="h-3.5 w-3.5" />Gmail search query</Label>
                  <Input
                    placeholder={project.connectorId === 'gmail' ? 'is:inbox from:client@example.com' : ''}
                    value={infoSettings.search_query}
                    onChange={(e) => setInfoSettings((s) => ({ ...s, search_query: e.target.value }))}
                  />
                  <p className="text-xs text-muted-foreground">Gmail syntax: from:, subject:, is:inbox, after: etc.</p>
                </div>
                <div className="space-y-1">
                  <Label>Max emails per ingest</Label>
                  <Input
                    type="number"
                    min={20}
                    max={200}
                    value={infoSettings.max_emails_per_poll}
                    onChange={(e) => setInfoSettings((s) => ({ ...s, max_emails_per_poll: Math.max(20, Math.min(200, parseInt(e.target.value) || 100)) }))}
                  />
                  <p className="text-xs text-muted-foreground">20–200 emails per run</p>
                </div>
              </div>
              <div className="space-y-1">
                <Label>Monitoring contact email</Label>
                <Input
                  type="email"
                  placeholder="account.manager@yourcompany.com"
                  value={infoSettings.monitoring_email}
                  onChange={(e) => setInfoSettings((s) => ({ ...s, monitoring_email: e.target.value }))}
                />
                <p className="text-xs text-muted-foreground">Person responsible for this account</p>
              </div>
              <div className="space-y-1">
                <Label className="flex items-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
                  Competitor names to watch (comma-separated)
                </Label>
                <Input
                  placeholder="e.g. Salesforce, HubSpot, Zoho"
                  value={(infoSettings as typeof infoSettings & { competitor_names?: string }).competitor_names ?? ''}
                  onChange={(e) => setInfoSettings((s) => ({ ...s, competitor_names: e.target.value }))}
                />
                <p className="text-xs text-muted-foreground">
                  Any email mentioning these names will generate a &quot;competitor_mention&quot; risk signal.
                </p>
              </div>
              <div className="rounded-lg border border-dashed border-emerald-500/40 bg-emerald-500/5 p-4 space-y-4">
                <p className="text-xs font-semibold text-emerald-400 uppercase tracking-wide">Email Filter — only ingest relevant emails</p>
                <div className="space-y-1">
                  <Label className="flex items-center gap-1">
                    <Search className="h-3.5 w-3.5 text-emerald-500" />
                    Project keywords / topics (comma-separated)
                  </Label>
                  <Input
                    placeholder="e.g. Kia, automotive, Kia Automotive, vehicle fleet"
                    value={infoSettings.filter_keywords}
                    onChange={(e) => setInfoSettings((s) => ({ ...s, filter_keywords: e.target.value }))}
                  />
                  <p className="text-xs text-muted-foreground">
                    Only emails whose subject or body contain at least one of these terms will be ingested.
                  </p>
                </div>
                <div className="space-y-1">
                  <Label className="flex items-center gap-1">
                    <Users className="h-3.5 w-3.5 text-emerald-500" />
                    Team members to track (comma-separated)
                  </Label>
                  <Input
                    placeholder="e.g. Maneet, Manish, Priya"
                    value={infoSettings.team_members}
                    onChange={(e) => setInfoSettings((s) => ({ ...s, team_members: e.target.value }))}
                  />
                  <p className="text-xs text-muted-foreground">
                    Emails from or mentioning these names will always be ingested regardless of topic.
                  </p>
                </div>
              </div>
              <div className="space-y-1">
                <Label className="flex items-center gap-1">
                  <ExternalLink className="h-3.5 w-3.5 text-blue-500" />
                  Salesforce connector instance ID (for CRM push)
                </Label>
                <Input
                  placeholder="e.g. sf-instance-abc123"
                  value={(infoSettings as Record<string, unknown>).crm_connector_instance_id as string ?? ''}
                  onChange={(e) => setInfoSettings((s) => ({ ...s, crm_connector_instance_id: e.target.value }))}
                />
                <p className="text-xs text-muted-foreground">
                  When set, signals can be pushed to Salesforce as Tasks with one click.
                </p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Actions Card (Steps 2–5) ── */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Zap className="h-4 w-4" />
            Actions
          </CardTitle>
          <CardDescription>Run these steps in order to set up monitoring for this account.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-0 divide-y">

          {/* Step 2: Ingest Emails */}
          <div className="py-5 space-y-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500 text-white">Step 2</span>
              <h3 className="font-semibold text-sm">Ingest Emails</h3>
              {hasData && <CheckCircle2 className="h-4 w-4 text-emerald-500" />}
            </div>
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">Email Ingest</p>
              <p className="text-sm text-muted-foreground">
                Pull new emails from your connected mailbox into the local database. Uses the search query and email limit configured in Step 1.
              </p>
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <Button size="sm" onClick={handleIngest} disabled={ingesting || resettingEmails}>
                {ingesting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <RefreshCw className="h-4 w-4 mr-2" />}
                Ingest emails
              </Button>
              {hasData && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleResetAndReingest}
                  disabled={ingesting || resettingEmails}
                  className="border-amber-500/40 text-amber-500 hover:bg-amber-500/10"
                  title="Clears all ingested emails and re-ingests fresh using your configured filters"
                >
                  {resettingEmails ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <RefreshCw className="h-4 w-4 mr-2" />}
                  Reset & Re-ingest
                </Button>
              )}
              {hasData && (
                <span className="text-xs text-muted-foreground">{emailCount} email{emailCount !== 1 ? 's' : ''} in database</span>
              )}
              {!project.connectorId && (
                <span className="inline-flex items-center gap-1 text-xs text-amber-600">
                  <AlertCircle className="h-3.5 w-3.5" />No email connector — <Link href="/settings" className="underline">connect one first</Link>
                </span>
              )}
            </div>
          </div>

          {/* Step 3: Extract Signals */}
          <div className="py-5 space-y-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500 text-white">Step 3</span>
              <h3 className="font-semibold text-sm">Extract Signals</h3>
              {hasSignals && <CheckCircle2 className="h-4 w-4 text-emerald-500" />}
            </div>
            <div className="space-y-3">
              {/* 3-layer pipeline */}
              <div className="space-y-2">
                <button
                  onClick={() => setShowSignalPipeline((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-500 hover:text-emerald-400 underline underline-offset-2 transition-colors"
                >
                  {showSignalPipeline ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  {showSignalPipeline ? 'Hide signal detection pipeline' : 'How signals are detected — 3 layers'}
                </button>
                {showSignalPipeline && <div className="rounded-md border divide-y text-xs overflow-hidden">
                  {/* Layer 1 */}
                  <div className="flex gap-3 px-3 py-2.5 bg-muted/10">
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-500 text-white text-[10px] font-bold shrink-0 mt-0.5">1</span>
                    <div>
                      <p className="font-semibold text-foreground">Keyword pattern matching <span className="text-muted-foreground font-normal">— always runs, no LLM needed</span></p>
                      <p className="text-muted-foreground mt-0.5">Every email is scanned against 10 built-in rules (see table below). Each match records signal type, subtype, confidence, and a ±80 char snippet. Fast and deterministic.</p>
                    </div>
                  </div>
                  {/* Layer 2 */}
                  <div className="flex gap-3 px-3 py-2.5">
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-blue-500 text-white text-[10px] font-bold shrink-0 mt-0.5">2</span>
                    <div>
                      <p className="font-semibold text-foreground">LLM primary-intent classification <span className="text-muted-foreground font-normal">— runs when LLM is configured</span></p>
                      <p className="text-muted-foreground mt-0.5">After keyword scan, the LLM reads the email and returns one dominant intent: <span className="font-mono">escalation</span>, <span className="font-mono">appreciation</span>, <span className="font-mono">risk</span>, or <span className="font-mono">neutral</span>. This fixes the <span className="font-medium text-foreground">"polite escalation" problem</span> — e.g. an email that escalates a critical blocker and ends with "Thank you" should count as escalation, not appreciation.</p>
                      <div className="mt-1.5 rounded border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/20 px-2 py-1.5 space-y-0.5">
                        <p className="font-medium text-blue-700 dark:text-blue-400">What the LLM decides:</p>
                        <p className="text-muted-foreground">• <span className="font-medium text-foreground">suppress_appreciation = true</span> → any "thank you" in the email is treated as a polite closing, not a positive signal</p>
                        <p className="text-muted-foreground">• If LLM detects escalation but keywords missed it → adds an <span className="font-mono">llm_detected</span> escalation signal (requires ≥ 75% confidence)</p>
                        <p className="text-muted-foreground">• Email section parsing splits each email into greeting / body / closing — appreciation signals found <em>only</em> in the closing are suppressed</p>
                      </div>
                    </div>
                  </div>
                  {/* Layer 3 */}
                  <div className="flex gap-3 px-3 py-2.5 bg-muted/10">
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-500 text-white text-[10px] font-bold shrink-0 mt-0.5">3</span>
                    <div>
                      <p className="font-semibold text-foreground">AI service fallback <span className="text-muted-foreground font-normal">— runs only when keyword scan finds nothing</span></p>
                      <p className="text-muted-foreground mt-0.5">If layers 1 and 2 find zero signals, the Python AI service is called as a last resort. It uses its own NLP model to detect signals that plain keywords may have missed.</p>
                    </div>
                  </div>
                </div>}
              </div>

              {showSignalPipeline && <>
                {/* Signal rules table */}
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Layer 1 — built-in detection rules</p>
                  <div className="rounded-md border overflow-hidden text-xs">
                    <table className="w-full">
                      <thead>
                        <tr className="bg-muted/50 text-muted-foreground">
                          <th className="text-left px-3 py-1.5 font-semibold">Signal</th>
                          <th className="text-left px-3 py-1.5 font-semibold">Subtype</th>
                          <th className="text-left px-3 py-1.5 font-semibold">Keywords that trigger it</th>
                          <th className="text-right px-3 py-1.5 font-semibold">Confidence</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {[
                          { type: 'escalation', sub: 'urgent',          keywords: 'urgent, asap, critical, immediate, pressing',              conf: '90%', color: 'text-red-600' },
                          { type: 'escalation', sub: 'delay',           keywords: 'delayed, behind schedule, slipping, delay, late',           conf: '85%', color: 'text-red-600' },
                          { type: 'escalation', sub: 'blocked',         keywords: 'blocked, dependency, waiting on, stuck, impasse',           conf: '90%', color: 'text-red-600' },
                          { type: 'escalation', sub: 'issue',           keywords: 'issue, problem, concern, incident, outage',                 conf: '85%', color: 'text-red-600' },
                          { type: 'escalation', sub: 'missed_deadline', keywords: 'missed deadline, overdue, deadline passed, failed to deliver', conf: '90%', color: 'text-red-600' },
                          { type: 'appreciation', sub: 'thank',         keywords: 'thank you, thanks, appreciate, grateful, thank',            conf: '95%', color: 'text-emerald-600' },
                          { type: 'appreciation', sub: 'positive',      keywords: 'great job, excellent, well done, outstanding, fantastic',   conf: '90%', color: 'text-emerald-600' },
                          { type: 'risk',       sub: 'budget',          keywords: 'budget overrun, cost overrun, over budget, budget concern', conf: '90%', color: 'text-amber-600' },
                          { type: 'risk',       sub: 'change_request',  keywords: 'change request, scope change, scope creep, additional scope', conf: '85%', color: 'text-amber-600' },
                          { type: 'risk',       sub: 'resource',        keywords: 'resource shortage, staffing, understaffed, capacity issue', conf: '85%', color: 'text-amber-600' },
                        ].map(({ type, sub, keywords, conf, color }) => (
                          <tr key={`${type}-${sub}`} className="hover:bg-muted/30">
                            <td className={`px-3 py-1.5 font-semibold capitalize ${color}`}>{type}</td>
                            <td className="px-3 py-1.5 font-mono text-muted-foreground">{sub}</td>
                            <td className="px-3 py-1.5 text-muted-foreground">{keywords}</td>
                            <td className="px-3 py-1.5 text-right font-medium">{conf}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Sentiment explanation */}
                <div className="rounded-md border bg-blue-50/50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800 px-3 py-2.5 text-xs space-y-1">
                  <p className="font-semibold text-blue-700 dark:text-blue-400">Sentiment Analysis — how it works</p>
                  <p className="text-muted-foreground">Each email body is scored by counting positive vs negative words, then normalising to a −1.0 → +1.0 scale.</p>
                  <div className="grid grid-cols-2 gap-2 mt-1.5">
                    <div>
                      <p className="font-medium text-emerald-700 dark:text-emerald-400 mb-0.5">Positive words (+1 each)</p>
                      <p className="text-muted-foreground font-mono text-[11px]">great, excellent, thanks, thank, appreciate, success, happy, good, positive, resolve, fixed</p>
                    </div>
                    <div>
                      <p className="font-medium text-red-600 dark:text-red-400 mb-0.5">Negative words (−1 each)</p>
                      <p className="text-muted-foreground font-mono text-[11px]">bad, failed, urgent, critical, blocked, delayed, issue, problem, concern, worried, unhappy, disappoint</p>
                    </div>
                  </div>
                  <p className="text-muted-foreground pt-1">Score &gt; 0.15 = <span className="font-semibold text-emerald-600">Positive</span> · Score &lt; −0.15 = <span className="font-semibold text-red-500">Negative</span> · Otherwise = <span className="font-semibold">Neutral</span></p>
                </div>

                {/* Configurability note */}
                <div className="rounded-md border bg-muted/40 px-3 py-2.5 text-xs space-y-1">
                  <p className="font-semibold">Is this configurable?</p>
                  <ul className="text-muted-foreground space-y-0.5 list-disc list-inside">
                    <li><span className="font-medium text-foreground">LLM layer</span> — enabled automatically when you configure an LLM provider in <span className="font-mono">LLM Connector</span>; uses your model for intent classification</li>
                    <li><span className="font-medium text-foreground">Custom rules</span> — add your own keywords or regex patterns in <span className="font-mono">Health Thresholds → Custom Rules</span> below</li>
                    <li><span className="font-medium text-foreground">Competitor names</span> — set in Project Settings; any mention is auto-flagged as <span className="font-mono">risk:competitor_mention</span></li>
                    <li><span className="font-medium text-foreground">Keyword window</span> — matches are case-insensitive and capture ±80 characters around the match as a snippet</li>
                  </ul>
                </div>
              </>}
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <Button variant="outline" size="sm" onClick={handleReextract} disabled={reextracting || !hasData} title="Clears existing signals and re-runs full AI + LLM analysis on all emails">
                {reextracting ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Cpu className="h-4 w-4 mr-1" />}
                {reextracting ? 'Running AI analysis…' : 'Re-run AI Signal Analysis'}
              </Button>
              {hasSignals && (
                <span className="text-xs text-muted-foreground">{totalSignals} signal{totalSignals !== 1 ? 's' : ''} detected</span>
              )}
              {!hasData && (
                <span className="text-xs text-muted-foreground italic">Ingest emails first (Step 2)</span>
              )}
            </div>
          </div>

          {/* Step 4: Compute Health Score */}
          <div className="py-5 space-y-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500 text-white">Step 4</span>
              <h3 className="font-semibold text-sm">Compute Health Score</h3>
              {project.health && <CheckCircle2 className="h-4 w-4 text-emerald-500" />}
            </div>
            <p className="text-sm text-muted-foreground">
              5 signal types are weighted and combined into a risk index. More risk signals = lower score.
            </p>

            <div className="flex items-center gap-3 flex-wrap">
              <Button variant="outline" size="sm" onClick={handleRecomputeHealth} disabled={recomputing || !hasSignals}>
                {recomputing ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Activity className="h-4 w-4 mr-1" />}
                Compute health score
              </Button>
              {!hasSignals && (
                <span className="text-xs text-muted-foreground italic">Extract signals first (Step 3)</span>
              )}
            </div>

            {/* Score badge + breakdown — shown once health data exists */}
            {project.health?.factors && (() => {
              const f = project.health!.factors;
              const escCount  = Math.round(f.escalation   * 5);
              const delCount  = Math.round(f.delay        * 3);
              const budCount  = Math.round(f.budgetRisk   * 2);
              const apprCount = Math.round(f.appreciation * 5);

              const rows = [
                { label: 'Escalation signals', weight: '30%', effect: '↑ risk', dir: 'bad' as const,  status: f.escalation > 0.5 ? 'High' : f.escalation > 0 ? 'Moderate' : 'None', statusColor: f.escalation > 0.5 ? 'text-red-500' : f.escalation > 0 ? 'text-amber-500' : 'text-muted-foreground', count: escCount > 0 ? `${escCount} found` : null },
                { label: 'Sentiment (avg tone)', weight: '25%', effect: '↑ risk if negative', dir: 'bad' as const, status: f.sentiment < -0.5 ? 'Very negative' : f.sentiment < 0 ? 'Slightly negative' : f.sentiment >= 0.3 ? 'Positive' : 'Neutral', statusColor: f.sentiment < -0.3 ? 'text-red-500' : f.sentiment < 0 ? 'text-amber-500' : 'text-emerald-600', count: null },
                { label: 'Delay signals',        weight: '20%', effect: '↑ risk', dir: 'bad' as const,  status: f.delay > 0 ? 'Found' : 'None', statusColor: f.delay > 0 ? 'text-amber-500' : 'text-muted-foreground', count: delCount > 0 ? `${delCount} found` : null },
                { label: 'Budget risk signals',  weight: '15%', effect: '↑ risk', dir: 'bad' as const,  status: f.budgetRisk > 0 ? 'Found' : 'None', statusColor: f.budgetRisk > 0 ? 'text-red-500' : 'text-muted-foreground', count: budCount > 0 ? `${budCount} found` : null },
                { label: 'Appreciation signals', weight: '10%', effect: '↓ risk', dir: 'good' as const, status: f.appreciation > 0 ? 'Detected' : 'None', statusColor: f.appreciation > 0 ? 'text-emerald-600' : 'text-muted-foreground', count: apprCount > 0 ? `${apprCount} found` : null },
              ];

              return (
                <div className="space-y-2 text-xs">
                  {/* Score badge */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1 rounded-full border ${project.health!.score === 'green' ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800' : project.health!.score === 'amber' ? 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800' : 'bg-red-50 text-red-700 border-red-300 dark:bg-red-950/40 dark:text-red-400 dark:border-red-800'}`}>
                      <span className={`w-2 h-2 rounded-full ${project.health!.score === 'green' ? 'bg-emerald-500' : project.health!.score === 'amber' ? 'bg-amber-500' : 'bg-red-500 animate-pulse'}`} />
                      {project.health!.score.toUpperCase()} — {project.health!.scoreNumeric.toFixed(0)} / 100
                    </span>
                    {project.health!.computedAt && <span className="text-muted-foreground">Last computed: {formatDate(project.health!.computedAt)}</span>}
                    <button
                      onClick={() => setShowScoreCalc((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-emerald-500 hover:text-emerald-400 underline underline-offset-2 transition-colors"
                    >
                      {showScoreCalc ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                      {showScoreCalc ? 'Hide breakdown' : 'How is this calculated?'}
                    </button>
                  </div>

                  {/* Signal weight table + calculation explanation */}
                  {showScoreCalc && (() => {
                    const sentNorm   = f.sentiment < 0 ? Math.abs(f.sentiment) : 0;
                    // Each factor's risk contribution (0–1 scale)
                    const escContrib  =  0.30 * f.escalation;
                    const sentContrib =  0.25 * sentNorm;
                    const delContrib  =  0.20 * f.delay;
                    const budContrib  =  0.15 * f.budgetRisk;
                    const apprContrib =  0.10 * f.appreciation; // reduces risk
                    const composite   = escContrib + sentContrib + delContrib + budContrib - apprContrib;
                    const penalty     = project.health!.score === 'amber' ? 50 : 30;
                    const base        = project.health!.score === 'amber' ? 80 : project.health!.score === 'green' ? 100 : 50;
                    const riskPoints  = Math.round(composite * penalty);

                    // Plain-English contribution lines with how-it's-calculated hint
                    const contribs: { label: string; how: string; pts: number; good?: boolean }[] = [
                      escContrib > 0
                        ? { label: `Escalation: ${escCount} found`, how: `${escCount} ÷ 5 max = ${(f.escalation * 100).toFixed(0)}% severity × 30% weight × ${penalty} = ${Math.round(escContrib * penalty)} pts`, pts: Math.round(escContrib * penalty) }
                        : { label: 'Escalation: none found', how: 'No escalation emails detected', pts: 0 },
                      sentContrib > 0
                        ? { label: 'Sentiment: negative tone', how: `${(sentNorm * 100).toFixed(0)}% negative × 25% weight × ${penalty} = ${Math.round(sentContrib * penalty)} pts`, pts: Math.round(sentContrib * penalty) }
                        : { label: 'Sentiment: positive / neutral', how: 'Positive tone adds no risk', pts: 0 },
                      delContrib > 0
                        ? { label: `Delays: ${delCount} found`, how: `${delCount} ÷ 3 max = ${(f.delay * 100).toFixed(0)}% severity × 20% weight × ${penalty} = ${Math.round(delContrib * penalty)} pts`, pts: Math.round(delContrib * penalty) }
                        : { label: 'Delays: none found', how: 'No delay signals detected', pts: 0 },
                      budContrib > 0
                        ? { label: `Budget risk: ${budCount} found`, how: `${budCount} ÷ 2 max = ${(f.budgetRisk * 100).toFixed(0)}% severity × 15% weight × ${penalty} = ${Math.round(budContrib * penalty)} pts`, pts: Math.round(budContrib * penalty) }
                        : { label: 'Budget risk: none found', how: 'No financial risk signals detected', pts: 0 },
                      apprContrib > 0
                        ? { label: `Appreciation: ${apprCount} found`, how: `${apprCount} ÷ 5 max = ${(f.appreciation * 100).toFixed(0)}% × 10% weight × ${penalty} = −${Math.round(apprContrib * penalty)} pts (reduces risk)`, pts: -Math.round(apprContrib * penalty), good: true }
                        : { label: 'Appreciation: none found', how: 'No positive signals to offset risk', pts: 0 },
                    ];

                    return (
                      <div className="space-y-2">
                        <div className="rounded-md border overflow-hidden">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-muted/50 text-muted-foreground">
                                <th className="text-left px-3 py-1.5 font-semibold">Signal</th>
                                <th className="text-left px-3 py-1.5 font-semibold">Weight</th>
                                <th className="text-left px-3 py-1.5 font-semibold">Effect</th>
                                <th className="text-left px-3 py-1.5 font-semibold">Detected</th>
                                <th className="text-right px-3 py-1.5 font-semibold">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y">
                              {rows.map(({ label, weight, effect, dir, status, statusColor, count }) => (
                                <tr key={label} className="hover:bg-muted/30">
                                  <td className="px-3 py-2 font-medium">{label}</td>
                                  <td className="px-3 py-2 text-muted-foreground">{weight}</td>
                                  <td className={`px-3 py-2 ${dir === 'good' ? 'text-emerald-600' : 'text-red-500'}`}>{effect}</td>
                                  <td className="px-3 py-2 text-muted-foreground">{count ?? '—'}</td>
                                  <td className={`px-3 py-2 text-right font-semibold ${statusColor}`}>{status}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {/* Plain-English score calculation */}
                        <div className="rounded-md border border-muted bg-muted/10 px-3 py-2.5 text-xs space-y-1.5">
                          <p className="font-semibold text-foreground">How {project.health!.scoreNumeric.toFixed(0)} was calculated</p>
                          <div className="space-y-1.5">
                            {contribs.map(({ label, how, pts, good }) => (
                              <div key={label} className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <p className={`font-medium ${pts === 0 ? 'text-muted-foreground' : good ? 'text-emerald-500' : 'text-foreground'}`}>{label}</p>
                                  <p className="text-muted-foreground/70 font-mono text-[10px] leading-tight">{how}</p>
                                </div>
                                <span className={`font-mono font-bold shrink-0 pt-0.5 ${pts === 0 ? 'text-muted-foreground' : good ? 'text-emerald-500' : 'text-red-500'}`}>
                                  {pts === 0 ? '+0' : pts > 0 ? `+${pts} pts` : `${pts} pts`}
                                </span>
                              </div>
                            ))}
                          </div>
                          <div className="border-t border-muted pt-1.5 flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">
                              Total risk: <span className="font-semibold text-foreground">{riskPoints} pts</span>
                              <span className="mx-1">→</span>
                              Base score {base} − {riskPoints} pts risk
                            </span>
                            <span className={`font-bold font-mono shrink-0 ${project.health!.score === 'green' ? 'text-emerald-500' : project.health!.score === 'amber' ? 'text-amber-500' : 'text-red-500'}`}>
                              = {project.health!.scoreNumeric.toFixed(0)} / 100
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              );
            })()}
          </div>

          {/* Step 5: Generate Summary & Export */}
          <div className="py-5 space-y-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500 text-white">Step 5</span>
              <h3 className="font-semibold text-sm">Generate Summary &amp; Export</h3>
            </div>
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">Reports &amp; Export</p>
              <p className="text-sm text-muted-foreground">
                Generate an AI-powered executive summary of the last 7 days, or export all data to CSV or PDF for offline reporting and stakeholder sharing.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <Button variant="outline" size="sm" onClick={handleGenerateSummary} disabled={generatingSummary || !hasData}>
                {generatingSummary ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Sparkles className="h-4 w-4 mr-1" />}
                Generate summary
              </Button>
              <Button variant="outline" size="sm" onClick={() => handleExport('csv')} disabled={exportingCsv || !hasData}>
                {exportingCsv ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Download className="h-4 w-4 mr-1" />}
                Export CSV
              </Button>
              <Button variant="outline" size="sm" onClick={() => handleExport('pdf')} disabled={exportingPdf || !hasData}>
                {exportingPdf ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Download className="h-4 w-4 mr-1" />}
                Export PDF
              </Button>
            </div>
          </div>

        </CardContent>
      </Card>

      {/* ── Signal Summary ── */}
      {project.stats && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
            <TrendingUp className="h-3.5 w-3.5" />Signal Summary
          </p>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="rounded-lg border bg-card p-4">
              <p className="text-2xl font-bold">{project.stats.emailCount}</p>
              <p className="text-xs text-muted-foreground mt-1">Emails ingested</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="text-2xl font-bold text-amber-600">{project.stats.signals?.escalation ?? 0}</p>
              <p className="text-xs text-muted-foreground mt-1">Escalations</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="text-2xl font-bold text-red-600">{project.stats.signals?.risk ?? 0}</p>
              <p className="text-xs text-muted-foreground mt-1">Risks</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="text-2xl font-bold text-emerald-600">{project.stats.signals?.appreciation ?? 0}</p>
              <p className="text-xs text-muted-foreground mt-1">Appreciation</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="text-2xl font-bold">
                {project.stats.avgSentiment != null ? project.stats.avgSentiment.toFixed(2) : '—'}
              </p>
              <p className="text-xs text-muted-foreground mt-1">Avg sentiment</p>
            </div>
          </div>
        </div>
      )}

      {/* ── Contact-Level View ── */}
      {contacts.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-5 w-5" />
                  Contacts
                  <Badge variant="outline" className="text-xs ml-1">{contacts.length}</Badge>
                </CardTitle>
                <CardDescription>
                  Email senders grouped by risk — see who is escalating most.
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setContactsExpanded((v) => !v)}>
                {contactsExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                {contactsExpanded ? 'Collapse' : 'Expand'}
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {/* Top escalator callout */}
            {contacts.find((c) => c.isTopEscalator) && (
              <div className="mb-3 rounded-lg border border-red-200 bg-red-50/50 dark:bg-red-950/20 dark:border-red-800 px-3 py-2 text-sm flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-red-500 flex-shrink-0" />
                <span>
                  <span className="font-medium">{contacts.find((c) => c.isTopEscalator)?.senderName}</span>
                  {' '}is responsible for the majority of escalations in this account.
                </span>
              </div>
            )}

            <div className="space-y-1">
              {(contactsExpanded ? contacts : contacts.slice(0, 5)).map((contact) => (
                <div
                  key={contact.senderEmail}
                  className={`flex items-center justify-between py-2 px-3 rounded-lg text-sm cursor-pointer transition-colors ${contactEmailFilter === contact.senderEmail ? 'bg-primary/10 border border-primary/20' : 'hover:bg-muted/50'}`}
                  onClick={() => setContactEmailFilter(contactEmailFilter === contact.senderEmail ? null : contact.senderEmail)}
                  title="Click to filter emails by this sender"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${contact.riskLevel === 'high' ? 'bg-red-500' : contact.riskLevel === 'medium' ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                    <div className="min-w-0">
                      <p className="font-medium truncate">{contact.senderName}</p>
                      <p className="text-xs text-muted-foreground truncate">{contact.senderEmail}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0 text-xs">
                    <div className="text-right hidden sm:block">
                      <p className="text-muted-foreground">{contact.emailCount} emails</p>
                      {contact.avgSentiment != null && (
                        <p className={contact.avgSentiment < -0.1 ? 'text-red-600' : contact.avgSentiment > 0.1 ? 'text-emerald-600' : 'text-muted-foreground'}>
                          sentiment {contact.avgSentiment > 0 ? '+' : ''}{contact.avgSentiment.toFixed(2)}
                        </p>
                      )}
                    </div>
                    <div className="flex gap-2 text-right">
                      {contact.escalations > 0 && <span className="text-red-600 font-semibold">{contact.escalations} esc</span>}
                      {contact.risks > 0 && <span className="text-amber-600">{contact.risks} risk</span>}
                      {contact.appreciation > 0 && <span className="text-emerald-600">{contact.appreciation} ✓</span>}
                    </div>
                  </div>
                </div>
              ))}
              {!contactsExpanded && contacts.length > 5 && (
                <button
                  className="w-full text-xs text-muted-foreground hover:text-foreground py-2 text-center"
                  onClick={() => setContactsExpanded(true)}
                >
                  Show {contacts.length - 5} more contacts
                </button>
              )}
            </div>
            {contactEmailFilter && (
              <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                <span>Filtering emails by: <span className="font-medium text-foreground">{contactEmailFilter}</span></span>
                <button onClick={() => setContactEmailFilter(null)} className="text-muted-foreground hover:text-red-600">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Recent Signals ── */}
      {signals && signals.recent?.length > 0 && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <CardTitle className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-600" />
                Recent signals
              </CardTitle>
              {feedbackStats && feedbackStats.total > 0 && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-muted-foreground">{feedbackStats.total} rated</span>
                  {feedbackStats.accuracy !== null && (
                    <span className={`px-2 py-0.5 rounded-full font-semibold border ${feedbackStats.accuracy >= 80 ? 'bg-emerald-50 text-emerald-700 border-emerald-300' : feedbackStats.accuracy >= 60 ? 'bg-amber-50 text-amber-700 border-amber-300' : 'bg-red-50 text-red-700 border-red-300'}`}>
                      {feedbackStats.accuracy}% accuracy
                    </span>
                  )}
                  {feedbackStats.stats.false_positive > 0 && (
                    <span className="text-muted-foreground">{feedbackStats.stats.false_positive} false positives</span>
                  )}
                </div>
              )}
            </div>
            <CardDescription>
              Detected escalation, risk, and appreciation signals from emails.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {selectedSignalIds.size > 0 && (
              <div className="flex items-center gap-2 mb-3 p-2 rounded-md bg-muted border text-sm">
                <span className="font-medium">{selectedSignalIds.size} selected</span>
                <span className="text-muted-foreground">·</span>
                <button
                  disabled={bulkFeedbackLoading}
                  onClick={() => handleBulkFeedback('correct')}
                  className="text-emerald-600 hover:underline disabled:opacity-50"
                >Correct</button>
                <button
                  disabled={bulkFeedbackLoading}
                  onClick={() => handleBulkFeedback('false_positive')}
                  className="text-red-600 hover:underline disabled:opacity-50"
                >False positive</button>
                <button
                  disabled={bulkFeedbackLoading}
                  onClick={() => handleBulkFeedback('missed')}
                  className="text-amber-600 hover:underline disabled:opacity-50"
                >Missed</button>
                <button
                  onClick={() => setSelectedSignalIds(new Set())}
                  className="ml-auto text-muted-foreground hover:text-foreground"
                >✕ Clear</button>
              </div>
            )}
            <div className="space-y-1.5 max-h-[480px] overflow-auto">
              {(() => {
                // Group signals by email_id so one email = one row
                const emailMap = new Map<string, SignalItem[]>();
                for (const s of signals.recent) {
                  const key = s.email_id ?? s.id ?? 'unknown';
                  if (!emailMap.has(key)) emailMap.set(key, []);
                  emailMap.get(key)!.push(s);
                }
                // Sort groups: escalation first, then risk, then appreciation
                const typePriority = (t: string) => t === 'escalation' ? 0 : t === 'risk' ? 1 : 2;
                const groups = Array.from(emailMap.entries())
                  .map(([emailKey, sigs]) => ({
                    emailKey,
                    sigs,
                    primaryType: sigs.reduce((best, s) => typePriority(s.signal_type) < typePriority(best) ? s.signal_type : best, sigs[0].signal_type),
                    maxConf: Math.max(...sigs.map(s => s.confidence ?? 0)),
                    rep: sigs[0], // representative signal for email-level fields
                  }))
                  .sort((a, b) => typePriority(a.primaryType) - typePriority(b.primaryType))
                  .slice(0, 15);

                return groups.map((group) => {
                  const { emailKey, sigs, rep, primaryType, maxConf } = group;
                  const isExpanded = expandedSignalIds.has(emailKey);
                  const hasLLM = !!rep.llm_intent;

                  return (
                    <div
                      key={emailKey}
                      className={`rounded-lg border text-sm transition-colors ${sigs.some(s => s.id && selectedSignalIds.has(s.id)) ? 'bg-primary/10 border-primary/30' : 'bg-muted/30 border-transparent hover:border-muted'}`}
                    >
                      {/* Header row */}
                      <div className="flex items-center gap-2 py-2 px-3 flex-wrap">
                        {/* Checkbox for bulk selection — all signal IDs in this group */}
                        {sigs.some(s => s.id) && (
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 shrink-0 accent-primary cursor-pointer"
                            checked={sigs.filter(s => s.id).every(s => selectedSignalIds.has(s.id!))}
                            onChange={(e) => {
                              e.stopPropagation();
                              setSelectedSignalIds((prev) => {
                                const next = new Set(prev);
                                for (const s of sigs) {
                                  if (!s.id) continue;
                                  if (e.target.checked) next.add(s.id);
                                  else next.delete(s.id);
                                }
                                return next;
                              });
                            }}
                            onClick={(e) => e.stopPropagation()}
                          />
                        )}
                        {/* Clickable area for expand/collapse */}
                        <div
                          className="flex items-center gap-2 flex-1 flex-wrap cursor-pointer min-w-0"
                          onClick={() => {
                            setExpandedSignalIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(emailKey)) next.delete(emailKey);
                              else next.add(emailKey);
                              return next;
                            });
                          }}
                        >
                          {/* All signal badges for this email */}
                          <div className="flex items-center gap-1 flex-wrap shrink-0">
                            {sigs.map((s, si) => (
                              <Badge key={si} variant={s.signal_type === 'escalation' ? 'destructive' : s.signal_type === 'risk' ? 'outline' : 'secondary'} className="text-[11px]">
                                {s.signal_type}: {s.subtype}
                              </Badge>
                            ))}
                          </div>
                          {hasLLM && (
                            <span className="text-[10px] font-medium text-blue-400 border border-blue-500/30 bg-blue-500/10 rounded px-1.5 shrink-0">AI</span>
                          )}
                          {/* Feedback badge */}
                          {rep.feedback && (
                            <span className={`text-[10px] font-medium rounded px-1.5 shrink-0 border ${
                              rep.feedback === 'correct' ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' :
                              rep.feedback === 'false_positive' ? 'text-red-400 border-red-500/30 bg-red-500/10' :
                              'text-amber-400 border-amber-500/30 bg-amber-500/10'
                            }`}>
                              {rep.feedback === 'correct' ? '✓ Correct' : rep.feedback === 'false_positive' ? '✗ False positive' : '⚠ Missed'}
                            </span>
                          )}
                          <span className="truncate text-muted-foreground text-xs flex-1 min-w-0">{rep.subject ?? '—'}</span>
                          <span className="text-[10px] text-muted-foreground shrink-0">{Math.round(maxConf * 100)}% conf</span>
                          {isExpanded ? <ChevronUp className="h-3.5 w-3.5 text-muted-foreground shrink-0" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
                        </div>
                      </div>

                      {/* Expanded detail panel */}
                      {isExpanded && (
                        <div className="border-t border-muted px-3 pb-3 pt-2 space-y-2.5 text-xs">
                          {/* LLM Analysis — shown once per email */}
                          {rep.llm_intent ? (
                            <div className="rounded-md border border-blue-500/30 bg-blue-500/5 px-3 py-2 space-y-1">
                              <p className="font-semibold text-blue-400 flex items-center gap-1.5">
                                🤖 AI Analysis <span className="text-[10px] font-normal text-blue-400/70">(LLM intent classification ran on this email)</span>
                              </p>
                              <div className="flex gap-2">
                                <span className="text-muted-foreground shrink-0 w-24">Primary intent</span>
                                <span className={`font-semibold capitalize ${rep.llm_intent === 'escalation' ? 'text-red-500' : rep.llm_intent === 'appreciation' ? 'text-emerald-500' : rep.llm_intent === 'risk' ? 'text-amber-500' : 'text-muted-foreground'}`}>
                                  {rep.llm_intent}
                                  {rep.llm_confidence != null && <span className="ml-1.5 font-normal text-muted-foreground">({Math.round(rep.llm_confidence * 100)}% confident)</span>}
                                </span>
                              </div>
                              {rep.llm_reason && (
                                <div className="flex gap-2">
                                  <span className="text-muted-foreground shrink-0 w-24">AI reasoning</span>
                                  <span className="text-foreground/80 italic">{rep.llm_reason}</span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="rounded-md border border-muted/50 bg-muted/10 px-3 py-2 text-muted-foreground/70">
                              🤖 AI Analysis: <span className="italic">Not run — configure an LLM in LLM Connector to enable AI intent classification</span>
                            </div>
                          )}

                          {/* Per-signal keyword matches */}
                          <div>
                            <p className="text-muted-foreground font-medium mb-1.5">Detected signals ({sigs.length})</p>
                            <div className="space-y-1.5">
                              {sigs.map((s, si) => {
                                const isLLM = s.subtype === 'llm_detected';
                                const isSuppressed = s.closing_only === 1;
                                const whyLabel =
                                  s.signal_type === 'escalation' && s.subtype === 'urgent' ? 'Urgency keywords (urgent, asap, critical…)' :
                                  s.signal_type === 'escalation' && s.subtype === 'blocked' ? 'Blocker or dependency issue' :
                                  s.signal_type === 'escalation' && s.subtype === 'delay' ? 'Timeline slippage or delays' :
                                  s.signal_type === 'escalation' && s.subtype === 'issue' ? 'Problem, concern or incident' :
                                  s.signal_type === 'escalation' && s.subtype === 'missed_deadline' ? 'Missed or overdue deadline' :
                                  s.signal_type === 'escalation' && isLLM ? 'LLM classified primary intent as escalation' :
                                  s.signal_type === 'appreciation' && s.subtype === 'thank' ? 'Gratitude or appreciation expressed' :
                                  s.signal_type === 'risk' && s.subtype === 'budget' ? 'Budget overrun or financial concern' :
                                  s.signal_type === 'risk' && s.subtype === 'change_request' ? 'Scope or requirement change' :
                                  `${s.signal_type} › ${s.subtype}`;
                                return (
                                  <div key={si} className="flex items-start gap-2 pl-2 border-l-2 border-muted">
                                    <Badge variant={s.signal_type === 'escalation' ? 'destructive' : s.signal_type === 'risk' ? 'outline' : 'secondary'} className="text-[10px] shrink-0 mt-0.5">{s.subtype}</Badge>
                                    <div className="space-y-0.5">
                                      <span className="text-foreground/80">{whyLabel}</span>
                                      {s.raw_span && <span className="block font-mono bg-muted rounded px-1.5 py-0.5 text-foreground w-fit">"{s.raw_span}"</span>}
                                      {isSuppressed && <span className="text-amber-500 text-[10px]">⚠ suppressed from health score</span>}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          {/* Email metadata */}
                          {rep.sender_name && (
                            <div className="flex gap-2">
                              <span className="text-muted-foreground shrink-0 w-20 font-medium">From</span>
                              <span>{rep.sender_name}{rep.sender_email ? ` <${rep.sender_email}>` : ''}</span>
                            </div>
                          )}
                          {rep.sentiment_label && (
                            <div className="flex gap-2">
                              <span className="text-muted-foreground shrink-0 w-20 font-medium">Email tone</span>
                              <span className={rep.sentiment_label === 'positive' ? 'text-emerald-500' : rep.sentiment_label === 'negative' ? 'text-red-500' : 'text-muted-foreground'}>
                                {rep.sentiment_label}{rep.sentiment_score != null && <span className="ml-1 opacity-70">(score: {rep.sentiment_score.toFixed(2)})</span>}
                              </span>
                            </div>
                          )}
                          {rep.velocity_delta != null && (
                            <div className="flex gap-2">
                              <span className="text-muted-foreground shrink-0 w-20 font-medium">Tone shift</span>
                              <span className={rep.velocity_delta < -0.1 ? 'text-red-500' : rep.velocity_delta > 0.1 ? 'text-emerald-500' : 'text-muted-foreground'}>
                                {rep.velocity_delta > 0 ? '+' : ''}{rep.velocity_delta.toFixed(2)} vs previous email in thread
                                {rep.velocity_delta < -0.2 ? ' — ⚠ tone getting worse' : rep.velocity_delta > 0.2 ? ' — ↑ improving' : ' — stable'}
                              </span>
                            </div>
                          )}
                          {/* View full email */}
                          {rep.body_plain && (
                            <button
                              onClick={() => setFullEmailSignal(rep)}
                              className="inline-flex items-center gap-1 text-emerald-500 hover:text-emerald-400 underline underline-offset-2 text-xs font-medium mt-1"
                            >
                              <ChevronDown className="h-3 w-3" /> View full email
                            </button>
                          )}

                          {/* Signal review — mark as correct / false positive / missed */}
                          <div className="flex items-center gap-2 pt-2 border-t border-muted mt-1">
                            <span className="text-muted-foreground font-medium">Review:</span>
                            {(['correct', 'false_positive', 'missed'] as const).map((fb) => {
                              const isActive = rep.feedback === fb;
                              const label = fb === 'correct' ? '✓ Correct' : fb === 'false_positive' ? '✗ False positive' : '⚠ Missed signal';
                              const cls = fb === 'correct'
                                ? isActive ? 'bg-emerald-500 text-white' : 'border border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10'
                                : fb === 'false_positive'
                                ? isActive ? 'bg-red-500 text-white' : 'border border-red-500/40 text-red-400 hover:bg-red-500/10'
                                : isActive ? 'bg-amber-500 text-white' : 'border border-amber-500/40 text-amber-400 hover:bg-amber-500/10';
                              return (
                                <button
                                  key={fb}
                                  onClick={async () => {
                                    // Apply feedback to all signal IDs in this group
                                    const ids = sigs.filter(s => s.id).map(s => s.id!);
                                    if (ids.length === 0) return;
                                    try {
                                      await api.patch(`/v1/pulse/projects/${id}/signals/bulk-feedback`, {
                                        signal_ids: ids,
                                        feedback: isActive ? 'correct' : fb, // toggle off → reset to correct
                                      });
                                      fetchData();
                                    } catch { /* ignore */ }
                                  }}
                                  className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${cls}`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Full Email Modal ── */}
      {fullEmailSignal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" onClick={() => setFullEmailSignal(null)}>
          <div className="bg-card border rounded-xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            {/* Modal header */}
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b">
              <div className="min-w-0">
                <p className="font-semibold text-sm truncate">{fullEmailSignal.subject ?? 'No subject'}</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {fullEmailSignal.sender_name && <span>{fullEmailSignal.sender_name} </span>}
                  {fullEmailSignal.sender_email && <span className="opacity-70">&lt;{fullEmailSignal.sender_email}&gt;</span>}
                  {fullEmailSignal.received_at && <span className="ml-2 opacity-60">{formatDate(fullEmailSignal.received_at)}</span>}
                </p>
              </div>
              <button onClick={() => setFullEmailSignal(null)} className="text-muted-foreground hover:text-foreground shrink-0 mt-0.5">
                <X className="h-4 w-4" />
              </button>
            </div>
            {/* Signal badge */}
            <div className="px-5 py-2 border-b flex items-center gap-2 text-xs">
              <Badge variant={fullEmailSignal.signal_type === 'escalation' ? 'destructive' : fullEmailSignal.signal_type === 'risk' ? 'outline' : 'secondary'} className="shrink-0">
                {fullEmailSignal.signal_type}: {fullEmailSignal.subtype}
              </Badge>
              {fullEmailSignal.confidence != null && (
                <span className="text-muted-foreground">{Math.round(fullEmailSignal.confidence * 100)}% confidence</span>
              )}
              {fullEmailSignal.sentiment_label && (
                <span className={`ml-auto font-medium ${fullEmailSignal.sentiment_label === 'positive' ? 'text-emerald-500' : fullEmailSignal.sentiment_label === 'negative' ? 'text-red-500' : 'text-muted-foreground'}`}>
                  Tone: {fullEmailSignal.sentiment_label}
                  {fullEmailSignal.sentiment_score != null && <span className="opacity-70 font-normal"> ({fullEmailSignal.sentiment_score.toFixed(2)})</span>}
                </span>
              )}
            </div>
            {/* Email body */}
            <div className="flex-1 overflow-auto px-5 py-4">
              {fullEmailSignal.raw_span && (
                <div className="mb-3 rounded border border-amber-400/40 bg-amber-50/10 px-3 py-2 text-xs">
                  <span className="text-amber-500 font-medium">Matched text: </span>
                  <span className="font-mono">"{fullEmailSignal.raw_span}"</span>
                </div>
              )}
              <pre className="whitespace-pre-wrap text-sm text-foreground/90 font-sans leading-relaxed">
                {fullEmailSignal.body_plain ?? 'No email body available.'}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* ── Top risk keywords ── */}
      {riskKeywords.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-amber-600" />
              Top risk keywords
            </CardTitle>
            <CardDescription>
              Most frequent escalation and risk signals detected in this account's emails.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {riskKeywords.map((k, i) => (
                <Badge key={i} variant={k.type === 'escalation' ? 'destructive' : 'outline'} className="text-xs">
                  {k.keyword} ({k.count})
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Signal Trend + Sentiment Trend (tabbed) ── */}
      {(signalTrend.length > 0 || sentimentTrend.length > 0) && (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <CardTitle className="flex items-center gap-2">
                <TrendingUp className="h-5 w-5" />
                Trends (30 days)
              </CardTitle>
              <div className="flex border rounded-lg overflow-hidden text-xs">
                <button
                  onClick={() => setSignalTrendTab('signals')}
                  className={`px-3 py-1.5 font-medium transition-colors ${signalTrendTab === 'signals' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
                >
                  Signals by type
                </button>
                <button
                  onClick={() => setSignalTrendTab('sentiment')}
                  className={`px-3 py-1.5 font-medium transition-colors ${signalTrendTab === 'sentiment' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
                >
                  Sentiment
                </button>
              </div>
            </div>
            <CardDescription>
              {signalTrendTab === 'signals'
                ? 'Daily escalation, risk, and appreciation signal counts — see if the account is getting worse.'
                : 'Average daily sentiment score. Scores range from -1 (negative) to 1 (positive).'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                {signalTrendTab === 'signals' ? (
                  <BarChart data={signalTrend} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" className="opacity-50" />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(d) => d.slice(5)} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{ fontSize: 11 }}
                      labelFormatter={(d) => `Date: ${d}`}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="escalation" stackId="a" fill="#ef4444" name="Escalation" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="risk" stackId="a" fill="#f59e0b" name="Risk" />
                    <Bar dataKey="appreciation" stackId="a" fill="#10b981" name="Appreciation" radius={[3, 3, 0, 0]} />
                  </BarChart>
                ) : (
                  <AreaChart data={sentimentTrend} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" className="opacity-50" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(d) => d.slice(5)} />
                    <YAxis domain={[-1, 1]} tick={{ fontSize: 11 }} />
                    <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" strokeDasharray="3 3" />
                    <Tooltip
                      contentStyle={{ fontSize: 12 }}
                      formatter={(v: number) => [Number(v).toFixed(2), 'Sentiment']}
                      labelFormatter={(d) => `Date: ${d}`}
                    />
                    <Area type="monotone" dataKey="avg" stroke="hsl(var(--primary))" fill="hsl(var(--primary) / 0.2)" strokeWidth={2} />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Executive Summaries ── */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5" />
                Executive summaries
              </CardTitle>
              <CardDescription>
                AI-generated account summaries with risk themes and suggested actions.
              </CardDescription>
            </div>
            <Button size="sm" onClick={handleGenerateSummary} disabled={generatingSummary}>
              {generatingSummary ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Sparkles className="h-3.5 w-3.5 mr-1" />}
              Generate
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {summaries.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">
              No summaries yet. Click &quot;Generate&quot; to create an AI-generated executive summary for the last 7 days.
            </p>
          ) : (
            summaries.slice(0, 3).map((s) => (
              <div key={s.id} className="rounded-lg border bg-muted/30 p-4">
                <p className="text-xs text-muted-foreground mb-2">{s.period_start} — {s.period_end}</p>
                <p className="text-sm whitespace-pre-wrap">{s.summary_text}</p>
                {s.riskThemes?.length ? (
                  <div className="mt-2">
                    <p className="text-xs font-medium text-amber-600">Risk themes:</p>
                    <ul className="text-xs list-disc list-inside">{s.riskThemes.map((t, i) => <li key={i}>{t}</li>)}</ul>
                  </div>
                ) : null}
                {s.suggestedActions?.length ? (
                  <div className="mt-2">
                    <div className="flex items-center justify-between mb-1">
                      <p className="text-xs font-medium text-emerald-600">Suggested actions:</p>
                      <button
                        onClick={() => handleCreateActionsFromSummary(s.id)}
                        disabled={creatingActionsFromSummary === s.id}
                        className="text-xs text-primary hover:underline flex items-center gap-1 disabled:opacity-50"
                      >
                        {creatingActionsFromSummary === s.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                        Create as tasks
                      </button>
                    </div>
                    <ul className="text-xs list-disc list-inside">{s.suggestedActions.map((a, i) => <li key={i}>{a}</li>)}</ul>
                  </div>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* ── Action Items ── */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5" />
                Action items
                {actionItems.filter((a) => a.status === 'open' || a.status === 'in_progress').length > 0 && (
                  <Badge variant="outline" className="text-xs text-amber-600 border-amber-400">
                    {actionItems.filter((a) => a.status === 'open' || a.status === 'in_progress').length} open
                  </Badge>
                )}
              </CardTitle>
              <CardDescription>
                Track follow-up tasks for this account. Auto-create from AI summary suggestions.
              </CardDescription>
            </div>
            <Button size="sm" onClick={() => setShowAddAction((v) => !v)}>
              <Plus className="h-4 w-4 mr-1" />Add task
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {showAddAction && (
            <div className="rounded-lg border p-4 space-y-3 bg-muted/20">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1 sm:col-span-2">
                  <Label>Task title</Label>
                  <Input
                    placeholder="e.g. Follow up on delivery complaint"
                    value={newAction.title}
                    onChange={(e) => setNewAction((a) => ({ ...a, title: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Priority</Label>
                  <select
                    className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm"
                    value={newAction.priority}
                    onChange={(e) => setNewAction((a) => ({ ...a, priority: e.target.value }))}
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label>Due date (optional)</Label>
                  <Input
                    type="date"
                    value={newAction.due_date}
                    onChange={(e) => setNewAction((a) => ({ ...a, due_date: e.target.value }))}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>Notes (optional)</Label>
                  <Input
                    placeholder="Any additional context..."
                    value={newAction.notes}
                    onChange={(e) => setNewAction((a) => ({ ...a, notes: e.target.value }))}
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={handleAddAction} disabled={savingAction || !newAction.title.trim()}>
                  {savingAction ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                  Save task
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShowAddAction(false)}>Cancel</Button>
              </div>
            </div>
          )}

          {actionItems.length === 0 && !showAddAction ? (
            <p className="text-sm text-muted-foreground py-2">
              No action items yet. Add one above or click &quot;Create as tasks&quot; in an executive summary.
            </p>
          ) : (
            <div className="space-y-2">
              {actionItems.map((action) => {
                const isDone = action.status === 'done' || action.status === 'dismissed';
                const PRIORITY_DOT: Record<string, string> = { high: 'bg-red-500', medium: 'bg-amber-500', low: 'bg-muted-foreground' };
                return (
                  <div
                    key={action.id}
                    className={`flex items-start gap-3 py-2 px-3 rounded-lg border text-sm transition-colors ${isDone ? 'opacity-50 bg-muted/10' : 'bg-muted/20'}`}
                  >
                    <button
                      onClick={() => handleUpdateActionStatus(action.id, isDone ? 'open' : 'done')}
                      className={`mt-0.5 flex-shrink-0 w-4 h-4 rounded border-2 flex items-center justify-center transition-colors ${isDone ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-muted-foreground hover:border-primary'}`}
                    >
                      {isDone && <Check className="h-2.5 w-2.5" />}
                    </button>
                    <div className="flex-1 min-w-0">
                      <p className={`font-medium ${isDone ? 'line-through' : ''}`}>{action.title}</p>
                      {action.notes && <p className="text-xs text-muted-foreground">{action.notes}</p>}
                      <div className="flex items-center gap-2 mt-1">
                        <span className={`w-1.5 h-1.5 rounded-full ${PRIORITY_DOT[action.priority] ?? 'bg-muted'}`} />
                        <span className="text-xs text-muted-foreground capitalize">{action.priority}</span>
                        {action.due_date && (
                          <span className={`text-xs ${new Date(action.due_date) < new Date() && !isDone ? 'text-red-600 font-medium' : 'text-muted-foreground'}`}>
                            Due {action.due_date}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <select
                        className="text-xs border border-input rounded px-1.5 py-0.5 bg-background"
                        value={action.status}
                        onChange={(e) => handleUpdateActionStatus(action.id, e.target.value)}
                      >
                        <option value="open">Open</option>
                        <option value="in_progress">In progress</option>
                        <option value="done">Done</option>
                        <option value="dismissed">Dismissed</option>
                      </select>
                      <button onClick={() => handleDeleteAction(action.id)} className="text-muted-foreground hover:text-red-600">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Custom Signal Rules ── */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Zap className="h-5 w-5" />
                Custom signal rules
              </CardTitle>
              <CardDescription>
                Define your own keyword or regex triggers. Run alongside built-in detection.
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setShowBuiltinRef((v) => !v)}>
                <Info className="h-3.5 w-3.5 mr-1" />Built-in rules
              </Button>
              <Button size="sm" onClick={() => setShowAddRule((v) => !v)}>
                <Plus className="h-4 w-4 mr-1" />Add rule
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Built-in rules reference */}
          {showBuiltinRef && (
            <div className="rounded-lg border bg-muted/20 p-4 space-y-3">
              <p className="text-sm font-medium">Built-in detection reference</p>
              {BUILTIN_RULES.map((r) => (
                <div key={r.type} className="text-xs space-y-1">
                  <p>
                    <Badge variant={r.type === 'escalation' ? 'destructive' : r.type === 'risk' ? 'outline' : 'secondary'} className="mr-2">{r.type}</Badge>
                    Subtypes: {r.subtypes.join(', ')}
                  </p>
                  <p className="text-muted-foreground pl-1">Example keywords: {r.keywords}</p>
                </div>
              ))}
              <p className="text-xs text-muted-foreground pt-1">Custom rules extend these — they don't replace them.</p>
            </div>
          )}

          {/* Add rule form */}
          {showAddRule && (
            <div className="rounded-lg border p-4 space-y-3 bg-muted/20">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Rule name</Label>
                  <Input
                    placeholder="e.g. Client unhappy"
                    value={newRule.name}
                    onChange={(e) => setNewRule((r) => ({ ...r, name: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Signal type</Label>
                  <select
                    className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm"
                    value={newRule.signal_type}
                    onChange={(e) => setNewRule((r) => ({ ...r, signal_type: e.target.value }))}
                  >
                    <option value="escalation">Escalation</option>
                    <option value="risk">Risk</option>
                    <option value="appreciation">Appreciation</option>
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <Label>Keywords (comma-separated)</Label>
                <Input
                  placeholder="e.g. unhappy, disappointed, not working"
                  value={newRule.keywords}
                  onChange={(e) => setNewRule((r) => ({ ...r, keywords: e.target.value }))}
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Regex (optional)</Label>
                  <Input
                    placeholder="e.g. (cancel|terminat).*contract"
                    value={newRule.regex}
                    onChange={(e) => setNewRule((r) => ({ ...r, regex: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Confidence threshold (0–1)</Label>
                  <Input
                    type="number"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={newRule.confidence}
                    onChange={(e) => setNewRule((r) => ({ ...r, confidence: Math.max(0.1, Math.min(1, parseFloat(e.target.value) || 0.8)) }))}
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={handleAddRule} disabled={savingRule || !newRule.name.trim()}>
                  {savingRule ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                  Save rule
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShowAddRule(false)}>Cancel</Button>
              </div>
            </div>
          )}

          {customRules.length === 0 && !showAddRule ? (
            <p className="text-sm text-muted-foreground py-2">
              No custom rules yet. Add one to extend signal detection with your own keywords.
            </p>
          ) : (
            <div className="space-y-2">
              {customRules.map((rule) => (
                <div key={rule.id} className="flex items-center justify-between py-2 px-3 rounded-lg border bg-muted/20 text-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <button onClick={() => handleToggleRule(rule.id, rule.active)} className="flex-shrink-0 text-muted-foreground hover:text-foreground" title={rule.active ? 'Disable' : 'Enable'}>
                      {rule.active ? <ToggleRight className="h-5 w-5 text-emerald-500" /> : <ToggleLeft className="h-5 w-5" />}
                    </button>
                    <div className="min-w-0">
                      <p className="font-medium truncate">{rule.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {rule.signal_type} · {rule.keywords.slice(0, 3).join(', ')}{rule.keywords.length > 3 ? ` +${rule.keywords.length - 3}` : ''}
                        {rule.regex ? ' · regex' : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={rule.signal_type === 'escalation' ? 'destructive' : rule.signal_type === 'risk' ? 'outline' : 'secondary'} className="text-xs">
                      {rule.signal_type}
                    </Badge>
                    <button onClick={() => handleDeleteRule(rule.id)} className="text-muted-foreground hover:text-red-600 transition-colors">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── SLA Response Time Rules ── */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Clock className="h-5 w-5" />
                SLA response time rules
              </CardTitle>
              <CardDescription>
                Get alerted when emails go unanswered beyond your SLA window. Checked every 30 minutes.
              </CardDescription>
            </div>
            <Button size="sm" onClick={() => setShowAddSlaRule((v) => !v)}>
              <Plus className="h-4 w-4 mr-1" />Add SLA rule
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {showAddSlaRule && (
            <div className="rounded-lg border p-4 space-y-3 bg-muted/20">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Rule name</Label>
                  <Input
                    placeholder="e.g. 24-hour response SLA"
                    value={newSlaRule.name}
                    onChange={(e) => setNewSlaRule((r) => ({ ...r, name: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Response window (hours)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={720}
                    value={newSlaRule.window_hours}
                    onChange={(e) => setNewSlaRule((r) => ({ ...r, window_hours: Math.max(1, parseInt(e.target.value) || 24) }))}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Applies to</Label>
                  <select
                    className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm"
                    value={newSlaRule.applies_to}
                    onChange={(e) => setNewSlaRule((r) => ({ ...r, applies_to: e.target.value }))}
                  >
                    <option value="all">All emails</option>
                    <option value="escalation">Escalation signals only</option>
                    <option value="risk">Risk signals only</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label>Alert email (optional — defaults to project owner)</Label>
                  <Input
                    type="email"
                    placeholder="manager@company.com"
                    value={newSlaRule.alert_email}
                    onChange={(e) => setNewSlaRule((r) => ({ ...r, alert_email: e.target.value }))}
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={handleAddSlaRule} disabled={savingSlaRule || !newSlaRule.name.trim()}>
                  {savingSlaRule ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                  Save rule
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShowAddSlaRule(false)}>Cancel</Button>
              </div>
            </div>
          )}

          {slaRules.length === 0 && !showAddSlaRule ? (
            <p className="text-sm text-muted-foreground py-2">
              No SLA rules yet. Add one to get notified when emails go unanswered.
            </p>
          ) : (
            <div className="space-y-2">
              {slaRules.map((rule) => (
                <div key={rule.id} className="flex items-center justify-between py-2 px-3 rounded-lg border bg-muted/20 text-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      onClick={() => handleToggleSlaRule(rule.id, rule.active)}
                      className="flex-shrink-0 text-muted-foreground hover:text-foreground"
                      title={rule.active ? 'Disable' : 'Enable'}
                    >
                      {rule.active
                        ? <ToggleRight className="h-5 w-5 text-emerald-500" />
                        : <ToggleLeft className="h-5 w-5" />}
                    </button>
                    <div className="min-w-0">
                      <p className="font-medium truncate">{rule.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {rule.window_hours}h window ·{' '}
                        {rule.applies_to === 'all' ? 'all emails' : `${rule.applies_to} signals`}
                        {rule.alert_email && ` · alert → ${rule.alert_email}`}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => handleDeleteSlaRule(rule.id)}
                    className="text-muted-foreground hover:text-red-600 ml-3 flex-shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Health Thresholds & Alerts ── */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5" />
            Health thresholds &amp; alerts
          </CardTitle>
          <CardDescription>
            Configure how health scores are computed and who gets notified when an account turns RED.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="health_window_days">Analysis window (days)</Label>
              <Input
                id="health_window_days"
                type="number"
                min={1}
                max={90}
                value={healthSettings.health_window_days}
                onChange={(e) => setHealthSettings((s) => ({ ...s, health_window_days: Math.max(1, Math.min(90, parseInt(e.target.value) || 7)) }))}
              />
              <p className="text-xs text-muted-foreground">Rolling window of email data to analyse</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="escalation_amber">Amber threshold (escalations)</Label>
              <Input
                id="escalation_amber"
                type="number"
                min={1}
                max={20}
                value={healthSettings.escalation_amber_threshold}
                onChange={(e) => setHealthSettings((s) => ({ ...s, escalation_amber_threshold: Math.max(1, Math.min(20, parseInt(e.target.value) || 3)) }))}
              />
              <p className="text-xs text-muted-foreground">Escalation count triggers AMBER</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="escalation_red">Red threshold (escalations)</Label>
              <Input
                id="escalation_red"
                type="number"
                min={1}
                max={50}
                value={healthSettings.escalation_red_threshold}
                onChange={(e) => setHealthSettings((s) => ({ ...s, escalation_red_threshold: Math.max(1, Math.min(50, parseInt(e.target.value) || 5)) }))}
              />
              <p className="text-xs text-muted-foreground">Escalation count triggers RED</p>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="alert_emails" className="flex items-center gap-1"><Bell className="h-3.5 w-3.5" />Alert recipients</Label>
            <Input
              id="alert_emails"
              placeholder="manager@company.com, team@company.com"
              value={healthSettings.alert_emails}
              onChange={(e) => setHealthSettings((s) => ({ ...s, alert_emails: e.target.value }))}
            />
            <p className="text-xs text-muted-foreground">Comma-separated emails to notify when health turns RED.</p>
          </div>

          {/* Weekly digest toggle */}
          <div className="flex items-center justify-between rounded-lg border px-4 py-3 bg-muted/20">
            <div>
              <p className="text-sm font-medium flex items-center gap-2">
                <Mail className="h-4 w-4 text-blue-500" />
                Weekly digest email
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Receive a Monday morning summary of this account&apos;s health, signals, and open actions.
              </p>
            </div>
            <button
              onClick={handleToggleDigest}
              disabled={togglingDigest}
              className="ml-4 flex-shrink-0"
              title={digestEnabled ? 'Disable weekly digest' : 'Enable weekly digest'}
            >
              {togglingDigest
                ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                : digestEnabled
                  ? <ToggleRight className="h-7 w-7 text-emerald-500" />
                  : <ToggleLeft className="h-7 w-7 text-muted-foreground" />
              }
            </button>
          </div>

          <div className="border-t pt-4 space-y-3">
            <p className="text-sm font-medium flex items-center gap-2"><Bell className="h-4 w-4" />Webhook integrations</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="slack_webhook">Slack incoming webhook</Label>
                <Input
                  id="slack_webhook"
                  type="url"
                  placeholder="https://hooks.slack.com/services/..."
                  value={webhookSettings.slack_webhook_url}
                  onChange={(e) => setWebhookSettings((s) => ({ ...s, slack_webhook_url: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="teams_webhook">Microsoft Teams webhook</Label>
                <Input
                  id="teams_webhook"
                  type="url"
                  placeholder="https://outlook.office.com/webhook/..."
                  value={webhookSettings.teams_webhook_url}
                  onChange={(e) => setWebhookSettings((s) => ({ ...s, teams_webhook_url: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="orbit_workflows" className="flex items-center gap-2"><Zap className="h-3.5 w-3.5" />Orbit workflow trigger IDs</Label>
              <Input
                id="orbit_workflows"
                placeholder="wf-id-1, wf-id-2"
                value={webhookSettings.orbit_workflow_ids}
                onChange={(e) => setWebhookSettings((s) => ({ ...s, orbit_workflow_ids: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">Comma-separated Orbit workflow IDs to trigger on RED health.</p>
            </div>
          </div>
          <Button onClick={handleSaveHealthSettings} disabled={savingSettings}>
            {savingSettings ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Save &amp; recompute health
          </Button>
        </CardContent>
      </Card>

      {/* ── Health History Chart ── */}
      {healthHistory.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" />
              Health score history
            </CardTitle>
            <CardDescription>
              Health score over time (last 30 computations). Reference lines at 0.66 (amber) and 0.33 (red).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-[200px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={healthHistory.map((h) => ({
                    date: h.computed_at?.slice(0, 16).replace('T', ' ') ?? '',
                    score: h.score_numeric ?? 0,
                    status: h.score ?? 'green',
                  }))}
                  margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" className="opacity-50" />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                  <YAxis domain={[0, 1]} tick={{ fontSize: 10 }} />
                  <ReferenceLine y={0.66} stroke="#d97706" strokeDasharray="3 3" label={{ value: 'Amber', position: 'right', fontSize: 10, fill: '#d97706' }} />
                  <ReferenceLine y={0.33} stroke="#dc2626" strokeDasharray="3 3" label={{ value: 'Red', position: 'right', fontSize: 10, fill: '#dc2626' }} />
                  <Tooltip
                    contentStyle={{ fontSize: 11 }}
                    formatter={(v: number) => [Number(v).toFixed(2), 'Score']}
                    labelFormatter={(d) => `Date: ${d}`}
                  />
                  <Line
                    type="monotone"
                    dataKey="score"
                    stroke="hsl(var(--primary))"
                    strokeWidth={2}
                    dot={(p) => {
                      const s = p.payload?.status ?? 'green';
                      const fill = s === 'green' ? '#10b981' : s === 'amber' ? '#d97706' : '#dc2626';
                      return <circle cx={p.cx} cy={p.cy} r={3} fill={fill} stroke="none" />;
                    }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Ingest History ── */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="h-5 w-5" />
            Ingest history
          </CardTitle>
          <CardDescription>Last 10 ingestion runs for this project.</CardDescription>
        </CardHeader>
        <CardContent>
          {ingestLog.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">No ingest runs yet. Click &quot;Ingest emails&quot; to start.</p>
          ) : (
            <div className="space-y-2">
              {ingestLog.map((run) => (
                <div key={run.id} className="flex items-center justify-between py-2 px-3 rounded-lg bg-muted/50 text-sm">
                  <div className="flex items-center gap-3">
                    <span className={`inline-block w-2 h-2 rounded-full ${run.status === 'success' ? 'bg-emerald-500' : run.status === 'running' ? 'bg-amber-500 animate-pulse' : 'bg-red-500'}`} />
                    <div>
                      <p className="font-medium capitalize">{run.status}</p>
                      {run.error_message && (
                        <p className="text-xs text-red-600 max-w-sm truncate">{run.error_message}</p>
                      )}
                    </div>
                  </div>
                  <div className="text-right text-xs text-muted-foreground">
                    {run.status === 'success' && <p>+{run.new_count} new · {run.skipped_count} skipped</p>}
                    <p>{formatDate(run.started_at)}</p>
                    {formatDuration(run.started_at, run.completed_at) && <p>{formatDuration(run.started_at, run.completed_at)}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Ingested Emails ── */}
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Mail className="h-5 w-5" />
                Ingested emails
              </CardTitle>
              <CardDescription>
                {emails.length}{hasMoreEmails ? '+' : ''} email{emails.length !== 1 ? 's' : ''} stored. Click any email to see signals and sentiment.
              </CardDescription>
            </div>
            <div className="relative flex-shrink-0 w-56">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
              <input
                type="text"
                placeholder="Search subject or sender…"
                className="w-full h-9 rounded-md border border-input bg-background pl-8 pr-3 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                value={emailSearch}
                onChange={(e) => setEmailSearch(e.target.value)}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {contactEmailFilter && (
            <div className="mb-3 flex items-center gap-2 text-xs bg-muted/40 rounded-lg px-3 py-2">
              <span className="text-muted-foreground">Showing emails from:</span>
              <span className="font-medium">{contactEmailFilter}</span>
              <button onClick={() => setContactEmailFilter(null)} className="ml-auto text-muted-foreground hover:text-red-600">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {emails.length === 0 ? (
            <p className="text-muted-foreground text-sm py-4">
              No emails yet. Click &quot;Ingest emails&quot; to fetch from {project.connectorId === 'outlook' ? 'Outlook' : 'Gmail'}.
            </p>
          ) : (
            <div className="space-y-2 max-h-[400px] overflow-auto">
              {emails
                .filter((e) => !contactEmailFilter || e.sender_email === contactEmailFilter)
                .filter((e) => {
                  if (!emailSearch.trim()) return true;
                  const q = emailSearch.toLowerCase();
                  return (
                    (e.subject || '').toLowerCase().includes(q) ||
                    (e.sender_email || '').toLowerCase().includes(q) ||
                    (e.sender_name || '').toLowerCase().includes(q)
                  );
                })
                .map((e) => (
                <div
                  key={e.id}
                  className="flex items-center justify-between py-2 px-3 rounded-lg bg-muted/50 hover:bg-muted/70 cursor-pointer transition-colors"
                  onClick={() => handleOpenEmail(e.id)}
                >
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <p className="font-medium text-sm truncate">{e.subject || '(no subject)'}</p>
                    <p className="text-xs text-muted-foreground">
                      {e.sender_name || e.sender_email || 'Unknown'} · {formatDate(e.received_at)}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground flex-shrink-0 ml-2" />
                </div>
              ))}
            </div>
          )}
          {hasMoreEmails && !emailSearch.trim() && (
            <div className="mt-3 flex justify-center">
              <Button
                variant="outline"
                size="sm"
                onClick={handleLoadMoreEmails}
                disabled={loadingMoreEmails}
              >
                {loadingMoreEmails
                  ? <><Loader2 className="h-3.5 w-3.5 animate-spin mr-2" />Loading…</>
                  : 'Load more emails'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Email Thread Drill-Down Slide Panel ── */}
      {selectedEmailId && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/40" onClick={handleCloseEmail} />
          <div className="relative z-10 w-full max-w-xl bg-background shadow-2xl flex flex-col h-full overflow-hidden">
            <div className="flex items-center justify-between p-4 border-b">
              <h2 className="font-semibold flex items-center gap-2">
                <Mail className="h-4 w-4" />
                Email detail
              </h2>
              <button onClick={handleCloseEmail} className="text-muted-foreground hover:text-foreground">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {loadingEmail ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : emailDetail ? (
                <>
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-base">{String(emailDetail.email.subject || '(no subject)')}</p>
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-shrink-0 text-xs h-7"
                        onClick={() => { setShowReply((v) => !v); setReplySent(false); }}
                      >
                        <Mail className="h-3 w-3 mr-1" />Reply
                      </Button>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      From: {String(emailDetail.email.sender_name || emailDetail.email.sender_email || 'Unknown')}
                    </p>
                    <p className="text-xs text-muted-foreground">{formatDate(emailDetail.email.received_at as string)}</p>
                  </div>

                  {/* Reply compose area */}
                  {showReply && (
                    <div className="rounded-lg border p-3 space-y-2 bg-muted/20">
                      <p className="text-xs font-medium text-muted-foreground">
                        Reply to: {String(emailDetail.email.sender_email || '')}
                      </p>
                      <textarea
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-ring"
                        rows={4}
                        placeholder="Type your reply..."
                        value={replyBody}
                        onChange={(e) => setReplyBody(e.target.value)}
                      />
                      <div className="flex gap-2">
                        <Button size="sm" onClick={handleSendReply} disabled={sendingReply || !replyBody.trim()}>
                          {sendingReply ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Mail className="h-3 w-3 mr-1" />}
                          Send reply
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setShowReply(false)}>Cancel</Button>
                      </div>
                    </div>
                  )}
                  {replySent && (
                    <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 dark:bg-emerald-950/20 px-3 py-2 text-sm text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" />Reply sent successfully.
                    </div>
                  )}

                  {emailDetail.sentiment && (
                    <div className="flex items-center gap-2">
                      <Badge variant={emailDetail.sentiment.label === 'positive' ? 'secondary' : emailDetail.sentiment.label === 'negative' ? 'destructive' : 'outline'}>
                        {emailDetail.sentiment.label} ({emailDetail.sentiment.score.toFixed(2)})
                      </Badge>
                      {emailDetail.sentiment.velocity_delta != null && (
                        <span className="text-xs text-muted-foreground">
                          Δ {emailDetail.sentiment.velocity_delta > 0 ? '+' : ''}{emailDetail.sentiment.velocity_delta.toFixed(2)} vs prev
                        </span>
                      )}
                    </div>
                  )}

                  {emailDetail.signals.length > 0 && (
                    <div>
                      <p className="text-sm font-medium mb-2 flex items-center gap-1">
                        <AlertTriangle className="h-4 w-4 text-amber-500" />
                        Signals ({emailDetail.signals.length})
                      </p>
                      <div className="space-y-2">
                        {emailDetail.signals.map((s) => (
                          <div key={s.id} className="rounded-md bg-muted/50 px-3 py-2 text-sm">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 flex-wrap">
                                <Badge variant={s.signal_type === 'escalation' ? 'destructive' : s.signal_type === 'risk' ? 'outline' : 'secondary'} className="text-xs">
                                  {s.signal_type}: {s.subtype}
                                </Badge>
                                <span className="text-xs text-muted-foreground">{Math.round(s.confidence * 100)}% confidence</span>
                              </div>
                              <div className="flex items-center gap-1 flex-shrink-0">
                                {crmConnectorId && (
                                  <button
                                    onClick={() => handlePushToCrm(s.id)}
                                    disabled={crmPushing === s.id}
                                    className="p-1 rounded hover:bg-blue-100 dark:hover:bg-blue-950 text-muted-foreground hover:text-blue-600 transition-colors"
                                    title="Push to Salesforce as Task"
                                  >
                                    {crmPushing === s.id
                                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      : <CloudUpload className="h-3.5 w-3.5" />}
                                  </button>
                                )}
                                <button
                                  onClick={() => api.patch(`/v1/pulse/projects/${id}/signals/${s.id}/feedback`, { feedback: 'correct' }).then(() => fetchData())}
                                  className="p-1 rounded hover:bg-emerald-100 dark:hover:bg-emerald-950 text-muted-foreground hover:text-emerald-600 transition-colors"
                                  title="Correct signal"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  onClick={() => api.patch(`/v1/pulse/projects/${id}/signals/${s.id}/feedback`, { feedback: 'false_positive' }).then(() => fetchData())}
                                  className="p-1 rounded hover:bg-red-100 dark:hover:bg-red-950 text-muted-foreground hover:text-red-600 transition-colors"
                                  title="False positive"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                            {s.snippet && <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{s.snippet}</p>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {emailDetail.thread.length > 1 && (
                    <div>
                      <p className="text-sm font-medium mb-2">Thread ({emailDetail.thread.length} emails)</p>
                      <div className="space-y-1">
                        {emailDetail.thread.map((t) => (
                          <div
                            key={t.id}
                            className={`flex items-center justify-between py-1.5 px-2 rounded text-xs cursor-pointer hover:bg-muted/70 ${t.id === selectedEmailId ? 'bg-muted font-medium' : ''}`}
                            onClick={() => t.id !== selectedEmailId && handleOpenEmail(t.id)}
                          >
                            <span className="truncate">{t.subject || '(no subject)'} · {t.sender_email}</span>
                            <span className="text-muted-foreground flex-shrink-0 ml-2">{formatDate(t.received_at).slice(0, 10)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <p className="text-sm font-medium mb-2">Body</p>
                    <div className="rounded-md border bg-muted/30 p-3 text-sm whitespace-pre-wrap max-h-[300px] overflow-y-auto font-mono text-xs leading-relaxed">
                      {String(emailDetail.email.body_plain || '(no content)')}
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Failed to load email.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── AI Chat Floating Button ── */}
      <button
        onClick={() => setChatOpen(true)}
        className="fixed bottom-6 right-6 z-40 flex items-center gap-2 rounded-full bg-primary text-primary-foreground shadow-lg px-4 py-3 text-sm font-medium hover:opacity-90 transition-all"
        title="Ask AI about this project"
      >
        <MessageSquare className="h-4 w-4" />
        <span className="hidden sm:inline">Ask AI</span>
      </button>

      {/* ── AI Chat Panel ── */}
      {chatOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/30" onClick={() => setChatOpen(false)} />
          <div className="relative z-10 w-full max-w-md bg-background shadow-2xl flex flex-col h-full">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b flex-shrink-0">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-primary" />
                <div>
                  <h2 className="font-semibold text-sm">AI Chat</h2>
                  <p className="text-xs text-muted-foreground">{project.name} · Ask about emails, signals, risks</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleIndexEmails}
                  disabled={chatIndexing}
                  className="flex items-center gap-1.5 text-xs px-2 py-1 rounded border border-input hover:bg-muted transition-colors"
                  title="Index emails into AI memory for better answers"
                >
                  {chatIndexing
                    ? <Loader2 className="h-3 w-3 animate-spin" />
                    : <Database className="h-3 w-3" />}
                  {chatIndexed ? 'Re-index' : 'Index emails'}
                </button>
                <button onClick={() => setChatOpen(false)} className="text-muted-foreground hover:text-foreground">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {chatMessages.length === 0 && (
                <div className="text-center py-8 space-y-2">
                  <MessageSquare className="h-10 w-10 text-muted-foreground mx-auto opacity-40" />
                  <p className="text-sm text-muted-foreground">Ask anything about this project&apos;s emails and signals.</p>
                  <p className="text-xs text-muted-foreground">Examples:</p>
                  <div className="space-y-1">
                    {[
                      'What escalations happened this week?',
                      'Who sent the most urgent emails?',
                      'Are there any budget concerns?',
                      'Summarise the latest risks',
                    ].map((q) => (
                      <button
                        key={q}
                        onClick={() => setChatQuery(q)}
                        className="block w-full text-xs text-left px-3 py-1.5 rounded-md border border-input hover:bg-muted transition-colors"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {chatMessages.map((m, i) => {
                const isLastAssistant = m.role === 'assistant' && i === chatMessages.length - 1;
                const isStreaming = isLastAssistant && chatStreaming;
                return (
                  <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    {m.role === 'user' ? (
                      <div className="max-w-[85%] rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm leading-relaxed bg-primary text-primary-foreground">
                        {m.content}
                      </div>
                    ) : (
                      <div className="max-w-[92%] rounded-2xl rounded-tl-sm px-4 py-3 bg-muted text-foreground">
                        {m.content === '' && isStreaming ? (
                          <span className="flex items-center gap-1.5 text-muted-foreground">
                            <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60 animate-bounce" style={{ animationDelay: '0ms' }} />
                            <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60 animate-bounce" style={{ animationDelay: '150ms' }} />
                            <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60 animate-bounce" style={{ animationDelay: '300ms' }} />
                          </span>
                        ) : (
                          <ReactMarkdown
                            remarkPlugins={[remarkGfm]}
                            components={{
                              h1: ({ children }) => <p className="text-sm font-bold mt-3 mb-1 first:mt-0">{children}</p>,
                              h2: ({ children }) => <p className="text-sm font-semibold mt-3 mb-1 first:mt-0">{children}</p>,
                              h3: ({ children }) => <p className="text-sm font-semibold mt-2 mb-0.5 first:mt-0 text-muted-foreground">{children}</p>,
                              p: ({ children }) => <p className="text-sm leading-relaxed my-1 first:mt-0 last:mb-0">{children}</p>,
                              ul: ({ children }) => <ul className="text-sm my-1 pl-4 space-y-0.5 list-disc">{children}</ul>,
                              ol: ({ children }) => <ol className="text-sm my-1 pl-4 space-y-0.5 list-decimal">{children}</ol>,
                              li: ({ children }) => <li className="text-sm leading-relaxed">{children}</li>,
                              strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
                              em: ({ children }) => <em className="italic opacity-80">{children}</em>,
                              code: ({ children, className }) => className
                                ? <code className="block bg-background/60 border border-border/40 text-xs font-mono p-2 rounded-md my-1 whitespace-pre-wrap break-all">{children}</code>
                                : <code className="bg-background/60 border border-border/40 text-xs font-mono px-1 py-0.5 rounded">{children}</code>,
                              blockquote: ({ children }) => <blockquote className="border-l-2 border-muted-foreground/30 pl-3 italic opacity-80 my-1">{children}</blockquote>,
                              hr: () => <hr className="border-border/30 my-2" />,
                              a: ({ href, children }) => <a href={href} className="text-primary underline underline-offset-2 hover:opacity-80" target="_blank" rel="noopener noreferrer">{children}</a>,
                            }}
                          >
                            {m.content + (isStreaming ? '▌' : '')}
                          </ReactMarkdown>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {chatLoading && !chatStreaming && (
                <div className="flex justify-start">
                  <div className="bg-muted rounded-2xl rounded-tl-sm px-4 py-3 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60 animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60 animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60 animate-bounce" style={{ animationDelay: '300ms' }} />
                  </div>
                </div>
              )}
              <div ref={chatBottomRef} />
            </div>

            {/* Input */}
            <div className="border-t p-3 flex-shrink-0">
              {chatMessages.length > 0 && (
                <button
                  onClick={() => {
                    setChatMessages([]);
                    try { localStorage.removeItem(`pulse_chat_${id}`); } catch {}
                  }}
                  className="text-xs text-muted-foreground hover:text-foreground mb-2 block"
                >
                  Clear conversation
                </button>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  className="flex-1 h-9 rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                  placeholder="Ask about signals, risks, emails…"
                  value={chatQuery}
                  onChange={(e) => setChatQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSendChat()}
                  disabled={chatLoading}
                />
                <Button
                  size="sm"
                  onClick={handleSendChat}
                  disabled={chatLoading || !chatQuery.trim()}
                  className="px-3"
                >
                  {chatLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
