'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useSession } from 'next-auth/react';
import {
  Search,
  Plus,
  Trash2,
  Globe,
  FileText,
  Loader2,
  CheckCircle,
  AlertCircle,
  Clock,
  Database,
  BookOpen,
  Layers,
  RefreshCw,
  Upload,
  File,
  Bot,
  ArrowLeft,
  Send,
  ChevronDown,
  ChevronRight,
  User,
  Zap,
  Play,
  Webhook,
  Sparkles,
  X,
  Cloud,
  BarChart2,
  TrendingUp,
  Activity,
  Pencil,
  Download,
  Mail,
  FolderOpen,
  GitBranch,
  Plug,
  MessageCircle,
  Key,
  ExternalLink,
  LayoutGrid,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useApi } from '@/hooks/useApi';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

// ---------- Types ----------

interface DataSource {
  id: string;
  name: string;
  source_type: 'url' | 'text' | 'file' | 'salesforce' | 'notion' | 'confluence' | 'jira' | 'github' | 'hubspot' | 'outlook' | 'sharepoint' | 'google_sheets' | 'gmail';
  status: 'pending' | 'indexing' | 'indexed' | 'error';
  document_count: number;
  error_message?: string;
  last_synced_at?: string;
  sync_schedule: 'none' | 'daily' | 'weekly';
  next_sync_at?: string;
  workspace_id?: string | null;
  created_at: string;
}

interface OrbitWorkspace {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
}

interface SFObject {
  object_api_name: string;
  object_label: string;
  record_count: number;
}

interface SFOrg {
  id: string;
  org_name: string;
  instance_url?: string;
  objects: SFObject[];
  source?: 'shift' | 'connector';
}

interface SearchResult {
  content: string;
  source_name: string;
  source_id: string;
  source_type: string;
  score: number;
}

interface AskTurn {
  question: string;
  answer: string;
  sources: string[];
  chunks: SearchResult[];
  suggestions: string[];
}

interface OrbitAgent {
  id: string;
  name: string;
  description?: string;
  instructions: string;
  tools?: string[]; // e.g. ['search','http','jira','github'] for tool-calling mode
  source_ids?: string[] | string; // data source id(s) this agent searches (for RAG)
  salesforce_org_id?: string | null; // connected org from Connect Org (for Salesforce tool)
  connector_instance_ids?: { jira?: string; github?: string } | null; // connector instance IDs for Jira/GitHub tools
  status: 'active' | 'draft';
  created_at: string;
}

interface AgentStep {
  step: string;
  detail: string;
  tokens?: any;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  steps?: AgentStep[];
  sources?: string[];
}

interface WorkflowStepConfig {
  type: 'search' | 'transform' | 'agent' | 'webhook' | 'http' | 'salesforce' | 'condition' | 'workflow' | 'loop';
  label: string;
  config: Record<string, string>;
}

interface Workflow {
  id: string;
  name: string;
  description?: string;
  trigger_type: 'manual';
  steps: string; // JSON
  status: 'active' | 'draft';
  created_at: string;
}

interface WorkflowStepOutput {
  step: number;
  type: string;
  label: string;
  input: string;
  output: string;
  error?: string;
}

interface Article {
  id: string;
  title: string;
  content: string;
  tags: string; // JSON array string
  status: 'draft' | 'published';
  vector_indexed: number;
  created_at: string;
  updated_at: string;
}

interface OrbitAnalytics {
  sources: {
    total: number;
    indexed: number;
    indexing: number;
    error: number;
    pending: number;
    total_chunks: number;
    by_type: { type: string; count: number; chunks: number }[];
  };
  platform: {
    agents: number;
    workflows: number;
    articles: number;
    published_articles: number;
  };
  searches: {
    last_24h: number;
    last_7d: number;
    last_30d: number;
    daily: { date: string; count: number }[];
    top_queries: { query: string; count: number; avg_results: number }[];
    zero_result_queries: { query: string; count: number }[];
  };
  token_usage?: {
    input_tokens: number;
    output_tokens: number;
    total_tokens: number;
    cost_usd: number;
    call_count: number;
  };
  recent_jobs: {
    id: string;
    status: string;
    processed_chunks: number;
    total_chunks: number;
    error_message?: string;
    started_at: string;
    completed_at?: string;
    source_name: string;
    source_type: string;
  }[];
}

// ---------- Helpers ----------

function SourceTypeIcon({ type }: { type: string }) {
  if (type === 'url') return <Globe className="h-4 w-4 text-blue-500" />;
  if (type === 'file') return <Upload className="h-4 w-4 text-amber-500" />;
  if (type === 'salesforce') return <Cloud className="h-4 w-4 text-sky-500" />;
  if (type === 'notion') return <BookOpen className="h-4 w-4 text-gray-700 dark:text-gray-300" />;
  if (type === 'confluence') return <Database className="h-4 w-4 text-blue-600" />;
  if (type === 'jira') return <Zap className="h-4 w-4 text-amber-500" />;
  if (type === 'github') return <GitBranch className="h-4 w-4 text-slate-600" />;
  if (type === 'google_sheets') return <LayoutGrid className="h-4 w-4 text-green-600" />;
  if (type === 'gmail') return <Mail className="h-4 w-4 text-red-600" />;
  if (type === 'hubspot') return <BarChart2 className="h-4 w-4 text-orange-500" />;
  if (type === 'outlook') return <Mail className="h-4 w-4 text-sky-600" />;
  if (type === 'sharepoint') return <FolderOpen className="h-4 w-4 text-emerald-600" />;
  return <FileText className="h-4 w-4 text-violet-500" />;
}

function StatusBadge({ status }: { status: DataSource['status'] }) {
  if (status === 'indexed')
    return (
      <Badge variant="outline" className="gap-1 border-emerald-500/40 text-emerald-600 text-xs">
        <CheckCircle className="h-3 w-3" />
        Indexed
      </Badge>
    );
  if (status === 'indexing')
    return (
      <Badge variant="outline" className="gap-1 border-blue-500/40 text-blue-600 text-xs">
        <Loader2 className="h-3 w-3 animate-spin" />
        Indexing
      </Badge>
    );
  if (status === 'error')
    return (
      <Badge variant="outline" className="gap-1 border-red-500/40 text-red-600 text-xs">
        <AlertCircle className="h-3 w-3" />
        Error
      </Badge>
    );
  return (
    <Badge variant="outline" className="gap-1 border-amber-500/40 text-amber-600 text-xs">
      <Clock className="h-3 w-3" />
      Pending
    </Badge>
  );
}

function formatDate(iso?: string) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function StepsList({ steps }: { steps: AgentStep[] }) {
  const [open, setOpen] = useState(false);
  if (!steps || steps.length === 0) return null;
  return (
    <div className="mt-2">
      <button
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        {steps.length} reasoning step{steps.length !== 1 ? 's' : ''}
      </button>
      {open && (
        <div className="mt-1.5 space-y-1 pl-4 border-l-2 border-border/60">
          {steps.map((s, i) => (
            <p key={i} className="text-xs text-muted-foreground leading-relaxed">
              <span className="font-mono text-muted-foreground/60 mr-1">{s.step}:</span>
              {s.detail}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

const STEP_TYPE_META: Record<string, { label: string; icon: React.ElementType; color: string }> = {
  search: { label: 'Knowledge Search', icon: Search, color: 'text-blue-500' },
  transform: { label: 'LLM Transform', icon: Sparkles, color: 'text-violet-500' },
  agent: { label: 'Agent Step', icon: Bot, color: 'text-emerald-500' },
  condition: { label: 'Condition (if/else)', icon: Zap, color: 'text-orange-500' },
  workflow: { label: 'Run workflow', icon: GitBranch, color: 'text-indigo-500' },
  webhook: { label: 'Webhook', icon: Webhook, color: 'text-amber-500' },
  http: { label: 'HTTP Request', icon: Globe, color: 'text-sky-500' },
  salesforce: { label: 'Salesforce', icon: Cloud, color: 'text-cyan-500' },
};

function StepTypeIcon({ type }: { type: string }) {
  const meta = STEP_TYPE_META[type];
  if (!meta) return <Zap className="h-4 w-4 text-muted-foreground" />;
  const Icon = meta.icon;
  return <Icon className={`h-4 w-4 ${meta.color}`} />;
}

function newStep(type: WorkflowStepConfig['type'] = 'search'): WorkflowStepConfig {
  const defaults: Record<string, Record<string, string>> = {
    search: { query: '{{input}}', limit: '5' },
    transform: { prompt: 'Summarize the following:\n\n{{steps.0.output}}' },
    agent: { message: '{{input}}', instructions: '', agent_id: '' },
    condition: { expression: '{{steps.0.output}}', operator: 'not_empty', value: '' },
    workflow: { workflow_id: '', trigger_input: '{{input}}' },
    webhook: { url: '', method: 'POST', payload: '{"data": "{{steps.0.output}}"}' },
    http: { url: '', method: 'POST', payload: '{}', headers: '{}' },
    salesforce: { org_id: '', action: 'query', object: 'Account', soql: '', record_id: '', data: '{}' },
  };
  return { type, label: STEP_TYPE_META[type]?.label ?? type, config: defaults[type] ?? {} };
}

// ---------- Page ----------

export default function OrbitPage() {
  const { data: session } = useSession();
  const { apiFetch, apiStream, isReady } = useApi();
  const searchParams = useSearchParams();

  const [activeTab, setActiveTab] = useState(() => searchParams.get('tab') || 'search');

  // Search
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [searchSourceFilter, setSearchSourceFilter] = useState<string>('all');
  const [searchAskSourceIds, setSearchAskSourceIds] = useState<string[]>([]);
  const [searchWorkspaceId, _setSearchWorkspaceId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const s = localStorage.getItem('orbit_workspace_scope');
      return s || null;
    } catch { return null; }
  });
  const setSearchWorkspaceId = useCallback((id: string | null) => {
    _setSearchWorkspaceId(id);
    try {
      if (id) localStorage.setItem('orbit_workspace_scope', id);
      else localStorage.removeItem('orbit_workspace_scope');
    } catch {}
  }, []);
  const [searchMode, setSearchMode] = useState<'search' | 'ask'>('search');

  // Ask mode state (multi-turn conversation)
  const [asking, setAsking] = useState(false);
  const [streamingAskTurn, setStreamingAskTurn] = useState<{ question: string; answer: string } | null>(null);
  const [askHistory, setAskHistory] = useState<AskTurn[]>([]);
  const [askError, setAskError] = useState('');
  const [askExpandedIndex, setAskExpandedIndex] = useState<number | null>(null);

  // Data sources
  const [sources, setSources] = useState<DataSource[]>([]);
  const [workspaces, setWorkspaces] = useState<OrbitWorkspace[]>([]);
  const [loadingSources, setLoadingSources] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  // Add source dialog
  const [dialogOpen, setDialogOpen] = useState(false);
  const [addName, setAddName] = useState('');
  const [addType, setAddType] = useState<'url' | 'text' | 'file' | 'salesforce' | 'notion' | 'confluence' | 'jira' | 'github' | 'hubspot' | 'outlook' | 'sharepoint' | 'google_sheets' | 'gmail'>('url');
  const [addWorkspaceId, setAddWorkspaceId] = useState<string | null>(null);
  const [addUrl, setAddUrl] = useState('');
  const [addContent, setAddContent] = useState('');
  const [addFile, setAddFile] = useState<globalThis.File | null>(null);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');

  // Salesforce connector
  const [sfOrgs, setSFOrgs] = useState<SFOrg[]>([]);
  const [loadingSFOrgs, setLoadingSFOrgs] = useState(false);
  const [connectorSfObjects, setConnectorSfObjects] = useState<SFObject[]>([]);
  const [connectorSfObjectsError, setConnectorSfObjectsError] = useState<string | null>(null);
  const [loadingConnectorSfObjects, setLoadingConnectorSfObjects] = useState(false);
  const [addSFOrgId, setAddSFOrgId] = useState('');
  const [addSFObjects, setAddSFObjects] = useState<string[]>([]);
  const [addSFFieldNames, setAddSFFieldNames] = useState<Record<string, string[]>>({});
  const [addSFFieldPickerObj, setAddSFFieldPickerObj] = useState<{ objectName: string; objectLabel: string } | null>(null);
  const [addSFFieldsList, setAddSFFieldsList] = useState<{ name: string; label: string }[]>([]);
  const [addSFLoadingFields, setAddSFLoadingFields] = useState(false);
  const [addSFFieldsExpanded, setAddSFFieldsExpanded] = useState(false);
  const [fieldPickerSelected, setFieldPickerSelected] = useState<string[]>([]);

  // Notion connector
  const [addNotionToken, setAddNotionToken] = useState('');
  const [addNotionUrl, setAddNotionUrl] = useState('');
  const [addNotionMode, setAddNotionMode] = useState<'page' | 'database'>('page');

  // Confluence connector
  const [addConfluenceBaseUrl, setAddConfluenceBaseUrl] = useState('');
  const [addConfluenceEmail, setAddConfluenceEmail] = useState('');
  const [addConfluenceToken, setAddConfluenceToken] = useState('');
  const [addConfluenceSpaces, setAddConfluenceSpaces] = useState('');
  const [addConfluenceCql, setAddConfluenceCql] = useState('');

  // Jira connector
  const [addJiraBaseUrl, setAddJiraBaseUrl] = useState('');
  const [addJiraEmail, setAddJiraEmail] = useState('');
  const [addJiraToken, setAddJiraToken] = useState('');
  const [addJiraJql, setAddJiraJql] = useState('order by updated DESC');
  const [addJiraUseConnector, setAddJiraUseConnector] = useState(false);
  const [addJiraConnectorInstanceId, setAddJiraConnectorInstanceId] = useState('');
  // GitHub connector (always uses connector instance)
  const [addGitHubConnectorInstanceId, setAddGitHubConnectorInstanceId] = useState('');
  const [addGitHubOwner, setAddGitHubOwner] = useState('');
  const [addGitHubRepo, setAddGitHubRepo] = useState('');
  const [addGoogleSheetsConnectorInstanceId, setAddGoogleSheetsConnectorInstanceId] = useState('');
  const [addGoogleSheetsSpreadsheetId, setAddGoogleSheetsSpreadsheetId] = useState('');
  const [addGoogleSheetsRange, setAddGoogleSheetsRange] = useState('Sheet1!A:Z');
  const [addGmailConnectorInstanceId, setAddGmailConnectorInstanceId] = useState('');
  const [addGmailQuery, setAddGmailQuery] = useState('is:inbox');
  const [addGmailMaxResults, setAddGmailMaxResults] = useState('200');

  // HubSpot connector
  const [addHubSpotApiKey, setAddHubSpotApiKey] = useState('');
  const [addHubSpotObjects, setAddHubSpotObjects] = useState<string[]>(['contacts', 'companies', 'deals']);

  // Polling for active jobs
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Agents
  const [agents, setAgents] = useState<OrbitAgent[]>([]);
  const [loadingAgents, setLoadingAgents] = useState(true);
  const [selectedAgent, setSelectedAgent] = useState<OrbitAgent | null>(null);
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [agentRunning, setAgentRunning] = useState(false);
  const [thinkingPhase, setThinkingPhase] = useState('');
  const [agentError, setAgentError] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const [embedOpen, setEmbedOpen] = useState(false);
  const [agentApiKeys, setAgentApiKeys] = useState<{ id: string; name: string; created_at: string }[]>([]);
  const [newApiKey, setNewApiKey] = useState<string | null>(null);
  const [creatingKey, setCreatingKey] = useState(false);

  // Create agent dialog
  const [createAgentOpen, setCreateAgentOpen] = useState(false);
  const [newAgentName, setNewAgentName] = useState('');
  const [newAgentDesc, setNewAgentDesc] = useState('');
  const [newAgentInstructions, setNewAgentInstructions] = useState('');
  const [newAgentTools, setNewAgentTools] = useState<string[]>([]);
  const [newAgentSourceIds, setNewAgentSourceIds] = useState<string[]>([]);
  const [newAgentSalesforceOrgId, setNewAgentSalesforceOrgId] = useState<string>('');
  const [newAgentJiraInstanceId, setNewAgentJiraInstanceId] = useState<string>('');
  const [newAgentGitHubInstanceId, setNewAgentGitHubInstanceId] = useState<string>('');
  const [agentConnectedOrgs, setAgentConnectedOrgs] = useState<{ id: string; org_name: string }[]>([]);
  const [creatingAgent, setCreatingAgent] = useState(false);
  const [createAgentError, setCreateAgentError] = useState('');
  const [deletingAgentId, setDeletingAgentId] = useState<string | null>(null);

  // Edit agent dialog
  const [editAgentOpen, setEditAgentOpen] = useState(false);
  const [editingAgent, setEditingAgent] = useState<OrbitAgent | null>(null);
  const [editAgentName, setEditAgentName] = useState('');
  const [editAgentDesc, setEditAgentDesc] = useState('');
  const [editAgentInstructions, setEditAgentInstructions] = useState('');
  const [editAgentTools, setEditAgentTools] = useState<string[]>([]);
  const [editAgentSourceIds, setEditAgentSourceIds] = useState<string[]>([]);
  const [editAgentSalesforceOrgId, setEditAgentSalesforceOrgId] = useState<string>('');
  const [editAgentJiraInstanceId, setEditAgentJiraInstanceId] = useState<string>('');
  const [editAgentGitHubInstanceId, setEditAgentGitHubInstanceId] = useState<string>('');
  const [savingAgent, setSavingAgent] = useState(false);
  const [editAgentError, setEditAgentError] = useState('');

  // Workflows
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [loadingWorkflows, setLoadingWorkflows] = useState(true);
  const [deletingWorkflowId, setDeletingWorkflowId] = useState<string | null>(null);

  // Create / Edit workflow dialog
  const [createWorkflowOpen, setCreateWorkflowOpen] = useState(false);
  const [editingWorkflow, setEditingWorkflow] = useState<Workflow | null>(null);
  const [wfName, setWfName] = useState('');
  const [wfDesc, setWfDesc] = useState('');
  const [wfSteps, setWfSteps] = useState<WorkflowStepConfig[]>([newStep('search')]);
  const [importWorkflowJson, setImportWorkflowJson] = useState('');
  const [importWorkflowError, setImportWorkflowError] = useState('');
  const [creatingWorkflow, setCreatingWorkflow] = useState(false);
  const [createWorkflowError, setCreateWorkflowError] = useState('');
  const [wfSfOrgs, setWfSfOrgs] = useState<SFOrg[]>([]);

  // Articles (Knowledge Base)
  const [articles, setArticles] = useState<Article[]>([]);
  const [loadingArticles, setLoadingArticles] = useState(true);
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);
  const [editingArticle, setEditingArticle] = useState<Article | null>(null);
  const [articleTitle, setArticleTitle] = useState('');
  const [articleContent, setArticleContent] = useState('');
  const [articleTags, setArticleTags] = useState('');
  const [savingArticle, setSavingArticle] = useState(false);
  const [articleDialogOpen, setArticleDialogOpen] = useState(false);
  const [deletingArticleId, setDeletingArticleId] = useState<string | null>(null);
  const [publishingArticleId, setPublishingArticleId] = useState<string | null>(null);
  // AI generation
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);
  const [generateTopic, setGenerateTopic] = useState('');
  const [generateUseKB, setGenerateUseKB] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState('');

  // Analytics
  const [analytics, setAnalytics] = useState<OrbitAnalytics | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [activity, setActivity] = useState<{ id: string; action: string; resource_type: string; resource_id: string; details: Record<string, unknown>; created_at: string }[]>([]);
  const [microsoftMessage, setMicrosoftMessage] = useState<{ type: 'success' | 'error'; text?: string } | null>(null);

  // Export dataset (Analytics tab)
  const [exportSourceIds, setExportSourceIds] = useState<string[]>([]);
  const [exportLimit, setExportLimit] = useState(10000);
  const [exportFormat, setExportFormat] = useState<'json' | 'jsonl' | 'csv'>('jsonl');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Connectors (Orbit tab)
  const [connectorDefs, setConnectorDefs] = useState<{ id: string; name: string; description: string; icon: string; category: string; actionsCount: number }[]>([]);
  const [connectorInstances, setConnectorInstances] = useState<{ id: string; connectorId: string; connectorName?: string; name: string; isActive: boolean; lastTestedAt?: string }[]>([]);
  const [loadingConnectors, setLoadingConnectors] = useState(false);

  // Indexing history (Data Sources tab)
  const [indexingJobs, setIndexingJobs] = useState<{ id: string; source_id: string; status: string; processed_chunks: number; total_chunks: number; error_message?: string; started_at: string; completed_at?: string; source_name?: string }[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [jobsExpanded, setJobsExpanded] = useState(false);

  // Indexed content viewer
  const [viewChunksSource, setViewChunksSource] = useState<DataSource | null>(null);
  const [chunksForSource, setChunksForSource] = useState<{ text: string; source_id: string }[]>([]);
  const [loadingChunks, setLoadingChunks] = useState(false);

  // Run workflow dialog
  const [runWorkflowTarget, setRunWorkflowTarget] = useState<Workflow | null>(null);
  const [runInput, setRunInput] = useState('');
  const [runningWorkflow, setRunningWorkflow] = useState(false);
  const [runOutputs, setRunOutputs] = useState<WorkflowStepOutput[] | null>(null);
  const [runError, setRunError] = useState('');

  // ---------- Data sources ----------

  const loadSources = useCallback(async () => {
    if (!isReady) return;
    try {
      const data = await apiFetch('/api/orbit/data-sources');
      setSources(data.sources || []);
    } catch (e) {
      console.error('Failed to load Orbit sources', e);
    } finally {
      setLoadingSources(false);
    }
  }, [apiFetch, isReady]);

  const loadWorkspaces = useCallback(async () => {
    if (!isReady) return;
    try {
      const data = await apiFetch('/api/orbit/workspaces');
      setWorkspaces(data.workspaces || []);
    } catch {
      setWorkspaces([]);
    }
  }, [apiFetch, isReady]);

  useEffect(() => {
    if (isReady) {
      loadSources();
      loadWorkspaces();
    }
  }, [isReady, loadSources, loadWorkspaces]);

  useEffect(() => {
    if (workspaces.length > 0 && searchWorkspaceId && !workspaces.some((w) => w.id === searchWorkspaceId)) {
      setSearchWorkspaceId(null);
    }
  }, [workspaces, searchWorkspaceId, setSearchWorkspaceId]);

  useEffect(() => {
    const microsoft = searchParams.get('microsoft');
    if (!microsoft || !isReady) return;
    if (microsoft === 'success') {
      setMicrosoftMessage({ type: 'success' });
      loadSources();
    } else if (microsoft === 'error') {
      setMicrosoftMessage({ type: 'error', text: searchParams.get('message') || 'Microsoft connection failed.' });
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('microsoft');
    url.searchParams.delete('message');
    window.history.replaceState({}, '', url.pathname + url.search);
  }, [searchParams, isReady, loadSources]);

  const loadJobs = useCallback(async () => {
    if (!isReady) return;
    setLoadingJobs(true);
    try {
      const data = await apiFetch('/api/orbit/jobs');
      const jobs = (data.jobs || []).map((j: any) => ({
        ...j,
        source_name: j.source_name || sources.find((s) => s.id === j.source_id)?.name || 'Unknown',
      }));
      setIndexingJobs(jobs);
    } catch (e) {
      console.error('Failed to load indexing jobs', e);
    } finally {
      setLoadingJobs(false);
    }
  }, [apiFetch, isReady, sources]);

  const loadAgentApiKeys = useCallback(async (agentId: string) => {
    try {
      const data = await apiFetch(`/api/orbit/agents/${agentId}/api-keys`);
      setAgentApiKeys(data.api_keys || []);
    } catch (e) {
      setAgentApiKeys([]);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (selectedAgent && embedOpen) loadAgentApiKeys(selectedAgent.id);
  }, [selectedAgent?.id, embedOpen, loadAgentApiKeys]);

  const handleCreateApiKey = async () => {
    if (!selectedAgent || creatingKey) return;
    setCreatingKey(true);
    setNewApiKey(null);
    try {
      const data = await apiFetch(`/api/orbit/agents/${selectedAgent.id}/api-keys`, {
        method: 'POST',
        body: JSON.stringify({ name: 'Embed' }),
      });
      setNewApiKey(data.api_key);
      loadAgentApiKeys(selectedAgent.id);
    } catch (e) {
      console.error('Failed to create API key', e);
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeApiKey = async (keyId: string) => {
    if (!selectedAgent) return;
    try {
      await apiFetch(`/api/orbit/agents/${selectedAgent.id}/api-keys/${keyId}`, { method: 'DELETE' });
      loadAgentApiKeys(selectedAgent.id);
      if (newApiKey) setNewApiKey(null);
    } catch (e) {
      console.error('Failed to revoke key', e);
    }
  };

  const loadWfSfOrgs = useCallback(async () => {
    try {
      const data = await apiFetch('/api/orbit/salesforce-orgs');
      setWfSfOrgs((data.orgs || []).filter((o: any) => !o.id.startsWith('conn:')));
    } catch {
      setWfSfOrgs([]);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (createWorkflowOpen) loadWfSfOrgs();
  }, [createWorkflowOpen, loadWfSfOrgs]);

  const loadChunksForSource = useCallback(async (source: DataSource) => {
    setViewChunksSource(source);
    setLoadingChunks(true);
    setChunksForSource([]);
    try {
      const data = await apiFetch(`/api/orbit/sources/${source.id}/chunks`);
      setChunksForSource(data.chunks || []);
    } catch (e) {
      console.error('Failed to load chunks', e);
      setChunksForSource([]);
    } finally {
      setLoadingChunks(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    const activeSources = sources.filter((s) => s.status === 'indexing');
    if (activeSources.length === 0) {
      if (pollingRef.current) { clearInterval(pollingRef.current); pollingRef.current = null; }
      return;
    }
    if (!pollingRef.current) {
      pollingRef.current = setInterval(async () => {
        try {
          const data = await apiFetch('/api/orbit/data-sources');
          setSources(data.sources || []);
        } catch { /* ignore */ }
      }, 3000);
    }
    return () => {
      if (pollingRef.current) { clearInterval(pollingRef.current); pollingRef.current = null; }
    };
  }, [sources, apiFetch]);

  // ---------- Agents ----------

  const loadAgents = useCallback(async () => {
    if (!isReady) return;
    try {
      const data = await apiFetch('/api/orbit/agents');
      setAgents(data.agents || []);
    } catch (e) { console.error('Failed to load agents', e); }
    finally { setLoadingAgents(false); }
  }, [apiFetch, isReady]);

  useEffect(() => { if (isReady) loadAgents(); }, [isReady, loadAgents]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory]);

  // ---------- Workflows ----------

  const loadWorkflows = useCallback(async () => {
    if (!isReady) return;
    try {
      const data = await apiFetch('/api/orbit/workflows');
      setWorkflows(data.workflows || []);
    } catch (e) { console.error('Failed to load workflows', e); }
    finally { setLoadingWorkflows(false); }
  }, [apiFetch, isReady]);

  useEffect(() => { if (isReady) loadWorkflows(); }, [isReady, loadWorkflows]);

  // ---------- Articles ----------

  const loadArticles = useCallback(async () => {
    if (!isReady) return;
    try {
      const data = await apiFetch('/api/orbit/articles');
      setArticles(data.articles || []);
    } catch (e) { console.error('Failed to load articles', e); }
    finally { setLoadingArticles(false); }
  }, [apiFetch, isReady]);

  useEffect(() => { if (isReady) loadArticles(); }, [isReady, loadArticles]);

  const resetArticleDialog = () => {
    setArticleTitle(''); setArticleContent(''); setArticleTags('');
    setEditingArticle(null);
  };

  const handleSaveArticle = async () => {
    if (!articleTitle.trim()) return;
    setSavingArticle(true);
    try {
      const tags = articleTags.split(',').map((t) => t.trim()).filter(Boolean);
      if (editingArticle) {
        await apiFetch(`/api/orbit/articles/${editingArticle.id}`, {
          method: 'PUT',
          body: JSON.stringify({ title: articleTitle.trim(), content: articleContent, tags }),
        });
      } else {
        await apiFetch('/api/orbit/articles', {
          method: 'POST',
          body: JSON.stringify({ title: articleTitle.trim(), content: articleContent, tags }),
        });
      }
      setArticleDialogOpen(false); resetArticleDialog(); await loadArticles();
    } catch (e: any) {
      console.error('Save article failed', e);
    } finally { setSavingArticle(false); }
  };

  const handleDeleteArticle = async (id: string) => {
    setDeletingArticleId(id);
    try {
      await apiFetch(`/api/orbit/articles/${id}`, { method: 'DELETE' });
      setArticles((prev) => prev.filter((a) => a.id !== id));
      if (selectedArticle?.id === id) setSelectedArticle(null);
    } finally { setDeletingArticleId(null); }
  };

  const handlePublishArticle = async (id: string) => {
    setPublishingArticleId(id);
    try {
      const data = await apiFetch(`/api/orbit/articles/${id}/publish`, { method: 'POST' });
      setArticles((prev) => prev.map((a) => a.id === id ? data.article : a));
      if (selectedArticle?.id === id) setSelectedArticle(data.article);
    } catch (e: any) {
      console.error('Publish failed', e);
    } finally { setPublishingArticleId(null); }
  };

  const handleGenerateArticle = async () => {
    if (!generateTopic.trim()) return;
    setGenerating(true); setGenerateError('');
    try {
      const data = await apiFetch('/api/orbit/articles/generate', {
        method: 'POST',
        body: JSON.stringify({ topic: generateTopic.trim(), use_knowledge_base: generateUseKB }),
      });
      // Pre-fill article dialog with generated content
      setArticleTitle(data.title || generateTopic);
      setArticleContent(data.content || '');
      setArticleTags('');
      setEditingArticle(null);
      setGenerateDialogOpen(false);
      setGenerateTopic('');
      setArticleDialogOpen(true);
    } catch (e: any) {
      setGenerateError(e?.message || 'Generation failed. Check your LLM configuration.');
    } finally { setGenerating(false); }
  };

  const openEditArticle = (article: Article) => {
    setEditingArticle(article);
    setArticleTitle(article.title);
    setArticleContent(article.content);
    try { setArticleTags(JSON.parse(article.tags).join(', ')); } catch { setArticleTags(''); }
    setArticleDialogOpen(true);
  };

  // ---------- Analytics ----------

  const loadAnalytics = useCallback(async () => {
    if (!isReady) return;
    setLoadingAnalytics(true);
    try {
      const data = await apiFetch('/api/orbit/analytics');
      setAnalytics(data);
    } catch (e) { console.error('Failed to load analytics', e); }
    finally { setLoadingAnalytics(false); }
  }, [apiFetch, isReady]);

  const loadActivity = useCallback(async () => {
    if (!isReady) return;
    try {
      const data = await apiFetch('/api/orbit/activity');
      setActivity(data.activities || []);
    } catch {
      setActivity([]);
    }
  }, [apiFetch, isReady]);

  const loadConnectors = useCallback(async () => {
    if (!isReady) return;
    setLoadingConnectors(true);
    try {
      const [defsRes, instRes] = await Promise.all([
        apiFetch('/v1/connectors/definitions').catch(() => ({ connectors: [] })),
        apiFetch('/v1/connectors/instances').catch(() => ({ instances: [] })),
      ]);
      setConnectorDefs((defsRes as { connectors?: Array<{ id: string; name: string; description: string; icon: string; category: string; actionsCount: number }> })?.connectors || []);
      setConnectorInstances((instRes as { instances?: Array<{ id: string; connectorId: string; connectorName?: string; name: string; isActive: boolean; lastTestedAt?: string }> })?.instances || []);
    } catch (e) {
      console.error('Failed to load connectors', e);
    } finally {
      setLoadingConnectors(false);
    }
  }, [apiFetch, isReady]);

  useEffect(() => { if (isReady) loadConnectors(); }, [isReady, loadConnectors]);

  const handleExportDataset = useCallback(async () => {
    if (!isReady) return;
    setExporting(true);
    setExportError(null);
    try {
      if (exportFormat === 'json') {
        const data = await apiFetch('/api/orbit/export-dataset', {
          method: 'POST',
          body: JSON.stringify({
            limit: exportLimit,
            source_ids: exportSourceIds.length > 0 ? exportSourceIds : undefined,
            format: 'json',
          }),
        });
        const blob = new Blob([JSON.stringify(data.chunks || [], null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `orbit-export-${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        const res = await apiFetch('/api/orbit/export-dataset', {
          method: 'POST',
          body: JSON.stringify({
            limit: exportLimit,
            source_ids: exportSourceIds.length > 0 ? exportSourceIds : undefined,
            format: exportFormat,
          }),
          returnRawResponse: true,
        }) as Response;
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `orbit-export-${Date.now()}.${exportFormat === 'jsonl' ? 'jsonl' : 'csv'}`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (e: any) {
      setExportError(e?.message || 'Export failed');
    } finally {
      setExporting(false);
    }
  }, [apiFetch, isReady, exportFormat, exportLimit, exportSourceIds]);

  // ---------- Search + Ask ----------

  const handleAsk = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? searchQuery).trim();
    if (!q) return;
    setAsking(true); setAskError(''); setStreamingAskTurn({ question: q, answer: '' });
    const body = {
      query: q,
      limit: 6,
      history: askHistory.map((h) => ({ question: h.question, answer: h.answer })),
      ...(searchWorkspaceId && { workspace_id: searchWorkspaceId }),
      ...(searchAskSourceIds.length > 0 && { source_ids: searchAskSourceIds }),
    };
    try {
      let finalAnswer = '';
      let sources: string[] = [];
      let chunks: SearchResult[] = [];
      let suggestions: string[] = [];
      try {
        for await (const event of apiStream('/api/orbit/ask/stream', { method: 'POST', body: JSON.stringify(body) })) {
          if (event.type === 'chunk' && event.content) {
            finalAnswer += event.content;
            setStreamingAskTurn((prev) => prev ? { ...prev, answer: finalAnswer } : null);
          } else if (event.type === 'done') {
            finalAnswer = event.answer ?? finalAnswer;
            sources = event.sources ?? [];
            chunks = event.chunks ?? [];
            suggestions = event.suggestions ?? [];
            break;
          } else if (event.type === 'error') {
            throw new Error(event.message || 'Stream error');
          }
        }
      } catch (streamErr: any) {
        const fallback = await apiFetch('/api/orbit/ask', { method: 'POST', body: JSON.stringify(body) }).catch(() => null);
        if (fallback) {
          finalAnswer = fallback.answer || '';
          sources = fallback.sources || [];
          chunks = fallback.chunks || [];
          suggestions = fallback.suggestions || [];
        } else {
          throw streamErr;
        }
      }
      setStreamingAskTurn(null);
      setAskHistory((prev) => [
        ...prev,
        { question: q, answer: finalAnswer, sources, chunks, suggestions },
      ]);
      setSearchQuery('');
      setSearchHistory((prev) => {
        const deduped = [q, ...prev.filter((h) => h !== q)];
        return deduped.slice(0, 8);
      });
    } catch (e: any) {
      setStreamingAskTurn(null);
      setAskError(e?.message || 'Ask failed. Check your LLM configuration in Settings.');
    } finally {
      setAsking(false);
    }
  };

  const handleSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? searchQuery).trim();
    if (!q) return;
    if (overrideQuery) setSearchQuery(overrideQuery);
    setSearching(true);
    setHasSearched(true);
    setSearchSourceFilter('all');
    try {
      const data = await apiFetch('/api/orbit/search', {
        method: 'POST',
        body: JSON.stringify({
          query: q,
          limit: 20,
          ...(searchWorkspaceId && { workspace_id: searchWorkspaceId }),
          ...(searchAskSourceIds.length > 0 && { source_ids: searchAskSourceIds }),
        }),
      });
      setSearchResults(data.results || []);
      // Keep last 8 unique searches
      setSearchHistory((prev) => {
        const deduped = [q, ...prev.filter((h) => h !== q)];
        return deduped.slice(0, 8);
      });
    } catch (e) {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  // ---------- Add data source ----------

  const resetDialog = () => {
    setAddName(''); setAddType('url'); setAddUrl(''); setAddContent(''); setAddFile(null); setAddError('');
    setAddWorkspaceId(null);
    setAddJiraUseConnector(false); setAddJiraConnectorInstanceId('');
    setAddGitHubConnectorInstanceId(''); setAddGitHubOwner(''); setAddGitHubRepo('');
    setAddGoogleSheetsConnectorInstanceId(''); setAddGoogleSheetsSpreadsheetId(''); setAddGoogleSheetsRange('Sheet1!A:Z');
    setAddSFOrgId(''); setAddSFObjects([]); setAddSFFieldNames({}); setConnectorSfObjects([]);
    setAddSFFieldPickerObj(null); setAddSFFieldsList([]);
    setAddNotionToken(''); setAddNotionUrl(''); setAddNotionMode('page');
    setAddConfluenceBaseUrl(''); setAddConfluenceEmail(''); setAddConfluenceToken(''); setAddConfluenceSpaces(''); setAddConfluenceCql('');
    setAddJiraBaseUrl(''); setAddJiraEmail(''); setAddJiraToken(''); setAddJiraJql('order by updated DESC');
    setAddHubSpotApiKey(''); setAddHubSpotObjects(['contacts', 'companies', 'deals']);
  };

  const loadSFFields = async (objectName: string, objectLabel: string) => {
    if (!addSFOrgId) return;
    setAddSFLoadingFields(true);
    setAddSFFieldPickerObj({ objectName, objectLabel });
    setAddSFFieldsList([]);
    try {
      const data = await apiFetch(
        `/api/orbit/salesforce-orgs/${addSFOrgId}/objects/${encodeURIComponent(objectName)}/fields`
      );
      setAddSFFieldsList(data.fields || []);
    } catch {
      setAddSFFieldsList([]);
    } finally {
      setAddSFLoadingFields(false);
    }
  };

  const applySFFieldSelection = (objectName: string, selected: string[]) => {
    setAddSFFieldNames((prev) => {
      const next = { ...prev };
      if (selected.length === 0) {
        delete next[objectName];
      } else {
        next[objectName] = selected;
      }
      return next;
    });
    setAddSFFieldPickerObj(null);
  };

  useEffect(() => {
    if (addSFFieldPickerObj) {
      const existing = addSFFieldNames[addSFFieldPickerObj.objectName];
      if (existing && existing.length > 0) {
        setFieldPickerSelected(existing);
      } else {
        setFieldPickerSelected(addSFFieldsList.map((f) => f.name));
      }
    }
  }, [addSFFieldPickerObj?.objectName, addSFFieldsList]);

  const loadSFOrgs = async () => {
    if (!isReady) return;
    setLoadingSFOrgs(true);
    try {
      const data = await apiFetch('/api/orbit/salesforce-orgs');
      setSFOrgs(data.orgs || []);
    } catch { /* ignore */ }
    finally { setLoadingSFOrgs(false); }
  };

  useEffect(() => {
    if (!addSFOrgId.startsWith('conn:') || !isReady) {
      setConnectorSfObjects([]);
      setConnectorSfObjectsError(null);
      return;
    }
    const instanceId = addSFOrgId.slice(5);
    setLoadingConnectorSfObjects(true);
    setConnectorSfObjectsError(null);
    apiFetch(`/api/orbit/connector-instances/${instanceId}/salesforce-objects`)
      .then((data: { objects?: SFObject[]; error?: string }) => {
        if (data.error) {
          setConnectorSfObjectsError(data.error);
          setConnectorSfObjects([]);
        } else {
          setConnectorSfObjects(data.objects || []);
        }
      })
      .catch((err: { message?: string }) => {
        setConnectorSfObjectsError(err?.message || 'Failed to load objects');
        setConnectorSfObjects([]);
      })
      .finally(() => setLoadingConnectorSfObjects(false));
  }, [addSFOrgId, isReady]);

  const handleAddSource = async () => {
    if (!addName.trim()) { setAddError('Please provide a name.'); return; }
    if (addType === 'url' && !addUrl.trim()) { setAddError('Please provide a URL.'); return; }
    if (addType === 'text' && !addContent.trim()) { setAddError('Please provide text content.'); return; }
    if (addType === 'file' && !addFile) { setAddError('Please select a file.'); return; }
    if (addType === 'salesforce') {
      if (!addSFOrgId) { setAddError('Please select a Salesforce org.'); return; }
      if (addSFObjects.length === 0) { setAddError('Please select at least one object to index.'); return; }
    }
    if (addType === 'notion') {
      if (!addNotionToken.trim()) { setAddError('Please provide a Notion integration token.'); return; }
      if (!addNotionUrl.trim()) { setAddError('Please provide the Notion page or database URL.'); return; }
    }
    if (addType === 'confluence') {
      if (!addConfluenceBaseUrl.trim()) { setAddError('Please provide Confluence base URL.'); return; }
      if (!addConfluenceEmail.trim()) { setAddError('Please provide Confluence email.'); return; }
      if (!addConfluenceToken.trim()) { setAddError('Please provide Confluence API token.'); return; }
      if (!addConfluenceSpaces.trim() && !addConfluenceCql.trim()) { setAddError('Provide space keys (comma-separated) or CQL query.'); return; }
    }
    if (addType === 'jira') {
      if (addJiraUseConnector) {
        if (!addJiraConnectorInstanceId) { setAddError('Please select a Jira connector instance.'); return; }
      } else {
        if (!addJiraBaseUrl.trim()) { setAddError('Please provide Jira base URL.'); return; }
        if (!addJiraEmail.trim()) { setAddError('Please provide Jira email.'); return; }
        if (!addJiraToken.trim()) { setAddError('Please provide Jira API token.'); return; }
      }
    }
    if (addType === 'github') {
      if (!addGitHubConnectorInstanceId) { setAddError('Please select a GitHub connector instance.'); return; }
      if (!addGitHubOwner.trim()) { setAddError('Please provide owner.'); return; }
      if (!addGitHubRepo.trim()) { setAddError('Please provide repository name.'); return; }
    }
    if (addType === 'google_sheets') {
      if (!addGoogleSheetsConnectorInstanceId) { setAddError('Please select a Google Sheets connector instance.'); return; }
      if (!addGoogleSheetsSpreadsheetId.trim()) { setAddError('Please provide Spreadsheet ID.'); return; }
      if (!addGoogleSheetsRange.trim()) { setAddError('Please provide range (e.g. Sheet1!A:Z).'); return; }
    }
    if (addType === 'gmail') {
      if (!addGmailConnectorInstanceId) { setAddError('Please select a Gmail connector instance.'); return; }
      if (!addGmailQuery.trim()) { setAddError('Please provide a Gmail search query.'); return; }
    }
    if (addType === 'hubspot') {
      if (!addHubSpotApiKey.trim()) { setAddError('Please provide HubSpot API key (private app token).'); return; }
    }
    if (addType === 'outlook' || addType === 'sharepoint') {
      // No extra validation; we only need name. User will sign in with Microsoft after.
    }
    setAdding(true); setAddError('');
    try {
      let config: Record<string, string | string[] | number>;
      if (addType === 'url') {
        config = { url: addUrl.trim() };
      } else if (addType === 'text') {
        config = { content: addContent.trim() };
      } else if (addType === 'salesforce') {
        config = addSFOrgId.startsWith('conn:')
          ? {
              connector_instance_id: addSFOrgId.slice(5),
              objects: JSON.stringify(addSFObjects),
              ...(Object.keys(addSFFieldNames).length > 0 && { field_names_by_object: JSON.stringify(addSFFieldNames) }),
            } as Record<string, string>
          : {
              org_id: addSFOrgId,
              objects: JSON.stringify(addSFObjects),
              ...(Object.keys(addSFFieldNames).length > 0 && { field_names_by_object: JSON.stringify(addSFFieldNames) }),
            };
      } else if (addType === 'notion') {
        config =
          addNotionMode === 'database'
            ? { api_key: addNotionToken.trim(), database_url: addNotionUrl.trim() }
            : { api_key: addNotionToken.trim(), page_url: addNotionUrl.trim() };
      } else if (addType === 'confluence') {
        config = {
          base_url: addConfluenceBaseUrl.trim(),
          email: addConfluenceEmail.trim(),
          api_token: addConfluenceToken.trim(),
          ...(addConfluenceCql.trim()
            ? { cql: addConfluenceCql.trim() }
            : { space_keys: addConfluenceSpaces.split(/,\s*/).filter(Boolean) }),
        };
      } else if (addType === 'jira') {
        config = addJiraUseConnector
          ? {
              connector_instance_id: addJiraConnectorInstanceId,
              jql: addJiraJql.trim() || 'order by updated DESC',
              max_results: 200,
            } as Record<string, string | number>
          : {
              base_url: addJiraBaseUrl.trim(),
              email: addJiraEmail.trim(),
              api_token: addJiraToken.trim(),
              jql: addJiraJql.trim() || 'order by updated DESC',
              max_results: 200,
            };
      } else if (addType === 'github') {
        config = {
          connector_instance_id: addGitHubConnectorInstanceId,
          owner: addGitHubOwner.trim(),
          repo: addGitHubRepo.trim(),
          max_results: 200,
        } as Record<string, string | number>;
      } else if (addType === 'google_sheets') {
        config = {
          connector_instance_id: addGoogleSheetsConnectorInstanceId,
          spreadsheet_id: addGoogleSheetsSpreadsheetId.trim(),
          range: addGoogleSheetsRange.trim(),
        } as Record<string, string>;
      } else if (addType === 'gmail') {
        config = {
          connector_instance_id: addGmailConnectorInstanceId,
          query: addGmailQuery.trim() || 'is:inbox',
          max_results: Math.min(500, Math.max(20, parseInt(addGmailMaxResults, 10) || 200)),
        } as Record<string, string | number>;
      } else if (addType === 'hubspot') {
        config = {
          api_key: addHubSpotApiKey.trim(),
          object_types: addHubSpotObjects.length ? addHubSpotObjects : ['contacts', 'companies', 'deals'],
        };
      } else if (addType === 'outlook' || addType === 'sharepoint') {
        config = {};
      } else {
        const file = addFile!;
        const arrayBuffer = await file.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
        config = { filename: file.name, content_base64: btoa(binary) };
      }
      const data = await apiFetch('/api/orbit/data-sources', {
        method: 'POST',
        body: JSON.stringify({
          name: addName.trim(),
          source_type: addType,
          config,
          ...(addWorkspaceId && { workspace_id: addWorkspaceId }),
        }),
      }) as { source?: { id: string }; needs_oauth?: boolean; auth_url?: string };
      if (data?.needs_oauth && data?.auth_url) {
        setDialogOpen(false);
        resetDialog();
        window.location.href = data.auth_url;
        return;
      }
      setDialogOpen(false); resetDialog(); await loadSources();
    } catch (e: any) {
      setAddError(e?.message || 'Failed to add data source.');
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await apiFetch(`/api/orbit/data-sources/${id}`, { method: 'DELETE' });
      setSources((prev) => prev.filter((s) => s.id !== id));
    } finally { setDeletingId(null); }
  };

  const handleSync = async (id: string) => {
    setSyncingId(id);
    try {
      await apiFetch(`/api/orbit/data-sources/${id}/sync`, { method: 'POST' });
      setSources((prev) => prev.map((s) => s.id === id ? { ...s, status: 'indexing' } : s));
    } catch (e: any) {
      console.error('Sync failed', e);
    } finally {
      setSyncingId(null);
    }
  };

  const handleScheduleChange = async (id: string, schedule: 'none' | 'daily' | 'weekly') => {
    try {
      const data = await apiFetch(`/api/orbit/data-sources/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ sync_schedule: schedule }),
      });
      setSources((prev) => prev.map((s) => s.id === id ? data.source : s));
    } catch (e: any) {
      console.error('Schedule update failed', e);
    }
  };

  const handleSourceWorkspaceChange = async (id: string, workspaceId: string | null) => {
    try {
      const data = await apiFetch(`/api/orbit/data-sources/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ workspace_id: workspaceId }),
      });
      setSources((prev) => prev.map((s) => s.id === id ? data.source : s));
    } catch (e: any) {
      console.error('Workspace update failed', e);
    }
  };

  // ---------- Agents ----------

  const resetCreateAgent = () => {
    setNewAgentName(''); setNewAgentDesc(''); setNewAgentInstructions(''); setNewAgentTools([]); setNewAgentSourceIds([]); setNewAgentSalesforceOrgId(''); setNewAgentJiraInstanceId(''); setNewAgentGitHubInstanceId(''); setCreateAgentError('');
  };

  const loadAgentConnectedOrgs = useCallback(async () => {
    try {
      const data = (await apiFetch('/api/orbit/salesforce-orgs')) as { orgs: { id: string; org_name: string }[] };
      setAgentConnectedOrgs((data.orgs || []).filter((o) => !o.id.startsWith('conn:')));
    } catch {
      setAgentConnectedOrgs([]);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (createAgentOpen || editAgentOpen) {
      loadAgentConnectedOrgs();
      loadConnectors();
    }
  }, [createAgentOpen, editAgentOpen, loadAgentConnectedOrgs, loadConnectors]);

  useEffect(() => {
    if (dialogOpen && (addType === 'jira' || addType === 'github') && connectorInstances.length === 0 && !loadingConnectors) {
      loadConnectors();
    }
  }, [dialogOpen, addType, connectorInstances.length, loadingConnectors, loadConnectors]);

  const toggleAgentTool = (tool: string) => {
    setNewAgentTools((prev) => prev.includes(tool) ? prev.filter((t) => t !== tool) : [...prev, tool]);
  };

  const openEditAgent = (agent: OrbitAgent, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingAgent(agent);
    setEditAgentName(agent.name);
    setEditAgentDesc(agent.description ?? '');
    setEditAgentInstructions(agent.instructions ?? '');
    const t = agent.tools;
    setEditAgentTools(Array.isArray(t) ? t : (typeof t === 'string' ? (() => { try { const p = JSON.parse(t); return Array.isArray(p) ? p : []; } catch { return []; } })() : []));
    const raw = (agent as any).source_ids;
    const ids = Array.isArray(raw) ? raw : (typeof raw === 'string' ? (() => { try { const p = JSON.parse(raw); return Array.isArray(p) ? p : []; } catch { return []; } })() : []);
    setEditAgentSourceIds(ids.filter((id: unknown) => typeof id === 'string'));
    setEditAgentSalesforceOrgId((agent as any).salesforce_org_id ?? '');
    const cids = (agent as any).connector_instance_ids;
    setEditAgentJiraInstanceId(cids?.jira ?? '');
    setEditAgentGitHubInstanceId(cids?.github ?? '');
    setEditAgentError('');
    setEditAgentOpen(true);
  };

  const toggleEditAgentTool = (tool: string) => {
    setEditAgentTools((prev) => prev.includes(tool) ? prev.filter((t) => t !== tool) : [...prev, tool]);
  };

  const handleSaveEditAgent = async () => {
    if (!editingAgent || !editAgentName.trim()) { setEditAgentError('Name is required.'); return; }
    if (editAgentTools.includes('jira') && !editAgentJiraInstanceId) { setEditAgentError('Please select a Jira connector instance.'); return; }
    if (editAgentTools.includes('github') && !editAgentGitHubInstanceId) { setEditAgentError('Please select a GitHub connector instance.'); return; }
    setSavingAgent(true); setEditAgentError('');
    try {
      await apiFetch(`/api/orbit/agents/${editingAgent.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editAgentName.trim(),
          description: editAgentDesc.trim(),
          instructions: editAgentInstructions.trim(),
          tools: editAgentTools,
          source_ids: editAgentSourceIds,
          salesforce_org_id: editAgentTools.includes('salesforce') && editAgentSalesforceOrgId ? editAgentSalesforceOrgId : null,
          connector_instance_ids: {
            jira: editAgentTools.includes('jira') && editAgentJiraInstanceId ? editAgentJiraInstanceId : undefined,
            github: editAgentTools.includes('github') && editAgentGitHubInstanceId ? editAgentGitHubInstanceId : undefined,
          },
        }),
      });
      setEditAgentOpen(false); setEditingAgent(null); await loadAgents();
      if (selectedAgent?.id === editingAgent.id) setSelectedAgent(null);
    } catch (e: any) {
      setEditAgentError(e?.message || 'Failed to save.');
    } finally { setSavingAgent(false); }
  };

  const handleCreateAgent = async () => {
    if (!newAgentName.trim()) { setCreateAgentError('Please provide a name.'); return; }
    const hasSalesforce = newAgentTools.includes('salesforce');
    if (hasSalesforce && !newAgentSalesforceOrgId) {
      setCreateAgentError('Please select a connected org (from Connect Org) for this Salesforce agent.');
      return;
    }
    const hasJira = newAgentTools.includes('jira');
    if (hasJira && !newAgentJiraInstanceId) {
      setCreateAgentError('Please select a Jira connector instance.');
      return;
    }
    const hasGitHub = newAgentTools.includes('github');
    if (hasGitHub && !newAgentGitHubInstanceId) {
      setCreateAgentError('Please select a GitHub connector instance.');
      return;
    }
    const hasSearch = newAgentTools.includes('search');
    const indexedSources = sources.filter((s) => s.status === 'indexed');
    if (hasSearch && indexedSources.length > 0 && newAgentSourceIds.length === 0) {
      setCreateAgentError('Please select a data source when using Search knowledge base.');
      return;
    }
    if (!hasSalesforce && !hasSearch && indexedSources.length > 0 && newAgentSourceIds.length === 0) {
      setCreateAgentError('Please select a data source for this agent.');
      return;
    }
    setCreatingAgent(true); setCreateAgentError('');
    try {
      await apiFetch('/api/orbit/agents', {
        method: 'POST',
        body: JSON.stringify({
          name: newAgentName.trim(),
          description: newAgentDesc.trim(),
          instructions: newAgentInstructions.trim(),
          tools: newAgentTools,
          source_ids: newAgentSourceIds,
          salesforce_org_id: hasSalesforce && newAgentSalesforceOrgId ? newAgentSalesforceOrgId : null,
          connector_instance_ids: {
            jira: hasJira && newAgentJiraInstanceId ? newAgentJiraInstanceId : undefined,
            github: hasGitHub && newAgentGitHubInstanceId ? newAgentGitHubInstanceId : undefined,
          },
        }),
      });
      setCreateAgentOpen(false); resetCreateAgent(); await loadAgents();
    } catch (e: any) {
      setCreateAgentError(e?.message || 'Failed to create agent.');
    } finally { setCreatingAgent(false); }
  };

  const handleDeleteAgent = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeletingAgentId(id);
    try {
      await apiFetch(`/api/orbit/agents/${id}`, { method: 'DELETE' });
      setAgents((prev) => prev.filter((a) => a.id !== id));
      if (selectedAgent?.id === id) setSelectedAgent(null);
    } finally { setDeletingAgentId(null); }
  };

  const handleAgentSend = async () => {
    if (!chatInput.trim() || !selectedAgent || agentRunning) return;
    const userMsg = chatInput.trim();
    setChatInput(''); setAgentError('');
    const history = chatHistory.map((m) => ({ role: m.role, content: m.content }));
    setChatHistory((prev) => [...prev, { role: 'user', content: userMsg }]);
    setChatHistory((prev) => [...prev, { role: 'assistant', content: '', steps: [], sources: [] }]);
    setAgentRunning(true);
    setThinkingPhase('Thinking…');
    const controller = new AbortController();
    const timeoutMs = 120_000;
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const runStreamUrl = `/api/orbit/agents/${selectedAgent.id}/run/stream`;
    const runUrl = `/api/orbit/agents/${selectedAgent.id}/run`;
    const body = JSON.stringify({ message: userMsg, history });

    try {
      let streamedContent = '';
      try {
        for await (const event of apiStream(runStreamUrl, {
          method: 'POST',
          body,
          signal: controller.signal,
        })) {
          if (event?.type === 'status' && event.message) {
            setThinkingPhase(event.message);
          } else if (event?.type === 'chunk' && event.content) {
            streamedContent += event.content;
            setChatHistory((prev) => {
              const next = [...prev];
              const last = next[next.length - 1];
              next[next.length - 1] = { ...last, content: streamedContent };
              return next;
            });
          } else if (event?.type === 'done') {
            setChatHistory((prev) => {
              const next = [...prev];
              next[next.length - 1] = {
                ...next[next.length - 1],
                content: event.answer ?? streamedContent,
                steps: event.steps || [],
                sources: event.sources || [],
              };
              return next;
            });
          } else if (event?.type === 'error') {
            throw new Error(event.message || 'Agent error');
          }
        }
      } catch (streamErr: any) {
        if (streamErr?.name === 'AbortError') throw streamErr;
        // Fallback to non-streaming if stream fails
        const data = await apiFetch(runUrl, { method: 'POST', body });
        setChatHistory((prev) => {
          const next = [...prev];
          next[next.length - 1] = {
            ...next[next.length - 1],
            content: data.answer || '(No response)',
            steps: data.steps || [],
            sources: data.sources || [],
          };
          return next;
        });
      }
    } catch (e: any) {
      const isTimeout = e?.name === 'AbortError';
      setAgentError(isTimeout
        ? 'Request took too long. The AI service may be slow or unreachable. Try again or check that the AI service is running.'
        : (e?.message || 'Agent failed. Check your LLM configuration in Settings.'));
      setChatHistory((prev) => prev.slice(0, -1));
    } finally {
      clearTimeout(timeoutId);
      setAgentRunning(false);
      setThinkingPhase('');
    }
  };

  // ---------- Workflows ----------

  const resetCreateWorkflow = () => {
    setEditingWorkflow(null); setWfName(''); setWfDesc(''); setWfSteps([newStep('search')]); setCreateWorkflowError('');
    setImportWorkflowJson(''); setImportWorkflowError('');
  };

  const openEditWorkflow = (wf: Workflow, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingWorkflow(wf);
    setWfName(wf.name);
    setWfDesc(wf.description ?? '');
    try {
      const steps: WorkflowStepConfig[] = JSON.parse(wf.steps || '[]');
      setWfSteps(steps.length ? steps.map((s) => ({ ...newStep((s.type || 'search') as WorkflowStepConfig['type']), ...s })) : [newStep('search')]);
    } catch {
      setWfSteps([newStep('search')]);
    }
    setCreateWorkflowError('');
    setCreateWorkflowOpen(true);
  };

  const handleCreateWorkflow = async () => {
    if (!wfName.trim()) { setCreateWorkflowError('Please provide a name.'); return; }
    if (wfSteps.length === 0) { setCreateWorkflowError('Add at least one step.'); return; }
    setCreatingWorkflow(true); setCreateWorkflowError('');
    try {
      if (editingWorkflow) {
        await apiFetch(`/api/orbit/workflows/${editingWorkflow.id}`, {
          method: 'PUT',
          body: JSON.stringify({ name: wfName.trim(), description: wfDesc.trim(), steps: wfSteps }),
        });
      } else {
        await apiFetch('/api/orbit/workflows', {
          method: 'POST',
          body: JSON.stringify({ name: wfName.trim(), description: wfDesc.trim(), steps: wfSteps }),
        });
      }
      setCreateWorkflowOpen(false); resetCreateWorkflow(); await loadWorkflows();
    } catch (e: any) {
      setCreateWorkflowError(e?.message || (editingWorkflow ? 'Failed to save workflow.' : 'Failed to create workflow.'));
    } finally { setCreatingWorkflow(false); }
  };

  const handleDeleteWorkflow = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeletingWorkflowId(id);
    try {
      await apiFetch(`/api/orbit/workflows/${id}`, { method: 'DELETE' });
      setWorkflows((prev) => prev.filter((w) => w.id !== id));
    } finally { setDeletingWorkflowId(null); }
  };

  const handleRunWorkflow = async () => {
    if (!runWorkflowTarget || runningWorkflow) return;
    let steps: WorkflowStepConfig[];
    try {
      steps = JSON.parse(runWorkflowTarget.steps || '[]');
    } catch {
      setRunError('Workflow steps are invalid.');
      return;
    }
    if (!Array.isArray(steps) || steps.length === 0) {
      setRunError('Workflow has no steps.');
      return;
    }
    const errors: string[] = [];
    steps.forEach((s, i) => {
      const label = s.label || s.type || `Step ${i + 1}`;
      const cfg = s.config || {};
      if (s.type === 'search' && !String(cfg.query || '').trim()) errors.push(`${label}: enter a search query.`);
      if (s.type === 'transform' && !String(cfg.prompt || '').trim()) errors.push(`${label}: enter a prompt.`);
      if (s.type === 'agent' && !String(cfg.agent_id || '').trim() && !String(cfg.instructions || '').trim()) errors.push(`${label}: select an agent or add instructions.`);
      if (s.type === 'condition' && !String(cfg.expression || '').trim()) errors.push(`${label}: enter an expression.`);
      if (s.type === 'loop' && !String(cfg.array_expression || '').trim()) errors.push(`${label}: enter an array expression.`);
    });
    if (errors.length > 0) {
      setRunError('Fix before running: ' + errors.join(' '));
      return;
    }
    setRunningWorkflow(true); setRunOutputs(null); setRunError('');
    try {
      const data = await apiFetch(`/api/orbit/workflows/${runWorkflowTarget.id}/run`, {
        method: 'POST',
        body: JSON.stringify({ input: runInput }),
      });
      setRunOutputs(data.step_outputs || []);
    } catch (e: any) {
      setRunError(e?.message || 'Workflow run failed.');
    } finally { setRunningWorkflow(false); }
  };

  // Workflow step editor helpers
  const updateStep = (idx: number, patch: Partial<WorkflowStepConfig>) => {
    setWfSteps((prev) => prev.map((s, i) => i === idx ? { ...s, ...patch } : s));
  };
  const updateStepConfig = (idx: number, key: string, value: string) => {
    setWfSteps((prev) => prev.map((s, i) => i === idx ? { ...s, config: { ...s.config, [key]: value } } : s));
  };
  const removeStep = (idx: number) => setWfSteps((prev) => prev.filter((_, i) => i !== idx));
  const addWfStep = (type: WorkflowStepConfig['type']) => setWfSteps((prev) => [...prev, newStep(type)]);

  const indexedCount = sources.filter((s) => s.status === 'indexed').length;

  // Selected agent's data source(s) for chat header and empty state
  const selectedAgentSourceIds: string[] = !selectedAgent
    ? []
    : (() => {
        const raw = (selectedAgent as any).source_ids;
        if (Array.isArray(raw)) return raw.filter((id: unknown) => typeof id === 'string');
        if (typeof raw === 'string') {
          try { const p = JSON.parse(raw); return Array.isArray(p) ? p.filter((id: unknown) => typeof id === 'string') : []; }
          catch { return []; }
        }
        return [];
      })();
  const selectedAgentSourceCount = selectedAgentSourceIds.length;
  const selectedAgentSourceNames = sources.filter((s) => selectedAgentSourceIds.includes(s.id)).map((s) => s.name);
  const agentSourceLabel = selectedAgentSourceCount > 0
    ? (selectedAgentSourceCount === 1 ? `1 source${selectedAgentSourceNames[0] ? `: ${selectedAgentSourceNames[0]}` : ''}` : `${selectedAgentSourceCount} sources`)
    : (indexedCount > 0 ? `your ${indexedCount} indexed source${indexedCount !== 1 ? 's' : ''}` : null);

  // ---------- Render ----------

  return (
    <div>
      {/* Header */}
      <div className="orbit-page-header px-4 sm:px-6 pt-4 pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 mb-0.5">
              <Search className="h-5 w-5 text-orbit-lime" />
              <h1 className="text-xl sm:text-2xl font-bold text-foreground">Orbit</h1>
            </div>
            <p className="text-muted-foreground text-xs sm:text-sm">
              Where agents, data, workflows, and knowledge move in rhythm.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Database className="h-4 w-4" />
            <span>{indexedCount} source{indexedCount !== 1 ? 's' : ''} indexed</span>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="p-3 sm:p-4 lg:p-6">
        <Tabs value={activeTab} onValueChange={(v) => { setActiveTab(v); setSelectedAgent(null); }}>
          <TabsList className="mb-4 flex flex-wrap h-auto gap-1 py-1">
            <TabsTrigger value="search" className="gap-2">
              <Search className="h-4 w-4" />
              Search
            </TabsTrigger>
            <TabsTrigger value="sources" className="gap-2">
              <Layers className="h-4 w-4" />
              Data Sources
              {sources.length > 0 && (
                <Badge variant="secondary" className="ml-1 text-xs px-1.5 py-0 h-4">{sources.length}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="agents" className="gap-2">
              <Bot className="h-4 w-4" />
              Agents
              {agents.length > 0 && (
                <Badge variant="secondary" className="ml-1 text-xs px-1.5 py-0 h-4">{agents.length}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="workflows" className="gap-2">
              <Zap className="h-4 w-4" />
              Workflows
              {workflows.length > 0 && (
                <Badge variant="secondary" className="ml-1 text-xs px-1.5 py-0 h-4">{workflows.length}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="knowledge" className="gap-2">
              <BookOpen className="h-4 w-4" />
              Knowledge Base
              {articles.length > 0 && (
                <Badge variant="secondary" className="ml-1 text-xs px-1.5 py-0 h-4">{articles.length}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="analytics" className="gap-2" onClick={() => { if (!analytics && !loadingAnalytics) loadAnalytics(); loadActivity(); }}>
              <BarChart2 className="h-4 w-4" />
              Analytics
            </TabsTrigger>
            <TabsTrigger value="connectors" className="gap-2" onClick={() => { if (connectorDefs.length === 0 && !loadingConnectors) loadConnectors(); }}>
              <Plug className="h-4 w-4" />
              Connectors
              {connectorInstances.length > 0 && (
                <Badge variant="secondary" className="ml-1 text-xs px-1.5 py-0 h-4">{connectorInstances.length}</Badge>
              )}
            </TabsTrigger>
          </TabsList>

          {/* ── Search Tab ── */}
          <TabsContent value="search">
            <div className="max-w-3xl space-y-4">
              {/* Mode toggle */}
              <div className="flex items-center gap-1 p-1 bg-muted/40 rounded-lg w-fit">
                {(['search', 'ask'] as const).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => {
                      setSearchMode(mode);
                      setHasSearched(false);
                      setSearchResults([]);
                      setAskHistory([]);
                      setAskExpandedIndex(null);
                      setAskError('');
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-all ${
                      searchMode === mode
                        ? 'bg-background shadow-sm text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {mode === 'search' ? <Search className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
                    {mode === 'search' ? 'Search' : 'Ask AI'}
                  </button>
                ))}
              </div>

              {/* Input */}
              <div className="flex gap-2">
                <Input
                  placeholder={searchMode === 'ask' ? 'Ask a question and get a synthesized answer…' : 'Search across your indexed sources…'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      searchMode === 'ask' ? handleAsk() : handleSearch();
                    }
                  }}
                  className="h-11"
                />
                <Button
                  onClick={() => searchMode === 'ask' ? handleAsk() : handleSearch()}
                  disabled={(searchMode === 'ask' ? asking : searching) || !searchQuery.trim()}
                  className="h-11 px-5"
                >
                  {(searchMode === 'ask' ? asking : searching)
                    ? <Loader2 className="h-4 w-4 animate-spin" />
                    : searchMode === 'ask' ? <Sparkles className="h-4 w-4" /> : <Search className="h-4 w-4" />}
                </Button>
              </div>

              {/* Scope: Personal or Workspace (workspace-scoped search) */}
              {(workspaces.length > 0 || searchWorkspaceId) && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-muted-foreground">Scope:</span>
                  <button
                    onClick={() => { setSearchWorkspaceId(null); setSearchAskSourceIds([]); }}
                    className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                      !searchWorkspaceId ? 'bg-primary text-primary-foreground border-primary' : 'border-border/70 text-muted-foreground hover:text-foreground hover:bg-muted/30'
                    }`}
                  >
                    Personal
                  </button>
                  {workspaces.map((ws) => (
                    <button
                      key={ws.id}
                      onClick={() => { setSearchWorkspaceId(ws.id); setSearchAskSourceIds([]); }}
                      className={`text-xs px-2.5 py-1 rounded-full border transition-colors max-w-[160px] truncate ${
                        searchWorkspaceId === ws.id ? 'bg-primary text-primary-foreground border-primary' : 'border-border/70 text-muted-foreground hover:text-foreground hover:bg-muted/30'
                      }`}
                      title={ws.name}
                    >
                      {ws.name}
                    </button>
                  ))}
                </div>
              )}

              {/* Filter by source: permission-aware search/ask */}
              {(() => {
                const indexed = sources.filter((s) => s.status === 'indexed');
                const inScope = searchWorkspaceId
                  ? indexed.filter((s) => (s as DataSource & { workspace_id?: string }).workspace_id === searchWorkspaceId)
                  : indexed;
                return inScope.length > 0 ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-muted-foreground">Search in:</span>
                  <button
                    onClick={() => setSearchAskSourceIds([])}
                    className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                      searchAskSourceIds.length === 0 ? 'bg-primary text-primary-foreground border-primary' : 'border-border/70 text-muted-foreground hover:text-foreground hover:bg-muted/30'
                    }`}
                  >
                    All sources
                  </button>
                  {inScope.map((s) => {
                      const sel = searchAskSourceIds.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          onClick={() =>
                            setSearchAskSourceIds((prev) =>
                              prev.includes(s.id) ? prev.filter((x) => x !== s.id) : [...prev, s.id]
                            )
                          }
                          className={`text-xs px-2.5 py-1 rounded-full border transition-colors max-w-[140px] truncate ${
                            sel ? 'bg-primary text-primary-foreground border-primary' : 'border-border/70 text-muted-foreground hover:text-foreground hover:bg-muted/30'
                          }`}
                          title={s.name}
                        >
                          {s.name}
                        </button>
                      );
                    })}
                </div>
              ) : null;
              })()}

              {/* Mode description */}
              {!hasSearched && askHistory.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  {searchMode === 'ask'
                    ? 'Ask AI synthesizes a grounded answer from your knowledge base with source citations.'
                    : 'Search returns the most relevant chunks from your indexed sources.'}
                </p>
              )}

              {/* Search history chips */}
              {!hasSearched && askHistory.length === 0 && searchHistory.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-muted-foreground">Recent:</span>
                  {searchHistory.map((h) => (
                    <button
                      key={h}
                      className="text-xs px-2.5 py-1 rounded-full border border-border/70 bg-muted/30 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                      onClick={() => searchMode === 'ask' ? handleAsk(h) : handleSearch(h)}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              )}

              {/* ── Ask mode: conversation thread ── */}
              {searchMode === 'ask' && (
                <>
                  {/* Conversation header + clear button */}
                  {askHistory.length > 0 && (
                    <div className="flex items-center justify-between">
                      <p className="text-xs text-muted-foreground">
                        {askHistory.length} question{askHistory.length !== 1 ? 's' : ''} in conversation
                      </p>
                      <button
                        className="text-xs text-muted-foreground hover:text-foreground underline transition-colors"
                        onClick={() => { setAskHistory([]); setAskExpandedIndex(null); setAskError(''); }}
                      >
                        New conversation
                      </button>
                    </div>
                  )}

                  {/* Rendered conversation turns (including streaming) */}
                  {(() => {
                    const turnsToShow: AskTurn[] = [...askHistory];
                    if (streamingAskTurn) {
                      turnsToShow.push({
                        question: streamingAskTurn.question,
                        answer: streamingAskTurn.answer,
                        sources: [],
                        chunks: [],
                        suggestions: [],
                      });
                    }
                    return turnsToShow.map((turn, idx) => (
                    <div key={idx} className="space-y-2">
                      {/* User question bubble */}
                      <div className="flex justify-end">
                        <div className="max-w-[85%] bg-primary text-primary-foreground rounded-2xl rounded-br-sm px-4 py-2.5 text-sm leading-relaxed">
                          {turn.question}
                        </div>
                      </div>
                      {/* AI answer card */}
                      <Card className="border border-border/70 bg-muted/10">
                        <CardContent className="p-4">
                          <div className="flex items-start gap-3">
                            <div className="h-6 w-6 rounded-full bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center shrink-0 mt-0.5">
                              <Sparkles className="h-3 w-3 text-violet-600 dark:text-violet-400" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">
                                {turn.answer}
                                {streamingAskTurn && idx === turnsToShow.length - 1 && asking && <span className="animate-pulse">▌</span>}
                              </p>
                              {/* Sources */}
                              {turn.sources.length > 0 && (
                                <div className="flex items-center gap-1.5 flex-wrap mt-2.5">
                                  {turn.sources.map((src) => (
                                    <Badge key={src} variant="outline" className="text-xs gap-1 max-w-[180px] truncate" title={src}>
                                      <FileText className="h-3 w-3 shrink-0" />{src}
                                    </Badge>
                                  ))}
                                </div>
                              )}
                              {/* Expandable supporting passages */}
                              {turn.chunks.length > 0 && (
                                <div className="mt-2">
                                  <button
                                    className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                                    onClick={() => setAskExpandedIndex(askExpandedIndex === idx ? null : idx)}
                                  >
                                    {askExpandedIndex === idx
                                      ? <><ChevronDown className="h-3 w-3" />Hide passages</>
                                      : <><ChevronRight className="h-3 w-3" />Show {turn.chunks.length} supporting passage{turn.chunks.length !== 1 ? 's' : ''}</>}
                                  </button>
                                  {askExpandedIndex === idx && (
                                    <div className="mt-2 space-y-1.5">
                                      {turn.chunks.map((r, i) => (
                                        <div key={i} className="text-xs border border-border/50 rounded-md p-2.5 bg-muted/20">
                                          <div className="flex items-center gap-1.5 mb-1">
                                            <span className="font-mono text-muted-foreground/50">[{i + 1}]</span>
                                            <SourceTypeIcon type={r.source_type} />
                                            <span className="text-muted-foreground font-medium truncate">{r.source_name}</span>
                                            <Badge variant="outline" className="text-xs px-1.5 py-0 h-4 ml-auto shrink-0">
                                              {Math.round(r.score * 100)}%
                                            </Badge>
                                          </div>
                                          <p className="text-foreground leading-relaxed line-clamp-3">{r.content}</p>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Follow-up suggestions — only show on the latest turn when not still generating */}
                              {idx === turnsToShow.length - 1 && !asking && turn.suggestions.length > 0 && (
                                <div className="mt-3 pt-3 border-t border-border/40">
                                  <p className="text-xs text-muted-foreground mb-2">Follow-up questions:</p>
                                  <div className="flex flex-col gap-1.5">
                                    {turn.suggestions.map((s, si) => (
                                      <button
                                        key={si}
                                        className="text-left text-xs px-3 py-1.5 rounded-lg border border-border/60 bg-background hover:bg-muted/40 hover:border-border text-muted-foreground hover:text-foreground transition-colors"
                                        onClick={() => handleAsk(s)}
                                      >
                                        {s}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    </div>
                    ));
                  })()}

                  {/* Typing indicator when waiting for first token */}
                  {asking && !streamingAskTurn?.answer && (
                    <div className="flex gap-3 items-start">
                      <div className="h-6 w-6 rounded-full bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center shrink-0 mt-0.5">
                        <Loader2 className="h-3 w-3 text-violet-600 animate-spin" />
                      </div>
                      <div className="bg-muted rounded-2xl rounded-bl-sm px-4 py-2.5 text-sm text-muted-foreground">
                        Synthesizing answer from your knowledge base…
                      </div>
                    </div>
                  )}

                  {/* Error */}
                  {!asking && askError && (
                    <Alert variant="destructive" className="py-2">
                      <AlertDescription className="text-sm">{askError}</AlertDescription>
                    </Alert>
                  )}

                  {/* Empty state */}
                  {!asking && askHistory.length === 0 && !askError && (
                    <div className="text-center py-10 text-muted-foreground">
                      <Sparkles className="h-8 w-8 mx-auto mb-3 text-violet-400/40" />
                      <p className="font-medium">Ask your knowledge base anything</p>
                      <p className="text-sm text-muted-foreground/70 mt-1">
                        {indexedCount > 0
                          ? `Get a synthesized AI answer grounded in your ${indexedCount} indexed source${indexedCount !== 1 ? 's' : ''}.`
                          : 'Add some data sources first, then ask questions about them.'}
                      </p>
                    </div>
                  )}
                </>
              )}

              {/* ── Search mode results ── */}
              {searchMode === 'search' && (
                <>
                  {searching && (
                    <div className="flex items-center gap-2 text-muted-foreground text-sm py-8 justify-center">
                      <Loader2 className="h-4 w-4 animate-spin" />Searching your knowledge…
                    </div>
                  )}
                  {!searching && hasSearched && searchResults.length === 0 && (
                    <div className="text-center py-12">
                      <Search className="h-10 w-10 mx-auto text-muted-foreground/30 mb-3" />
                      <p className="text-muted-foreground font-medium">No results found</p>
                      <p className="text-sm text-muted-foreground/70 mt-1">Try different keywords, or add more data sources.</p>
                    </div>
                  )}
                  {!searching && searchResults.length > 0 && (() => {
                    const sourceNames = Array.from(new Set(searchResults.map((r) => r.source_name)));
                    const filtered = searchSourceFilter === 'all'
                      ? searchResults
                      : searchResults.filter((r) => r.source_name === searchSourceFilter);
                    return (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-3 flex-wrap">
                          <p className="text-sm text-muted-foreground">
                            {filtered.length} of {searchResults.length} result{searchResults.length !== 1 ? 's' : ''}
                            {searchSourceFilter !== 'all' && ` from "${searchSourceFilter}"`}
                          </p>
                          {sourceNames.length > 1 && (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${searchSourceFilter === 'all' ? 'bg-primary text-primary-foreground border-primary' : 'border-border/70 text-muted-foreground hover:text-foreground hover:bg-muted/30'}`}
                                onClick={() => setSearchSourceFilter('all')}
                              >
                                All
                              </button>
                              {sourceNames.map((name) => (
                                <button
                                  key={name}
                                  className={`text-xs px-2.5 py-1 rounded-full border transition-colors max-w-[140px] truncate ${searchSourceFilter === name ? 'bg-primary text-primary-foreground border-primary' : 'border-border/70 text-muted-foreground hover:text-foreground hover:bg-muted/30'}`}
                                  onClick={() => setSearchSourceFilter(name)}
                                  title={name}
                                >
                                  {name}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        {filtered.map((r, i) => (
                          <Card key={i} className="border border-border/70 hover:border-border transition-colors">
                            <CardContent className="p-4">
                              <div className="flex items-start gap-3">
                                <div className="mt-0.5"><SourceTypeIcon type={r.source_type} /></div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 mb-1.5">
                                    <span className="text-xs font-medium text-muted-foreground truncate">{r.source_name}</span>
                                    <Badge variant="outline" className="text-xs px-1.5 py-0 h-4 shrink-0">
                                      {Math.round(r.score * 100)}% match
                                    </Badge>
                                  </div>
                                  <p className="text-sm text-foreground leading-relaxed line-clamp-4">{r.content}</p>
                                </div>
                              </div>
                            </CardContent>
                          </Card>
                        ))}
                      </div>
                    );
                  })()}
                </>
              )}

              {/* Search mode empty state (Ask mode has its own embedded empty state) */}
              {searchMode === 'search' && !hasSearched && sources.length === 0 && (
                <div className="text-center py-12">
                  <Database className="h-12 w-12 mx-auto text-muted-foreground/30 mb-4" />
                  <p className="text-muted-foreground font-medium">No data sources yet</p>
                  <p className="text-sm text-muted-foreground/70 mt-1 mb-4">Add URLs or text content under Data Sources to start searching.</p>
                  <Button variant="outline" size="sm" onClick={() => setActiveTab('sources')}>Add Data Source</Button>
                </div>
              )}
              {searchMode === 'search' && !hasSearched && sources.length > 0 && (
                <div className="py-6 text-muted-foreground text-sm">
                  <p>{indexedCount} source{indexedCount !== 1 ? 's' : ''} indexed · Press Enter to search.</p>
                </div>
              )}
            </div>
          </TabsContent>

          {/* ── Data Sources Tab ── */}
          <TabsContent value="sources">
            <div className="space-y-4">
              {microsoftMessage && (
                <Alert variant={microsoftMessage.type === 'error' ? 'destructive' : 'default'} className="flex items-center justify-between gap-2">
                  <AlertDescription className="text-sm">
                    {microsoftMessage.type === 'success'
                      ? 'Microsoft connected. Indexing has started — refresh in a moment to see status.'
                      : microsoftMessage.text}
                  </AlertDescription>
                  <Button variant="ghost" size="sm" className="shrink-0 h-7" onClick={() => setMicrosoftMessage(null)}>
                    <X className="h-4 w-4" />
                  </Button>
                </Alert>
              )}
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Data Sources</h2>
                  <p className="text-sm text-muted-foreground">Connect URLs or paste text to index into your personal knowledge base.</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={loadSources} className="gap-1.5">
                    <RefreshCw className="h-3.5 w-3.5" />Refresh
                  </Button>
                  <Button size="sm" onClick={() => { resetDialog(); setDialogOpen(true); }} className="gap-1.5">
                    <Plus className="h-4 w-4" />Add Source
                  </Button>
                </div>
              </div>
              {loadingSources && (
                <div className="flex items-center gap-2 text-muted-foreground text-sm py-6 justify-center">
                  <Loader2 className="h-4 w-4 animate-spin" />Loading data sources…
                </div>
              )}
              {!loadingSources && sources.length === 0 && (
                <Card className="border-dashed border-2 border-border/60">
                  <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                    <Layers className="h-10 w-10 text-muted-foreground/30 mb-3" />
                    <p className="font-medium text-muted-foreground">No data sources yet</p>
                    <p className="text-sm text-muted-foreground/70 mt-1 mb-4">Add a URL or paste plain text to index your first knowledge source.</p>
                    <Button onClick={() => { resetDialog(); setDialogOpen(true); }} className="gap-1.5">
                      <Plus className="h-4 w-4" />Add Data Source
                    </Button>
                  </CardContent>
                </Card>
              )}
              {/* Indexing History */}
              <Card className="border border-border/70">
                <button
                  className="w-full flex items-center justify-between p-3 text-left hover:bg-muted/30 rounded-t-lg transition-colors"
                  onClick={() => {
                    setJobsExpanded(!jobsExpanded);
                    if (!jobsExpanded && indexingJobs.length === 0) loadJobs();
                  }}
                >
                  <span className="text-sm font-medium flex items-center gap-2">
                    <Activity className="h-4 w-4 text-muted-foreground" />
                    Indexing History
                  </span>
                  {jobsExpanded ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                </button>
                {jobsExpanded && (
                  <CardContent className="pt-0 px-3 pb-3 border-t border-border/40">
                    {loadingJobs ? (
                      <p className="text-sm text-muted-foreground py-4 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />Loading jobs…</p>
                    ) : indexingJobs.length === 0 ? (
                      <p className="text-sm text-muted-foreground py-4">No indexing jobs yet.</p>
                    ) : (
                      <div className="space-y-2 max-h-64 overflow-y-auto py-2">
                        {indexingJobs.map((job) => (
                          <div key={job.id} className="flex items-start gap-2.5 py-1.5 border-b border-border/40 last:border-0">
                            <div className="mt-0.5">
                              {job.status === 'completed' && <CheckCircle className="h-3.5 w-3.5 text-emerald-500" />}
                              {job.status === 'failed' && <AlertCircle className="h-3.5 w-3.5 text-red-500" />}
                              {job.status === 'processing' && <Loader2 className="h-3.5 w-3.5 text-blue-500 animate-spin" />}
                              {(job.status === 'queued' || !job.status) && <Clock className="h-3.5 w-3.5 text-amber-500" />}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium truncate">{job.source_name ?? 'Unknown source'}</p>
                              <p className="text-xs text-muted-foreground">
                                {job.status === 'completed'
                                  ? `${(job.processed_chunks ?? 0).toLocaleString()} chunks · ${formatDate(job.completed_at)}`
                                  : job.status === 'failed'
                                  ? (job.error_message?.slice(0, 80) ?? 'Failed')
                                  : job.status === 'processing'
                                  ? `${job.processed_chunks ?? 0}/${job.total_chunks ?? 0} chunks…`
                                  : 'Queued'}
                              </p>
                            </div>
                            <Badge variant="outline" className={`text-xs shrink-0 ${job.status === 'completed' ? 'border-emerald-500/40 text-emerald-600' : job.status === 'failed' ? 'border-red-500/40 text-red-600' : job.status === 'processing' ? 'border-blue-500/40 text-blue-600' : 'border-amber-500/40 text-amber-600'}`}>
                              {job.status || 'queued'}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}
                    {jobsExpanded && indexingJobs.length > 0 && (
                      <Button variant="ghost" size="sm" className="mt-2 h-7 text-xs" onClick={loadJobs}>
                        <RefreshCw className="h-3 w-3 mr-1" />Refresh
                      </Button>
                    )}
                  </CardContent>
                )}
              </Card>

              {!loadingSources && sources.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {sources.map((source) => {
                    const isSyncing = syncingId === source.id || source.status === 'indexing';
                    return (
                      <Card key={source.id} className="border border-border/70">
                        <CardContent className="p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <SourceTypeIcon type={source.source_type} />
                              <span className="font-medium text-sm truncate">{source.name}</span>
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <Button
                                variant="ghost" size="icon"
                                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                onClick={() => handleSync(source.id)}
                                disabled={isSyncing || deletingId === source.id}
                                title="Re-sync source"
                              >
                                {syncingId === source.id
                                  ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  : <RefreshCw className="h-3.5 w-3.5" />}
                              </Button>
                              <Button
                                variant="ghost" size="icon"
                                className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                onClick={() => handleDelete(source.id)}
                                disabled={deletingId === source.id || isSyncing}
                              >
                                {deletingId === source.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                              </Button>
                            </div>
                          </div>
                          <div className="mt-2 flex items-center gap-2 flex-wrap">
                            <StatusBadge status={source.status} />
                            <Badge variant="secondary" className="text-xs gap-1">
                              {source.source_type === 'url' ? <><Globe className="h-3 w-3" />URL</> :
                                source.source_type === 'file' ? <><Upload className="h-3 w-3" />File</> :
                                source.source_type === 'salesforce' ? <><Cloud className="h-3 w-3" />Salesforce</> :
                                source.source_type === 'notion' ? <><BookOpen className="h-3 w-3" />Notion</> :
                                source.source_type === 'confluence' ? <><Database className="h-3 w-3" />Confluence</> :
                                source.source_type === 'jira' ? <><Zap className="h-3 w-3" />Jira</> :
                                source.source_type === 'github' ? <><GitBranch className="h-3 w-3" />GitHub</> :
                                source.source_type === 'google_sheets' ? <><LayoutGrid className="h-3 w-3" />Google Sheets</> :
                                source.source_type === 'gmail' ? <><Mail className="h-3 w-3" />Gmail</> :
                                source.source_type === 'hubspot' ? <><BarChart2 className="h-3 w-3" />HubSpot</> :
                                source.source_type === 'outlook' ? <><Mail className="h-3 w-3" />Outlook</> :
                                source.source_type === 'sharepoint' ? <><FolderOpen className="h-3 w-3" />SharePoint</> :
                                <><FileText className="h-3 w-3" />Text</>}
                            </Badge>
                          </div>
                          {source.status === 'indexed' && (
                            <div className="mt-2 flex items-center justify-between gap-2">
                              <p className="text-xs text-muted-foreground">
                                {source.document_count.toLocaleString()} chunk{source.document_count !== 1 ? 's' : ''} · synced {formatDate(source.last_synced_at)}
                              </p>
                              <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={() => loadChunksForSource(source)}>
                                View indexed
                              </Button>
                            </div>
                          )}
                          {source.status === 'error' && (
                            <div className="mt-2">
                              {source.error_message && (
                                <p className="text-xs text-red-500 line-clamp-2 mb-1">{source.error_message}</p>
                              )}
                              <button
                                className="text-xs text-muted-foreground underline hover:text-foreground"
                                onClick={() => handleSync(source.id)}
                                disabled={isSyncing}
                              >
                                Retry indexing
                              </button>
                            </div>
                          )}
                          {/* Schedule picker */}
                          <div className="mt-3 pt-3 border-t border-border/40 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Clock className="h-3 w-3" />
                              <span>Auto-sync</span>
                            </div>
                            <div className="flex items-center gap-1">
                              {(['none', 'daily', 'weekly'] as const).map((sched) => (
                                <button
                                  key={sched}
                                  onClick={() => handleScheduleChange(source.id, sched)}
                                  className={`text-xs px-2 py-0.5 rounded border transition-colors ${
                                    (source.sync_schedule || 'none') === sched
                                      ? 'bg-primary text-primary-foreground border-primary'
                                      : 'border-border/60 text-muted-foreground hover:text-foreground hover:border-border'
                                  }`}
                                >
                                  {sched === 'none' ? 'Off' : sched.charAt(0).toUpperCase() + sched.slice(1)}
                                </button>
                              ))}
                            </div>
                          </div>
                          {source.sync_schedule && source.sync_schedule !== 'none' && source.next_sync_at && (
                            <p className="text-xs text-muted-foreground mt-1">
                              Next sync {formatDate(source.next_sync_at)}
                            </p>
                          )}
                          {workspaces.length > 0 && (
                            <div className="mt-3 pt-3 border-t border-border/40 flex items-center gap-2">
                              <span className="text-xs text-muted-foreground shrink-0">Workspace</span>
                              <Select
                                value={(source as DataSource).workspace_id || '__personal__'}
                                onValueChange={(v) => handleSourceWorkspaceChange(source.id, v === '__personal__' ? null : v)}
                              >
                                <SelectTrigger className="h-7 text-xs w-[140px]"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__personal__">Personal</SelectItem>
                                  {workspaces.map((ws) => (
                                    <SelectItem key={ws.id} value={ws.id}>{ws.name}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          </TabsContent>

          {/* ── Agents Tab ── */}
          <TabsContent value="agents">
            {selectedAgent ? (
              <div className="flex gap-0" style={{ height: 'calc(100vh - 220px)', minHeight: '400px' }}>
                {/* ── Main chat column ── */}
                <div className="flex-1 flex flex-col min-w-0 pr-4">
                <div className="flex items-center gap-3 mb-4">
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setSelectedAgent(null)}>
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                  <div className="flex items-center gap-2">
                    <div className="h-8 w-8 rounded-full bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center">
                      <Bot className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                    </div>
                    <div>
                      <p className="font-semibold text-sm leading-tight">{selectedAgent.name}</p>
                      {selectedAgent.description && (
                        <p className="text-xs text-muted-foreground leading-tight">{selectedAgent.description}</p>
                      )}
                    </div>
                  </div>
                  {agentSourceLabel != null && (
                    <Badge variant="outline" className="ml-auto text-xs gap-1">
                      <Database className="h-3 w-3" />
                      {selectedAgentSourceCount > 0 ? (selectedAgentSourceCount === 1 && selectedAgentSourceNames[0] ? selectedAgentSourceNames[0] : `${selectedAgentSourceCount} source${selectedAgentSourceCount !== 1 ? 's' : ''}`) : `${indexedCount} source${indexedCount !== 1 ? 's' : ''}`}
                    </Badge>
                  )}
                </div>
                <div className="flex-1 overflow-y-auto space-y-4 pr-1">
                  {chatHistory.length === 0 && (
                    <div className="flex flex-col items-center justify-center h-full text-center py-16">
                      <div className="h-14 w-14 rounded-full bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center mb-4">
                        <Bot className="h-7 w-7 text-violet-500" />
                      </div>
                      <p className="font-medium text-muted-foreground">Start a conversation</p>
                      <p className="text-sm text-muted-foreground/70 mt-1">
                        {agentSourceLabel == null
                          ? 'Add data sources first to give this agent knowledge to search.'
                          : `This agent searches across ${selectedAgentSourceCount > 0
                              ? (selectedAgentSourceCount === 1 && selectedAgentSourceNames[0] ? selectedAgentSourceNames[0] : `your ${selectedAgentSourceCount} selected source${selectedAgentSourceCount !== 1 ? 's' : ''}`)
                              : agentSourceLabel}.`}
                      </p>
                    </div>
                  )}
                  {chatHistory.map((msg, i) => (
                    <div key={i} className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                      {msg.role === 'assistant' && (
                        <div className="h-7 w-7 rounded-full bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center shrink-0 mt-0.5">
                          <Bot className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                        </div>
                      )}
                      <div className={`max-w-[82%] ${msg.role === 'user' ? 'order-first' : ''}`}>
                        {msg.role === 'user' ? (
                          <div className="rounded-2xl px-4 py-2.5 text-sm leading-relaxed bg-primary text-primary-foreground rounded-br-sm">
                            {msg.content}
                          </div>
                        ) : msg.content ? (
                          <div className="rounded-2xl px-4 py-3 text-sm leading-relaxed bg-muted rounded-bl-sm">
                            <ReactMarkdown
                              remarkPlugins={[remarkGfm]}
                              components={{
                                p: ({ children }) => <p className="my-1 leading-relaxed">{children}</p>,
                                h1: ({ children }) => <h1 className="text-base font-semibold mt-3 mb-1 text-foreground">{children}</h1>,
                                h2: ({ children }) => <h2 className="text-sm font-semibold mt-3 mb-1 text-foreground">{children}</h2>,
                                h3: ({ children }) => <h3 className="text-sm font-semibold mt-2.5 mb-1 text-foreground">{children}</h3>,
                                ul: ({ children }) => <ul className="my-1.5 pl-4 space-y-0.5 list-disc">{children}</ul>,
                                ol: ({ children }) => <ol className="my-1.5 pl-4 space-y-0.5 list-decimal">{children}</ol>,
                                li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                                strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
                                em: ({ children }) => <em className="italic text-muted-foreground">{children}</em>,
                                code: ({ children, className }) =>
                                  className ? (
                                    <code className="block bg-background/60 rounded-lg px-3 py-2 text-xs font-mono overflow-x-auto my-2">{children}</code>
                                  ) : (
                                    <code className="bg-background/60 px-1 py-0.5 rounded text-xs font-mono">{children}</code>
                                  ),
                                pre: ({ children }) => <pre className="bg-background/60 rounded-lg px-3 py-2 text-xs font-mono overflow-x-auto my-2">{children}</pre>,
                                hr: () => <hr className="border-border/40 my-3" />,
                                a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-violet-400 hover:underline">{children}</a>,
                                blockquote: ({ children }) => <blockquote className="border-l-2 border-violet-400/50 pl-3 my-2 text-muted-foreground italic">{children}</blockquote>,
                                table: ({ children }) => <div className="overflow-x-auto my-2"><table className="text-xs border-collapse w-full">{children}</table></div>,
                                th: ({ children }) => <th className="border border-border/40 px-2 py-1 font-semibold bg-background/40 text-left">{children}</th>,
                                td: ({ children }) => <td className="border border-border/40 px-2 py-1">{children}</td>,
                              }}
                            >{msg.content}</ReactMarkdown>
                          </div>
                        ) : agentRunning && i === chatHistory.length - 1 ? null : (
                          <div className="rounded-2xl px-4 py-2.5 text-sm leading-relaxed bg-muted rounded-bl-sm text-muted-foreground italic">
                            (No response)
                          </div>
                        )}
                        {msg.role === 'assistant' && msg.steps && <StepsList steps={msg.steps} />}
                      </div>
                      {msg.role === 'user' && (
                        <div className="h-7 w-7 rounded-full bg-muted flex items-center justify-center shrink-0 mt-0.5">
                          <User className="h-3.5 w-3.5 text-muted-foreground" />
                        </div>
                      )}
                    </div>
                  ))}
                  {agentRunning && (
                    <div className="flex gap-3 justify-start">
                      <div className="h-7 w-7 rounded-full bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center shrink-0">
                        <Loader2 className="h-3.5 w-3.5 text-violet-600 animate-spin" />
                      </div>
                      <div className="bg-muted rounded-2xl rounded-bl-sm px-4 py-2.5 flex items-center gap-2.5 min-w-[160px]">
                        <span className="text-xs text-muted-foreground animate-pulse font-medium">{thinkingPhase || 'Thinking…'}</span>
                        <div className="flex gap-1 items-center shrink-0">
                          <span className="h-1.5 w-1.5 rounded-full bg-violet-400/70 animate-bounce" style={{ animationDelay: '0ms' }} />
                          <span className="h-1.5 w-1.5 rounded-full bg-violet-400/70 animate-bounce" style={{ animationDelay: '150ms' }} />
                          <span className="h-1.5 w-1.5 rounded-full bg-violet-400/70 animate-bounce" style={{ animationDelay: '300ms' }} />
                        </div>
                      </div>
                    </div>
                  )}
                  {agentError && (
                    <Alert variant="destructive" className="py-2">
                      <AlertDescription className="text-sm">{agentError}</AlertDescription>
                    </Alert>
                  )}
                  <div ref={chatEndRef} />
                </div>
                <div className="mt-4 flex gap-2">
                  <Input
                    placeholder={`Message ${selectedAgent.name}…`}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleAgentSend()}
                    disabled={agentRunning}
                    className="h-11"
                  />
                  <Button onClick={handleAgentSend} disabled={agentRunning || !chatInput.trim()} className="h-11 px-4">
                    {agentRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </Button>
                </div>
                </div>

                {/* ── Right sidebar: Embed panel ── */}
                <div className="w-72 shrink-0 border-l border-border/60 pl-4 flex flex-col gap-3 overflow-y-auto">
                  <div className="flex items-center gap-2 pt-1">
                    <Globe className="h-4 w-4 text-muted-foreground" />
                    <p className="text-sm font-medium">Embed on your website</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={handleCreateApiKey} disabled={creatingKey}>
                      {creatingKey ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Create API Key'}
                    </Button>
                    <span className="text-xs text-muted-foreground">Required</span>
                  </div>
                  {newApiKey && (
                    <Alert className="py-2">
                      <AlertDescription className="text-xs font-mono break-all">API Key (copy now):<br />{newApiKey}</AlertDescription>
                    </Alert>
                  )}
                  {agentApiKeys.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">Active keys ({agentApiKeys.length})</p>
                      {agentApiKeys.map((k) => (
                        <div key={k.id} className="flex items-center justify-between rounded border border-border/60 px-2 py-1.5">
                          <span className="text-xs truncate max-w-[120px]">{k.name} · {new Date(k.created_at).toLocaleDateString()}</span>
                          <Button variant="ghost" size="sm" className="h-6 text-xs text-destructive" onClick={() => handleRevokeApiKey(k.id)}>Revoke</Button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="rounded-md bg-muted/50 p-2.5">
                    <p className="text-xs text-muted-foreground mb-1.5">Add to your HTML:</p>
                    <pre className="text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all leading-relaxed">{`<script
  src="YOUR_APP_URL/orbit-embed.js"
  data-agent-id="${selectedAgent.id}"
  data-api-key="YOUR_API_KEY"
  data-api-url="YOUR_API_URL">
</script>`}</pre>
                  </div>
                  <div className="rounded-md bg-muted/30 border border-border/40 p-2.5 space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">Test via curl:</p>
                    <pre className="text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all leading-relaxed text-muted-foreground">{`curl -X POST \\
  http://localhost:4001/api/public/orbit/chat \\
  -H "X-Api-Key: YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"message":"Hello","history":[]}'`}</pre>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-lg font-semibold">AI Agents</h2>
                    <p className="text-sm text-muted-foreground">Configure agents that search your knowledge base and answer questions.</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={loadAgents} className="gap-1.5">
                      <RefreshCw className="h-3.5 w-3.5" />Refresh
                    </Button>
                    <Button variant="outline" size="sm" asChild className="gap-1.5">
                      <Link href="/orbit/templates"><Layers className="h-3.5 w-3.5" />Templates</Link>
                    </Button>
                    <Button size="sm" onClick={() => { resetCreateAgent(); setCreateAgentOpen(true); }} className="gap-1.5">
                      <Plus className="h-4 w-4" />New Agent
                    </Button>
                  </div>
                </div>
                {indexedCount === 0 && (
                  <Alert className="border-amber-200/60 bg-amber-50/40 dark:bg-amber-950/20">
                    <AlertDescription className="text-sm">
                      <strong>No indexed sources.</strong> <button className="underline font-medium" onClick={() => setActiveTab('sources')}>Add a data source →</button>
                    </AlertDescription>
                  </Alert>
                )}
                {loadingAgents && (
                  <div className="flex items-center gap-2 text-muted-foreground text-sm py-6 justify-center">
                    <Loader2 className="h-4 w-4 animate-spin" />Loading agents…
                  </div>
                )}
                {!loadingAgents && agents.length === 0 && (
                  <Card className="border-dashed border-2 border-border/60">
                    <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                      <Bot className="h-10 w-10 text-muted-foreground/30 mb-3" />
                      <p className="font-medium text-muted-foreground">No agents yet</p>
                      <p className="text-sm text-muted-foreground/70 mt-1 mb-4">Create an agent with custom instructions or start from a template.</p>
                      <div className="flex gap-2">
                        <Button variant="outline" asChild className="gap-1.5">
                          <Link href="/orbit/templates"><Layers className="h-4 w-4" />Browse Templates</Link>
                        </Button>
                        <Button onClick={() => setCreateAgentOpen(true)} className="gap-1.5">
                          <Plus className="h-4 w-4" />Create Agent
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )}
                {!loadingAgents && agents.length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {agents.map((agent) => (
                      <Card
                        key={agent.id}
                        className="border border-border/70 cursor-pointer hover:border-violet-400/60 hover:shadow-sm transition-all group"
                        onClick={() => { setSelectedAgent(agent); setChatHistory([]); setChatInput(''); setAgentError(''); setNewApiKey(null); setEmbedOpen(false); }}
                      >
                        <CardContent className="p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="h-8 w-8 rounded-full bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center shrink-0">
                                <Bot className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-sm truncate">{agent.name}</p>
                                {agent.description && <p className="text-xs text-muted-foreground truncate">{agent.description}</p>}
                              </div>
                            </div>
                            <div className="flex gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={(e) => openEditAgent(agent, e)} title="Edit agent">
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={(e) => handleDeleteAgent(agent.id, e)} disabled={deletingAgentId === agent.id} title="Delete agent">
                                {deletingAgentId === agent.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                              </Button>
                            </div>
                          </div>
                          <div className="mt-3 flex items-center gap-2">
                            <Badge variant="outline" className={`text-xs gap-1 ${agent.status === 'active' ? 'border-emerald-500/40 text-emerald-600' : 'border-border text-muted-foreground'}`}>
                              {agent.status === 'active' ? <><CheckCircle className="h-3 w-3" />Active</> : <><Clock className="h-3 w-3" />Draft</>}
                            </Badge>
                            <span className="text-xs text-muted-foreground ml-auto">Created {formatDate(agent.created_at)}</span>
                          </div>
                          {agent.instructions && (
                            <p className="mt-2 text-xs text-muted-foreground line-clamp-2 italic">
                              "{agent.instructions.substring(0, 100)}{agent.instructions.length > 100 ? '…' : ''}"
                            </p>
                          )}
                          <div className="mt-3 pt-2 border-t border-border/60 flex items-center gap-1 text-xs text-violet-600 dark:text-violet-400 font-medium">
                            <Send className="h-3 w-3" />Chat with agent
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </div>
            )}
          </TabsContent>

          {/* ── Workflows Tab ── */}
          <TabsContent value="workflows">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Workflows</h2>
                  <p className="text-sm text-muted-foreground">
                    Chain search, AI transforms, and webhooks into automated multi-step pipelines.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={loadWorkflows} className="gap-1.5">
                    <RefreshCw className="h-3.5 w-3.5" />Refresh
                  </Button>
                  <Link href="/orbit/canvas">
                    <Button variant="outline" size="sm" className="gap-1.5">
                      <Layers className="h-4 w-4" />Canvas
                    </Button>
                  </Link>
                  <Button size="sm" onClick={() => { resetCreateWorkflow(); setCreateWorkflowOpen(true); }} className="gap-1.5">
                    <Plus className="h-4 w-4" />New Workflow
                  </Button>
                </div>
              </div>

              {loadingWorkflows && (
                <div className="flex items-center gap-2 text-muted-foreground text-sm py-6 justify-center">
                  <Loader2 className="h-4 w-4 animate-spin" />Loading workflows…
                </div>
              )}

              {!loadingWorkflows && workflows.length === 0 && (
                <Card className="border-dashed border-2 border-border/60">
                  <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                    <Zap className="h-10 w-10 text-muted-foreground/30 mb-3" />
                    <p className="font-medium text-muted-foreground">No workflows yet</p>
                    <p className="text-sm text-muted-foreground/70 mt-1 mb-4">
                      Build automated pipelines: search your knowledge, transform with AI, and post to webhooks.
                    </p>
                    <Button onClick={() => { resetCreateWorkflow(); setCreateWorkflowOpen(true); }} className="gap-1.5">
                      <Plus className="h-4 w-4" />Create Workflow
                    </Button>
                  </CardContent>
                </Card>
              )}

              {!loadingWorkflows && workflows.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {workflows.map((wf) => {
                    const steps: WorkflowStepConfig[] = (() => { try { return JSON.parse(wf.steps); } catch { return []; } })();
                    return (
                      <Card key={wf.id} className="border border-border/70 hover:border-border transition-colors group">
                        <CardContent className="p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="h-8 w-8 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center shrink-0">
                                <Zap className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-sm truncate">{wf.name}</p>
                                {wf.description && <p className="text-xs text-muted-foreground truncate">{wf.description}</p>}
                              </div>
                            </div>
                            <div className="flex gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={(e) => openEditWorkflow(wf, e)} title="Edit workflow">
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={(e) => handleDeleteWorkflow(wf.id, e)} disabled={deletingWorkflowId === wf.id} title="Delete workflow">
                                {deletingWorkflowId === wf.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                              </Button>
                            </div>
                          </div>

                          {/* Step pills */}
                          <div className="mt-3 flex flex-wrap gap-1">
                            {steps.map((s, i) => (
                              <div key={i} className="flex items-center gap-1 rounded-full bg-muted px-2 py-0.5">
                                <StepTypeIcon type={s.type} />
                                <span className="text-xs text-muted-foreground">{s.label || s.type}</span>
                              </div>
                            ))}
                          </div>

                          <div className="mt-3 pt-2 border-t border-border/60 flex items-center gap-2 flex-wrap">
                            <span className="text-xs text-muted-foreground flex-1">
                              {steps.length} step{steps.length !== 1 ? 's' : ''} · {formatDate(wf.created_at)}
                            </span>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 gap-1 text-xs text-muted-foreground hover:text-foreground"
                              onClick={() => {
                                const blob = new Blob([JSON.stringify({ name: wf.name, description: wf.description || '', steps })], { type: 'application/json' });
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = `workflow-${(wf.name || 'export').replace(/\s+/g, '-')}.json`;
                                a.click();
                                URL.revokeObjectURL(url);
                              }}
                              title="Export as JSON"
                            >
                              <Download className="h-3 w-3" />Export
                            </Button>
                            <Link href={`/orbit/canvas?id=${wf.id}`}>
                              <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs">
                                <Layers className="h-3 w-3" />Canvas
                              </Button>
                            </Link>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 gap-1.5 text-xs"
                              onClick={() => { setRunWorkflowTarget(wf); setRunInput(''); setRunOutputs(null); setRunError(''); }}
                            >
                              <Play className="h-3 w-3" />Run
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          </TabsContent>

          {/* ── Knowledge Base Tab ── */}
          <TabsContent value="knowledge">
            {selectedArticle ? (
              /* Article Reader */
              <div className="max-w-3xl">
                <div className="flex items-center gap-3 mb-5">
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setSelectedArticle(null)}>
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                  <div className="flex-1 min-w-0">
                    <h2 className="text-lg font-bold truncate">{selectedArticle.title}</h2>
                    <p className="text-xs text-muted-foreground">
                      {selectedArticle.status === 'published' ? 'Published' : 'Draft'} · Updated {formatDate(selectedArticle.updated_at)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {selectedArticle.status !== 'published' && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1.5 h-8"
                        onClick={() => handlePublishArticle(selectedArticle.id)}
                        disabled={publishingArticleId === selectedArticle.id}
                      >
                        {publishingArticleId === selectedArticle.id
                          ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          : <CheckCircle className="h-3.5 w-3.5" />}
                        Publish & Index
                      </Button>
                    )}
                    <Button size="sm" variant="outline" className="gap-1.5 h-8" onClick={() => openEditArticle(selectedArticle)}>
                      <FileText className="h-3.5 w-3.5" />Edit
                    </Button>
                  </div>
                </div>
                {/* Status + tags */}
                <div className="flex flex-wrap gap-2 mb-4">
                  <Badge variant="outline" className={selectedArticle.status === 'published' ? 'border-emerald-500/40 text-emerald-600 gap-1' : 'gap-1'}>
                    {selectedArticle.status === 'published'
                      ? <><CheckCircle className="h-3 w-3" />Published & Searchable</>
                      : <><Clock className="h-3 w-3" />Draft</>}
                  </Badge>
                  {(() => { try { return JSON.parse(selectedArticle.tags); } catch { return []; } })().map((tag: string) => (
                    <Badge key={tag} variant="secondary" className="text-xs">{tag}</Badge>
                  ))}
                </div>
                {/* Content rendered as pre-formatted text */}
                <div className="prose prose-sm dark:prose-invert max-w-none">
                  <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground border border-border/40 rounded-lg p-5 bg-muted/20">
                    {selectedArticle.content || <span className="text-muted-foreground italic">No content yet.</span>}
                  </div>
                </div>
              </div>
            ) : (
              /* Articles List */
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-lg font-semibold">Knowledge Base</h2>
                    <p className="text-sm text-muted-foreground">
                      Write articles manually or generate them with AI from your indexed sources.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={loadArticles} className="gap-1.5">
                      <RefreshCw className="h-3.5 w-3.5" />Refresh
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => { setGenerateTopic(''); setGenerateError(''); setGenerateDialogOpen(true); }}
                    >
                      <Sparkles className="h-4 w-4 text-violet-500" />AI Generate
                    </Button>
                    <Button
                      size="sm"
                      className="gap-1.5"
                      onClick={() => { resetArticleDialog(); setArticleDialogOpen(true); }}
                    >
                      <Plus className="h-4 w-4" />New Article
                    </Button>
                  </div>
                </div>

                {loadingArticles && (
                  <div className="flex items-center gap-2 text-muted-foreground text-sm py-6 justify-center">
                    <Loader2 className="h-4 w-4 animate-spin" />Loading articles…
                  </div>
                )}

                {!loadingArticles && articles.length === 0 && (
                  <Card className="border-dashed border-2 border-border/60">
                    <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                      <BookOpen className="h-10 w-10 text-muted-foreground/30 mb-3" />
                      <p className="font-medium text-muted-foreground">No articles yet</p>
                      <p className="text-sm text-muted-foreground/70 mt-1 mb-4">
                        Write articles manually, or let AI generate them from your indexed knowledge sources.
                      </p>
                      <div className="flex gap-2">
                        <Button variant="outline" onClick={() => { setGenerateTopic(''); setGenerateDialogOpen(true); }} className="gap-1.5">
                          <Sparkles className="h-4 w-4 text-violet-500" />AI Generate
                        </Button>
                        <Button onClick={() => { resetArticleDialog(); setArticleDialogOpen(true); }} className="gap-1.5">
                          <Plus className="h-4 w-4" />Write Article
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {!loadingArticles && articles.length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {articles.map((article) => {
                      const tags: string[] = (() => { try { return JSON.parse(article.tags); } catch { return []; } })();
                      const excerpt = article.content.substring(0, 140);
                      return (
                        <Card
                          key={article.id}
                          className="border border-border/70 cursor-pointer hover:border-emerald-400/60 hover:shadow-sm transition-all group"
                          onClick={() => setSelectedArticle(article)}
                        >
                          <CardContent className="p-4">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <BookOpen className="h-4 w-4 text-emerald-500 shrink-0" />
                                <span className="font-semibold text-sm truncate">{article.title}</span>
                              </div>
                              <div className="flex shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                                <Button
                                  variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-foreground"
                                  onClick={(e) => { e.stopPropagation(); openEditArticle(article); }}
                                >
                                  <FileText className="h-3 w-3" />
                                </Button>
                                <Button
                                  variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-destructive"
                                  onClick={(e) => { e.stopPropagation(); handleDeleteArticle(article.id); }}
                                  disabled={deletingArticleId === article.id}
                                >
                                  {deletingArticleId === article.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                                </Button>
                              </div>
                            </div>

                            {excerpt && (
                              <p className="mt-2 text-xs text-muted-foreground line-clamp-3 leading-relaxed">
                                {excerpt}{article.content.length > 140 ? '…' : ''}
                              </p>
                            )}

                            <div className="mt-3 flex items-center gap-2 flex-wrap">
                              <Badge
                                variant="outline"
                                className={`text-xs gap-1 ${article.status === 'published' ? 'border-emerald-500/40 text-emerald-600' : 'border-border text-muted-foreground'}`}
                              >
                                {article.status === 'published'
                                  ? <><CheckCircle className="h-3 w-3" />Published</>
                                  : <><Clock className="h-3 w-3" />Draft</>}
                              </Badge>
                              {tags.slice(0, 2).map((tag) => (
                                <Badge key={tag} variant="secondary" className="text-xs">{tag}</Badge>
                              ))}
                            </div>

                            {article.status === 'draft' && (
                              <div className="mt-3 pt-2 border-t border-border/60">
                                <Button
                                  size="sm" variant="outline" className="h-6 w-full text-xs gap-1.5"
                                  onClick={(e) => { e.stopPropagation(); handlePublishArticle(article.id); }}
                                  disabled={publishingArticleId === article.id}
                                >
                                  {publishingArticleId === article.id
                                    ? <><Loader2 className="h-3 w-3 animate-spin" />Indexing…</>
                                    : <><CheckCircle className="h-3 w-3" />Publish & Index</>}
                                </Button>
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </TabsContent>

          {/* ── Analytics Tab ── */}
          <TabsContent value="analytics">
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Analytics</h2>
                  <p className="text-sm text-muted-foreground">Platform usage, search activity, and source health.</p>
                </div>
                <Button variant="outline" size="sm" onClick={loadAnalytics} disabled={loadingAnalytics} className="gap-1.5">
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingAnalytics ? 'animate-spin' : ''}`} />Refresh
                </Button>
              </div>

              {loadingAnalytics && (
                <div className="flex items-center gap-2 text-muted-foreground text-sm py-10 justify-center">
                  <Loader2 className="h-4 w-4 animate-spin" />Loading analytics…
                </div>
              )}

              {!loadingAnalytics && !analytics && (
                <div className="text-center py-12">
                  <BarChart2 className="h-12 w-12 mx-auto text-muted-foreground/30 mb-4" />
                  <p className="text-muted-foreground font-medium">No analytics yet</p>
                  <p className="text-sm text-muted-foreground/70 mt-1 mb-4">Add data sources and run searches to see activity here.</p>
                  <Button variant="outline" size="sm" onClick={loadAnalytics}>Load Analytics</Button>
                </div>
              )}

              {analytics && (
                <div className="space-y-6">
                  {/* ── Top stats grid ── */}
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {[
                      { label: 'Indexed Sources', value: `${analytics.sources.indexed}/${analytics.sources.total}`, sub: `${analytics.sources.total_chunks.toLocaleString()} chunks`, icon: Database, color: 'text-emerald-500' },
                      { label: 'Searches (7d)', value: analytics.searches.last_7d, sub: `${analytics.searches.last_24h} today`, icon: Search, color: 'text-blue-500' },
                      { label: 'AI Agents', value: analytics.platform.agents, sub: `${analytics.platform.workflows} workflow${analytics.platform.workflows !== 1 ? 's' : ''}`, icon: Bot, color: 'text-violet-500' },
                      { label: 'KB Articles', value: analytics.platform.articles, sub: `${analytics.platform.published_articles} published`, icon: BookOpen, color: 'text-amber-500' },
                    ].map(({ label, value, sub, icon: Icon, color }) => (
                      <Card key={label} className="border border-border/70">
                        <CardContent className="p-4">
                          <div className="flex items-start justify-between">
                            <div>
                              <p className="text-sm text-muted-foreground">{label}</p>
                              <p className="text-2xl font-bold mt-0.5">{value}</p>
                              <p className="text-xs text-muted-foreground mt-1">{sub}</p>
                            </div>
                            <div className={`h-9 w-9 rounded-lg bg-muted flex items-center justify-center`}>
                              <Icon className={`h-4.5 w-4.5 ${color}`} />
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    {/* ── Search activity (30-day bar chart) ── */}
                    <Card className="border border-border/70">
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm font-medium flex items-center gap-2">
                          <Activity className="h-4 w-4 text-blue-500" />Search Activity (30 days)
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        {analytics.searches.daily.length === 0 ? (
                          <p className="text-sm text-muted-foreground py-6 text-center">No searches yet. Start searching to see activity.</p>
                        ) : (() => {
                          const maxCount = Math.max(...analytics.searches.daily.map((d) => d.count), 1);
                          return (
                            <div className="flex items-end gap-0.5 h-20 mt-2">
                              {analytics.searches.daily.map((d) => (
                                <div
                                  key={d.date}
                                  className="flex-1 bg-blue-500/80 rounded-t-sm min-w-0 transition-all"
                                  style={{ height: `${Math.max((d.count / maxCount) * 100, 4)}%` }}
                                  title={`${d.date}: ${d.count} search${d.count !== 1 ? 'es' : ''}`}
                                />
                              ))}
                            </div>
                          );
                        })()}
                        <p className="text-xs text-muted-foreground mt-2 text-right">
                          {analytics.searches.last_30d} total in 30 days
                        </p>
                      </CardContent>
                    </Card>

                    {/* ── Source health ── */}
                    <Card className="border border-border/70">
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm font-medium flex items-center gap-2">
                          <TrendingUp className="h-4 w-4 text-emerald-500" />Source Health
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        {analytics.sources.total === 0 ? (
                          <p className="text-sm text-muted-foreground py-4 text-center">No sources yet.</p>
                        ) : (
                          <>
                            {[
                              { label: 'Indexed', count: analytics.sources.indexed, color: 'bg-emerald-500' },
                              { label: 'Indexing', count: analytics.sources.indexing, color: 'bg-blue-400' },
                              { label: 'Error', count: analytics.sources.error, color: 'bg-red-400' },
                              { label: 'Pending', count: analytics.sources.pending, color: 'bg-amber-400' },
                            ].filter((s) => s.count > 0).map(({ label, count, color }) => (
                              <div key={label} className="space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="text-muted-foreground">{label}</span>
                                  <span className="font-medium">{count} / {analytics.sources.total}</span>
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${color} transition-all`}
                                    style={{ width: `${(count / analytics.sources.total) * 100}%` }}
                                  />
                                </div>
                              </div>
                            ))}
                            {analytics.sources.by_type.length > 0 && (
                              <div className="pt-2 border-t border-border/50">
                                <p className="text-xs text-muted-foreground mb-2">By type</p>
                                <div className="flex flex-wrap gap-2">
                                  {analytics.sources.by_type.map(({ type, count, chunks }) => (
                                    <div key={type} className="flex items-center gap-1.5 text-xs bg-muted/50 rounded px-2 py-1">
                                      <SourceTypeIcon type={type} />
                                      <span className="capitalize">{type}</span>
                                      <span className="text-muted-foreground">·{count} src · {chunks.toLocaleString()} chunks</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </CardContent>
                    </Card>
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    {/* ── Top queries ── */}
                    <Card className="border border-border/70">
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm font-medium flex items-center gap-2">
                          <Search className="h-4 w-4 text-muted-foreground" />Top Queries (30 days)
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        {analytics.searches.top_queries.length === 0 ? (
                          <p className="text-sm text-muted-foreground py-4 text-center">No searches yet.</p>
                        ) : (
                          <div className="space-y-2">
                            {analytics.searches.top_queries.map((q, i) => {
                              const maxCount = analytics.searches.top_queries[0]?.count || 1;
                              return (
                                <div key={i} className="space-y-0.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <button
                                      className="text-sm text-left truncate flex-1 hover:text-primary transition-colors"
                                      onClick={() => { setActiveTab('search'); handleSearch(q.query); }}
                                      title={q.query}
                                    >
                                      {q.query}
                                    </button>
                                    <span className="text-xs text-muted-foreground shrink-0">{q.count}×</span>
                                  </div>
                                  <div className="h-1 w-full rounded-full bg-muted overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-blue-400/70"
                                      style={{ width: `${(q.count / maxCount) * 100}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </CardContent>
                    </Card>

                    {/* ── Zero-result queries ── */}
                    <Card className="border border-border/70">
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm font-medium flex items-center gap-2">
                          <AlertCircle className="h-4 w-4 text-amber-500" />Zero-result queries (30 days)
                        </CardTitle>
                        <CardDescription className="text-xs">Searches that returned no results — consider adding content or rephrasing.</CardDescription>
                      </CardHeader>
                      <CardContent>
                        {(analytics.searches.zero_result_queries?.length ?? 0) === 0 ? (
                          <p className="text-sm text-muted-foreground py-4 text-center">None — or no search data yet.</p>
                        ) : (
                          <div className="space-y-2">
                            {(analytics.searches.zero_result_queries || []).map((q, i) => (
                              <div key={i} className="flex items-center justify-between gap-2 text-sm">
                                <span className="truncate text-muted-foreground" title={q.query}>{q.query}</span>
                                <span className="text-xs shrink-0">{q.count}×</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </CardContent>
                    </Card>

                    {/* ── Token / cost usage (Ask + workflow runs) ── */}
                    {analytics.token_usage != null && (
                      <Card className="border border-border/70">
                        <CardHeader className="pb-2">
                          <CardTitle className="text-sm font-medium flex items-center gap-2">
                            <TrendingUp className="h-4 w-4 text-emerald-500" />Token & cost (30 days)
                          </CardTitle>
                          <CardDescription className="text-xs">Ask, agent, and workflow runs — input/output tokens and estimated cost.</CardDescription>
                        </CardHeader>
                        <CardContent>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                            <div>
                              <p className="text-muted-foreground text-xs">Input tokens</p>
                              <p className="font-medium">{analytics.token_usage.input_tokens.toLocaleString()}</p>
                            </div>
                            <div>
                              <p className="text-muted-foreground text-xs">Output tokens</p>
                              <p className="font-medium">{analytics.token_usage.output_tokens.toLocaleString()}</p>
                            </div>
                            <div>
                              <p className="text-muted-foreground text-xs">Total tokens</p>
                              <p className="font-medium">{analytics.token_usage.total_tokens.toLocaleString()}</p>
                            </div>
                            <div>
                              <p className="text-muted-foreground text-xs">Est. cost (USD)</p>
                              <p className="font-medium">${analytics.token_usage.cost_usd.toFixed(4)}</p>
                            </div>
                          </div>
                          <p className="text-xs text-muted-foreground mt-2">{analytics.token_usage.call_count} LLM call{analytics.token_usage.call_count !== 1 ? 's' : ''} in last 30 days</p>
                        </CardContent>
                      </Card>
                    )}

                    {/* ── Recent indexing jobs ── */}
                    <Card className="border border-border/70">
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm font-medium flex items-center gap-2">
                          <Layers className="h-4 w-4 text-muted-foreground" />Recent Indexing Jobs
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        {analytics.recent_jobs.length === 0 ? (
                          <p className="text-sm text-muted-foreground py-4 text-center">No jobs yet.</p>
                        ) : (
                          <div className="space-y-2">
                            {analytics.recent_jobs.map((job) => (
                              <div key={job.id} className="flex items-start gap-2.5 py-1.5 border-b border-border/40 last:border-0">
                                <div className="mt-0.5">
                                  {job.status === 'completed' && <CheckCircle className="h-3.5 w-3.5 text-emerald-500" />}
                                  {job.status === 'failed' && <AlertCircle className="h-3.5 w-3.5 text-red-500" />}
                                  {job.status === 'processing' && <Loader2 className="h-3.5 w-3.5 text-blue-500 animate-spin" />}
                                  {job.status === 'queued' && <Clock className="h-3.5 w-3.5 text-amber-500" />}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium truncate">{job.source_name ?? 'Unknown source'}</p>
                                  <p className="text-xs text-muted-foreground">
                                    {job.status === 'completed'
                                      ? `${job.processed_chunks.toLocaleString()} chunks · ${formatDate(job.completed_at)}`
                                      : job.status === 'failed'
                                      ? job.error_message?.slice(0, 60) ?? 'Failed'
                                      : job.status === 'processing'
                                      ? `${job.processed_chunks}/${job.total_chunks} chunks…`
                                      : 'Queued'}
                                  </p>
                                </div>
                                <Badge variant="outline" className={`text-xs shrink-0 ${job.status === 'completed' ? 'border-emerald-500/40 text-emerald-600' : job.status === 'failed' ? 'border-red-500/40 text-red-600' : job.status === 'processing' ? 'border-blue-500/40 text-blue-600' : 'border-amber-500/40 text-amber-600'}`}>
                                  {job.status}
                                </Badge>
                              </div>
                            ))}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </div>

                  {/* ── Recent activity (audit) ── */}
                  <Card className="border border-border/70">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium flex items-center gap-2">
                        <Activity className="h-4 w-4 text-violet-500" />Recent Activity
                      </CardTitle>
                      <CardDescription className="text-xs">Agent and workflow runs.</CardDescription>
                    </CardHeader>
                    <CardContent>
                      {activity.length === 0 ? (
                        <p className="text-sm text-muted-foreground py-4 text-center">No activity yet.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {activity.map((a) => {
                            const name = (a.details as any)?.agent_name ?? (a.details as any)?.workflow_name ?? a.resource_id?.slice(0, 8) ?? '—';
                            const label = a.action === 'agent_run' ? `Ran agent "${name}"` : a.action === 'workflow_run' ? `Ran workflow "${name}"` : a.action;
                            return (
                              <div key={a.id} className="flex items-center gap-2.5 py-1.5 border-b border-border/40 last:border-0 text-sm">
                                {a.action === 'agent_run' ? <Bot className="h-3.5 w-3.5 text-violet-500 shrink-0" /> : <Zap className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
                                <span className="flex-1 truncate">{label}</span>
                                <span className="text-xs text-muted-foreground shrink-0">{formatDate(a.created_at)}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* ── Export Dataset (fine-tuning, backup) ── */}
                  <Card className="border border-border/70">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium flex items-center gap-2">
                        <Download className="h-4 w-4 text-violet-500" />Export Dataset
                      </CardTitle>
                      <CardDescription className="text-xs">Download indexed chunks for fine-tuning, backup, or analysis.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {exportError && (
                        <Alert variant="destructive" className="py-2">
                          <AlertDescription className="text-sm">{exportError}</AlertDescription>
                        </Alert>
                      )}
                      <div>
                        <label className="text-xs font-medium text-muted-foreground">Sources (optional)</label>
                        <p className="text-[11px] text-muted-foreground mb-1.5">Leave empty to export all indexed data.</p>
                        <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto rounded border border-input/60 bg-muted/30 p-2">
                          {sources.filter((s) => s.status === 'indexed').map((s) => (
                            <label key={s.id} className="flex items-center gap-1.5 text-xs cursor-pointer">
                              <input
                                type="checkbox"
                                checked={exportSourceIds.includes(s.id)}
                                onChange={(e) =>
                                  setExportSourceIds((prev) =>
                                    e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)
                                  )
                                }
                                className="rounded border-input"
                              />
                              <span className="truncate max-w-[140px]">{s.name}</span>
                            </label>
                          ))}
                          {sources.filter((s) => s.status === 'indexed').length === 0 && (
                            <span className="text-xs text-muted-foreground">No indexed sources</span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-3 items-end">
                        <div>
                          <label className="text-xs font-medium text-muted-foreground">Format</label>
                          <Select value={exportFormat} onValueChange={(v: 'json' | 'jsonl' | 'csv') => setExportFormat(v)}>
                            <SelectTrigger className="h-8 w-28 mt-1 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="json">JSON</SelectItem>
                              <SelectItem value="jsonl">JSONL</SelectItem>
                              <SelectItem value="csv">CSV</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <label className="text-xs font-medium text-muted-foreground">Limit</label>
                          <Input
                            type="number"
                            min={1}
                            max={50000}
                            value={exportLimit}
                            onChange={(e) => setExportLimit(Math.min(50000, Math.max(1, parseInt(e.target.value, 10) || 1000)))}
                            className="h-8 w-24 mt-1 text-xs"
                          />
                        </div>
                        <Button size="sm" onClick={handleExportDataset} disabled={exporting || analytics.sources.total_chunks === 0} className="gap-1.5">
                          {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                          {exporting ? 'Exporting…' : 'Export'}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              )}
            </div>
          </TabsContent>

          {/* ── Connectors Tab ── */}
          <TabsContent value="connectors">
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Connectors</h2>
                  <p className="text-sm text-muted-foreground">
                    Manage connections to external systems. Use them in Data Sources and Agents.
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={loadConnectors} disabled={loadingConnectors} className="gap-1.5">
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingConnectors ? 'animate-spin' : ''}`} />Refresh
                  </Button>
                  <Link href="/connectors">
                    <Button size="sm" className="gap-1.5">
                      <Plus className="h-3.5 w-3.5" />Add Connection
                    </Button>
                  </Link>
                </div>
              </div>

              {loadingConnectors && (
                <div className="flex items-center gap-2 text-muted-foreground text-sm py-10 justify-center">
                  <Loader2 className="h-4 w-4 animate-spin" />Loading connectors…
                </div>
              )}

              {!loadingConnectors && (
                <>
                  {connectorInstances.length === 0 ? (
                    <Card>
                      <CardContent className="py-12 text-center">
                        <Plug className="h-12 w-12 mx-auto text-muted-foreground/50 mb-4" />
                        <h3 className="font-medium mb-2">No connections yet</h3>
                        <p className="text-sm text-muted-foreground mb-4 max-w-md mx-auto">
                          Create connections to Salesforce, Slack, HTTP, and more. Use them as data sources or as agent tools.
                        </p>
                        <Link href="/connectors">
                          <Button>
                            <Plus className="h-4 w-4 mr-2" />Go to Connectors
                          </Button>
                        </Link>
                      </CardContent>
                    </Card>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {connectorInstances.map((inst) => {
                          const def = connectorDefs.find((d) => d.id === inst.connectorId);
                          const Icon = inst.connectorId === 'salesforce' ? Cloud : inst.connectorId === 'slack' ? MessageCircle : Globe;
                          return (
                            <Card key={inst.id} className="border border-border/70">
                              <CardHeader className="pb-2">
                                <div className="flex items-start justify-between">
                                  <div className="flex items-center gap-3">
                                    <div className="p-2 rounded-lg bg-muted">
                                      <Icon className="h-4 w-4 text-muted-foreground" />
                                    </div>
                                    <div>
                                      <CardTitle className="text-sm font-medium">{inst.name}</CardTitle>
                                      <CardDescription className="text-xs">{inst.connectorName || def?.name || inst.connectorId}</CardDescription>
                                    </div>
                                  </div>
                                  <Badge variant={inst.isActive ? 'default' : 'secondary'} className="text-[10px] shrink-0">
                                    {inst.isActive ? 'Active' : 'Inactive'}
                                  </Badge>
                                </div>
                              </CardHeader>
                              <CardContent className="pt-0">
                                <p className="text-xs text-muted-foreground mb-3">
                                  Use in Data Sources (sync data) or Agents (as a tool).
                                </p>
                                <Link href="/connectors">
                                  <Button variant="outline" size="sm" className="w-full gap-1.5">
                                    <ExternalLink className="h-3 w-3" />Manage
                                  </Button>
                                </Link>
                              </CardContent>
                            </Card>
                          );
                        })}
                      </div>
                      <Card>
                        <CardHeader className="pb-2">
                          <CardTitle className="text-sm font-medium">Available connectors</CardTitle>
                          <CardDescription>Connect more systems from the full Connectors page.</CardDescription>
                        </CardHeader>
                        <CardContent>
                          <div className="flex flex-wrap gap-2">
                            {connectorDefs.map((d) => (
                              <Badge key={d.id} variant="outline" className="gap-1">
                                {d.name} {d.actionsCount > 0 ? `(${d.actionsCount} actions)` : ''}
                              </Badge>
                            ))}
                          </div>
                          <Link href="/connectors" className="inline-flex mt-3">
                            <Button variant="ghost" size="sm" className="gap-1.5 -ml-2">
                              <Key className="h-3 w-3" />Add credentials & connections
                            </Button>
                          </Link>
                        </CardContent>
                      </Card>
                    </div>
                  )}
                </>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {/* ── Add Source Dialog ── */}
      <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) resetDialog(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Plus className="h-5 w-5" />Add Data Source</DialogTitle>
            <DialogDescription>Connect a URL, paste text, upload a file, or import from Salesforce. Use the Connectors tab to connect Slack, HTTP, and more.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {addError && <Alert variant="destructive" className="py-2"><AlertDescription className="text-sm">{addError}</AlertDescription></Alert>}
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Name</label>
              <Input placeholder="e.g. Company handbook" value={addName} onChange={(e) => setAddName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Type</label>
              <Select value={addType} onValueChange={(v) => {
                setAddType(v as any);
                setAddFile(null);
                setAddSFOrgId('');
                setAddSFObjects([]);
                if (v === 'salesforce') loadSFOrgs();
                if ((v === 'jira' || v === 'github' || v === 'google_sheets' || v === 'gmail') && connectorInstances.length === 0 && !loadingConnectors) loadConnectors();
              }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="url"><span className="flex items-center gap-2"><Globe className="h-4 w-4" />Website URL</span></SelectItem>
                  <SelectItem value="text"><span className="flex items-center gap-2"><FileText className="h-4 w-4" />Plain Text</span></SelectItem>
                  <SelectItem value="file"><span className="flex items-center gap-2"><Upload className="h-4 w-4" />File Upload (PDF/TXT/MD/CSV)</span></SelectItem>
                  <SelectItem value="salesforce"><span className="flex items-center gap-2"><Cloud className="h-4 w-4 text-sky-500" />Salesforce Records</span></SelectItem>
                  <SelectItem value="notion"><span className="flex items-center gap-2"><BookOpen className="h-4 w-4" />Notion Page</span></SelectItem>
                  <SelectItem value="confluence"><span className="flex items-center gap-2"><Database className="h-4 w-4 text-blue-600" />Confluence</span></SelectItem>
                  <SelectItem value="jira"><span className="flex items-center gap-2"><Zap className="h-4 w-4 text-amber-500" />Jira</span></SelectItem>
                  <SelectItem value="github"><span className="flex items-center gap-2"><GitBranch className="h-4 w-4 text-slate-600" />GitHub</span></SelectItem>
                  <SelectItem value="google_sheets"><span className="flex items-center gap-2"><LayoutGrid className="h-4 w-4 text-green-600" />Google Sheets</span></SelectItem>
                  <SelectItem value="gmail"><span className="flex items-center gap-2"><Mail className="h-4 w-4 text-red-600" />Gmail</span></SelectItem>
                  <SelectItem value="hubspot"><span className="flex items-center gap-2"><BarChart2 className="h-4 w-4 text-orange-500" />HubSpot</span></SelectItem>
                  <SelectItem value="outlook"><span className="flex items-center gap-2"><Mail className="h-4 w-4 text-sky-600" />Outlook (Email)</span></SelectItem>
                  <SelectItem value="sharepoint"><span className="flex items-center gap-2"><FolderOpen className="h-4 w-4 text-emerald-600" />SharePoint / OneDrive</span></SelectItem>
                </SelectContent>
              </Select>
            </div>
            {workspaces.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Workspace (optional)</label>
                <Select value={addWorkspaceId || '__personal__'} onValueChange={(v) => setAddWorkspaceId(v === '__personal__' ? null : v)}>
                  <SelectTrigger><SelectValue placeholder="Personal" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__personal__">Personal</SelectItem>
                    {workspaces.map((ws) => (
                      <SelectItem key={ws.id} value={ws.id}>{ws.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Assign to a workspace so it appears when searching in that scope.</p>
              </div>
            )}
            {addType === 'url' && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">URL</label>
                <Input placeholder="https://example.com/page" value={addUrl} onChange={(e) => setAddUrl(e.target.value)} type="url" />
              </div>
            )}
            {addType === 'text' && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Content</label>
                <textarea
                  className="w-full min-h-[140px] rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
                  placeholder="Paste your text content here…"
                  value={addContent}
                  onChange={(e) => setAddContent(e.target.value)}
                />
              </div>
            )}
            {addType === 'file' && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">File</label>
                <label className="flex flex-col items-center justify-center w-full h-28 border-2 border-dashed border-border rounded-lg cursor-pointer bg-muted/30 hover:bg-muted/50 transition-colors">
                  <div className="flex flex-col items-center gap-1.5 px-4 text-center">
                    {addFile ? (
                      <><File className="h-6 w-6 text-orbit-lime" /><p className="text-sm font-medium truncate max-w-[240px]">{addFile.name}</p><p className="text-xs text-muted-foreground">{(addFile.size / 1024).toFixed(0)} KB</p></>
                    ) : (
                      <><Upload className="h-6 w-6 text-muted-foreground/50" /><p className="text-sm text-muted-foreground">Click to upload or drag & drop</p><p className="text-xs text-muted-foreground/70">PDF, TXT, MD, CSV (max 20 MB)</p></>
                    )}
                  </div>
                  <input type="file" className="hidden" accept=".pdf,.txt,.md,.markdown,.csv" onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    if (f) {
                      if (f.size > 20 * 1024 * 1024) { setAddError('File too large. Maximum 20 MB.'); return; }
                      setAddFile(f);
                      if (!addName.trim()) setAddName(f.name.replace(/\.[^.]+$/, ''));
                      setAddError('');
                    }
                  }} />
                </label>
              </div>
            )}
            {addType === 'salesforce' && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Salesforce Org</label>
                  {loadingSFOrgs ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                      <Loader2 className="h-4 w-4 animate-spin" />Loading orgs…
                    </div>
                  ) : sfOrgs.length === 0 ? (
                    <Alert className="py-2 border-amber-200/60 bg-amber-50/40 dark:bg-amber-950/20">
                      <AlertDescription className="text-sm">
                        No Salesforce connections found. Connect via{' '}
                        <Link href="/connectors" className="underline font-medium hover:text-foreground">Connectors</Link>{' '}
                        or{' '}
                        <Link href="/orgs/connect" className="underline font-medium hover:text-foreground">Shift Connect Org</Link>.
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <Select value={addSFOrgId} onValueChange={(v) => { setAddSFOrgId(v); setAddSFObjects([]); setAddSFFieldNames({}); setConnectorSfObjectsError(null); }}>
                      <SelectTrigger><SelectValue placeholder="Select an org…" /></SelectTrigger>
                      <SelectContent>
                        {sfOrgs.map((org) => (
                          <SelectItem key={org.id} value={org.id}>{org.org_name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
                {addSFOrgId && (() => {
                  const org = sfOrgs.find((o) => o.id === addSFOrgId);
                  const isConnector = addSFOrgId.startsWith('conn:');
                  const objects = isConnector ? connectorSfObjects : (org?.objects || []);
                  if (isConnector && loadingConnectorSfObjects)
                    return (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                        <Loader2 className="h-4 w-4 animate-spin" />Loading objects…
                      </div>
                    );
                  if (!org && !isConnector) return null;
                  if (objects.length === 0)
                    return (
                      <Alert className="py-2 border-amber-200/60 bg-amber-50/40 dark:bg-amber-950/20">
                        <AlertDescription className="text-sm">
                          {isConnector
                            ? (connectorSfObjectsError || 'No queryable objects found.')
                            : 'No synced objects in this org. Run a data sync first.'}
                          {isConnector && connectorSfObjectsError && ' Try reconnecting the Salesforce connection in Connectors.'}
                        </AlertDescription>
                      </Alert>
                    );
                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-sm font-medium">Objects to Index</label>
                        <button
                          className="text-xs text-muted-foreground underline"
                          onClick={() => setAddSFObjects(
                            addSFObjects.length === objects.length
                              ? []
                              : objects.map((o) => o.object_api_name)
                          )}
                        >
                          {addSFObjects.length === objects.length ? 'Deselect all' : 'Select all'}
                        </button>
                      </div>
                      <div className="max-h-44 overflow-y-auto rounded-md border border-input bg-background p-2 space-y-1">
                        {objects.map((obj) => {
                          const checked = addSFObjects.includes(obj.object_api_name);
                          return (
                            <label key={obj.object_api_name} className="flex items-center gap-2.5 px-1 py-1 rounded hover:bg-muted/50 cursor-pointer">
                              <input
                                type="checkbox"
                                className="rounded accent-primary"
                                checked={checked}
                                onChange={() => {
                                  setAddSFObjects((prev) =>
                                    checked
                                      ? prev.filter((n) => n !== obj.object_api_name)
                                      : [...prev, obj.object_api_name]
                                  );
                                }}
                              />
                              <span className="text-sm flex-1">{obj.object_label}</span>
                              <span className="text-xs text-muted-foreground">{obj.record_count.toLocaleString()} records</span>
                            </label>
                          );
                        })}
                      </div>
                      {addSFObjects.length > 0 && (
                        <p className="text-xs text-muted-foreground">{addSFObjects.length} object{addSFObjects.length !== 1 ? 's' : ''} selected</p>
                      )}
                      {addSFObjects.length > 0 && (
                        <div className="border-t pt-2 mt-2">
                          <button
                            type="button"
                            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
                            onClick={() => setAddSFFieldsExpanded((e) => !e)}
                          >
                            {addSFFieldsExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            Customize fields (optional)
                          </button>
                          {addSFFieldsExpanded && (
                            <div className="mt-2 pl-5 space-y-1.5 max-h-32 overflow-y-auto">
                              {addSFObjects.map((apiName) => {
                                const obj = objects.find((o) => o.object_api_name === apiName);
                                const label = obj?.object_label ?? apiName;
                                const sel = addSFFieldNames[apiName];
                                const selCount = sel?.length ?? 0;
                                return (
                                  <div key={apiName} className="flex items-center justify-between gap-2">
                                    <span className="text-sm truncate">{label}</span>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 text-xs shrink-0"
                                      onClick={() => loadSFFields(apiName, label)}
                                    >
                                      {selCount > 0 ? `${selCount} field${selCount !== 1 ? 's' : ''}` : 'All fields'}
                                    </Button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
            {addType === 'notion' && (
              <div className="space-y-3">
                <Alert className="py-2 border-border/60 bg-muted/30">
                  <AlertDescription className="text-sm">
                    Create a Notion Internal Integration at <span className="font-mono text-xs">notion.so/my-integrations</span> and share the target page or database with it.
                  </AlertDescription>
                </Alert>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Integration Token</label>
                  <Input
                    placeholder="secret_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                    value={addNotionToken}
                    onChange={(e) => setAddNotionToken(e.target.value)}
                    type="password"
                    autoComplete="off"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Index mode</label>
                  <Select value={addNotionMode} onValueChange={(v: 'page' | 'database') => setAddNotionMode(v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="page">Single page (and child pages)</SelectItem>
                      <SelectItem value="database">Database (all pages)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">{addNotionMode === 'database' ? 'Database URL' : 'Page URL'}</label>
                  <Input
                    placeholder={addNotionMode === 'database' ? 'https://www.notion.so/your-workspace/db-id…' : 'https://www.notion.so/your-workspace/Page-Title-abc123…'}
                    value={addNotionUrl}
                    onChange={(e) => setAddNotionUrl(e.target.value)}
                    type="url"
                  />
                  <p className="text-xs text-muted-foreground">
                    {addNotionMode === 'database'
                      ? 'Index all pages in the database. Share the database with your integration.'
                      : 'The page and all its child pages will be indexed recursively.'}
                  </p>
                </div>
              </div>
            )}
            {addType === 'confluence' && (
              <div className="space-y-3">
                <Alert className="py-2 border-border/60 bg-muted/30">
                  <AlertDescription className="text-sm">Use Confluence email + API token (Atlassian API tokens at id.atlassian.com) or basic auth.</AlertDescription>
                </Alert>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Base URL</label>
                  <Input placeholder="https://your-domain.atlassian.net" value={addConfluenceBaseUrl} onChange={(e) => setAddConfluenceBaseUrl(e.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Email</label>
                    <Input placeholder="you@company.com" value={addConfluenceEmail} onChange={(e) => setAddConfluenceEmail(e.target.value)} type="email" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">API Token</label>
                    <Input placeholder="API token" value={addConfluenceToken} onChange={(e) => setAddConfluenceToken(e.target.value)} type="password" autoComplete="off" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Space keys (comma-separated)</label>
                  <Input placeholder="e.g. DOC, ENG" value={addConfluenceSpaces} onChange={(e) => setAddConfluenceSpaces(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Or CQL query</label>
                  <Input placeholder="e.g. space = DOC" value={addConfluenceCql} onChange={(e) => setAddConfluenceCql(e.target.value)} />
                  <p className="text-xs text-muted-foreground">Leave space keys empty to use CQL only.</p>
                </div>
              </div>
            )}
            {addType === 'jira' && (
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={addJiraUseConnector}
                    onChange={(e) => setAddJiraUseConnector(e.target.checked)}
                    className="rounded border-input"
                  />
                  Use existing Jira connector
                </label>
                {addJiraUseConnector ? (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium">Jira instance <span className="text-destructive">*</span></label>
                      <Select value={addJiraConnectorInstanceId || '__none__'} onValueChange={(v) => setAddJiraConnectorInstanceId(v && v !== '__none__' ? v : '')}>
                        <SelectTrigger><SelectValue placeholder="Select Jira instance…" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">Select instance…</SelectItem>
                          {connectorInstances.filter((i) => i.connectorId === 'jira').map((i) => (
                            <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">Use a connected Jira instance from Connectors.</p>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium">JQL query</label>
                      <Input placeholder="order by updated DESC" value={addJiraJql} onChange={(e) => setAddJiraJql(e.target.value)} />
                    </div>
                  </>
                ) : (
                  <>
                    <Alert className="py-2 border-border/60 bg-muted/30">
                      <AlertDescription className="text-sm">Use Jira email + API token (Atlassian API tokens at id.atlassian.com).</AlertDescription>
                    </Alert>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium">Base URL</label>
                      <Input placeholder="https://your-domain.atlassian.net" value={addJiraBaseUrl} onChange={(e) => setAddJiraBaseUrl(e.target.value)} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1.5">
                        <label className="text-sm font-medium">Email</label>
                        <Input placeholder="you@company.com" value={addJiraEmail} onChange={(e) => setAddJiraEmail(e.target.value)} type="email" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-sm font-medium">API Token</label>
                        <Input placeholder="API token" value={addJiraToken} onChange={(e) => setAddJiraToken(e.target.value)} type="password" autoComplete="off" />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium">JQL query</label>
                      <Input placeholder="order by updated DESC" value={addJiraJql} onChange={(e) => setAddJiraJql(e.target.value)} />
                    </div>
                  </>
                )}
              </div>
            )}
            {addType === 'github' && (
              <div className="space-y-3">
                <Alert className="py-2 border-border/60 bg-muted/30">
                  <AlertDescription className="text-sm">Use a GitHub connector from the Connectors tab to index issues and pull requests.</AlertDescription>
                </Alert>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">GitHub instance <span className="text-destructive">*</span></label>
                  <Select value={addGitHubConnectorInstanceId || '__none__'} onValueChange={(v) => setAddGitHubConnectorInstanceId(v && v !== '__none__' ? v : '')}>
                    <SelectTrigger><SelectValue placeholder="Select GitHub instance…" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Select instance…</SelectItem>
                      {connectorInstances.filter((i) => i.connectorId === 'github').map((i) => (
                        <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Owner <span className="text-destructive">*</span></label>
                    <Input placeholder="owner" value={addGitHubOwner} onChange={(e) => setAddGitHubOwner(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Repository <span className="text-destructive">*</span></label>
                    <Input placeholder="repo" value={addGitHubRepo} onChange={(e) => setAddGitHubRepo(e.target.value)} />
                  </div>
                </div>
              </div>
            )}
            {addType === 'google_sheets' && (
              <div className="space-y-3">
                <Alert className="py-2 border-border/60 bg-muted/30">
                  <AlertDescription className="text-sm">Use a Google Sheets connector from the Connectors tab. Connect first, then pick the spreadsheet and range to index.</AlertDescription>
                </Alert>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Google Sheets instance <span className="text-destructive">*</span></label>
                  <Select value={addGoogleSheetsConnectorInstanceId || '__none__'} onValueChange={(v) => setAddGoogleSheetsConnectorInstanceId(v && v !== '__none__' ? v : '')}>
                    <SelectTrigger><SelectValue placeholder="Select instance…" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Select instance…</SelectItem>
                      {connectorInstances.filter((i) => i.connectorId === 'google-sheets').map((i) => (
                        <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Spreadsheet ID <span className="text-destructive">*</span></label>
                  <Input placeholder="From the sheet URL: .../d/SPREADSHEET_ID/edit" value={addGoogleSheetsSpreadsheetId} onChange={(e) => setAddGoogleSheetsSpreadsheetId(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Range (A1 notation)</label>
                  <Input placeholder="Sheet1!A:Z" value={addGoogleSheetsRange} onChange={(e) => setAddGoogleSheetsRange(e.target.value)} />
                </div>
              </div>
            )}
            {addType === 'gmail' && (
              <div className="space-y-3">
                <Alert className="py-2 border-border/60 bg-muted/30">
                  <AlertDescription className="text-sm">Use a Gmail connector from the Connectors tab. Connect with Google OAuth2 first, then choose which emails to index.</AlertDescription>
                </Alert>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Gmail instance <span className="text-destructive">*</span></label>
                  <Select value={addGmailConnectorInstanceId || '__none__'} onValueChange={(v) => setAddGmailConnectorInstanceId(v && v !== '__none__' ? v : '')}>
                    <SelectTrigger><SelectValue placeholder="Select instance…" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Select instance…</SelectItem>
                      {connectorInstances.filter((i) => i.connectorId === 'gmail').map((i) => (
                        <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Gmail search query <span className="text-destructive">*</span></label>
                  <Input placeholder="e.g. is:inbox, from:user@example.com, label:important" value={addGmailQuery} onChange={(e) => setAddGmailQuery(e.target.value)} />
                  <p className="text-xs text-muted-foreground">Gmail search syntax. Default: is:inbox</p>
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Max messages to index</label>
                  <Input type="number" min={20} max={500} placeholder="200" value={addGmailMaxResults} onChange={(e) => setAddGmailMaxResults(e.target.value)} />
                </div>
              </div>
            )}
            {addType === 'hubspot' && (
              <div className="space-y-3">
                <Alert className="py-2 border-border/60 bg-muted/30">
                  <AlertDescription className="text-sm">Use a HubSpot private app token (Settings → Integrations → Private Apps).</AlertDescription>
                </Alert>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">API Key (Private App Token)</label>
                  <Input placeholder="pat-na1-xxx" value={addHubSpotApiKey} onChange={(e) => setAddHubSpotApiKey(e.target.value)} type="password" autoComplete="off" />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Objects to index</label>
                  <div className="flex flex-wrap gap-2">
                    {['contacts', 'companies', 'deals'].map((obj) => (
                      <label key={obj} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="rounded accent-primary"
                          checked={addHubSpotObjects.includes(obj)}
                          onChange={() => {
                            setAddHubSpotObjects((prev) =>
                              prev.includes(obj) ? prev.filter((o) => o !== obj) : [...prev, obj]
                            );
                          }}
                        />
                        {obj}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {(addType === 'outlook' || addType === 'sharepoint') && (
              <Alert className="py-2 border-sky-200/60 bg-sky-50/40 dark:bg-sky-950/20 dark:border-sky-800/60">
                <AlertDescription className="text-sm">
                  {addType === 'outlook'
                    ? 'You will sign in with Microsoft to index your Outlook mailbox (Inbox). After clicking Add & Index, you will be redirected to Microsoft to authorize access.'
                    : 'You will sign in with Microsoft to index files from your OneDrive or a SharePoint site. After clicking Add & Index, you will be redirected to Microsoft to authorize access.'}
                </AlertDescription>
              </Alert>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={adding}>Cancel</Button>
            <Button onClick={handleAddSource} disabled={adding} className="gap-2">
              {adding && <Loader2 className="h-4 w-4 animate-spin" />}{adding ? 'Indexing…' : 'Add & Index'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── View Indexed Content Dialog ── */}
      <Dialog open={!!viewChunksSource} onOpenChange={(open) => { if (!open) { setViewChunksSource(null); setChunksForSource([]); } }}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>Indexed content: {viewChunksSource?.name}</DialogTitle>
            <DialogDescription>Chunks from this data source stored in your knowledge base.</DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto min-h-0 py-2">
            {loadingChunks ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
            ) : chunksForSource.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4">No chunks found for this source.</p>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">{chunksForSource.length} chunk{chunksForSource.length !== 1 ? 's' : ''}</p>
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {chunksForSource.map((chunk, i) => (
                    <div key={i} className="rounded-md border border-border/60 p-3 bg-muted/20">
                      <p className="text-sm text-foreground whitespace-pre-wrap line-clamp-6">{chunk.text || ''}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Salesforce Field Picker Dialog ── */}
      <Dialog open={!!addSFFieldPickerObj} onOpenChange={(open) => { if (!open) setAddSFFieldPickerObj(null); }}>
        <DialogContent className="sm:max-w-md max-h-[85vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>
              {addSFFieldPickerObj ? `Select fields for ${addSFFieldPickerObj.objectLabel}` : 'Select fields'}
            </DialogTitle>
            <DialogDescription>All fields are selected by default. Deselect any you don&apos;t need.</DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto min-h-0 py-2">
            {addSFLoadingFields ? (
              <div className="flex items-center justify-center py-8 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
            ) : addSFFieldsList.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4">No fields available.</p>
            ) : (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setFieldPickerSelected(addSFFieldsList.map((f) => f.name))}>Select all</Button>
                  <Button variant="outline" size="sm" onClick={() => setFieldPickerSelected([])}>Clear</Button>
                </div>
                <div className="max-h-48 overflow-y-auto rounded-md border border-input p-2 space-y-1">
                  {addSFFieldsList.map((f) => (
                    <label key={f.name} className="flex items-center gap-2 py-1 rounded hover:bg-muted/50 cursor-pointer">
                      <input
                        type="checkbox"
                        className="rounded accent-primary"
                        checked={fieldPickerSelected.includes(f.name)}
                        onChange={() => {
                          setFieldPickerSelected((prev) =>
                            prev.includes(f.name) ? prev.filter((n) => n !== f.name) : [...prev, f.name]
                          );
                        }}
                      />
                      <span className="text-sm">{f.label}</span>
                      <span className="text-xs text-muted-foreground">({f.name})</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddSFFieldPickerObj(null)}>Cancel</Button>
            <Button
              onClick={() => {
                if (addSFFieldPickerObj) applySFFieldSelection(addSFFieldPickerObj.objectName, fieldPickerSelected);
              }}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Create Agent Dialog ── */}
      <Dialog open={createAgentOpen} onOpenChange={(open) => { setCreateAgentOpen(open); if (!open) resetCreateAgent(); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Bot className="h-5 w-5 text-violet-500" />Create Agent</DialogTitle>
            <DialogDescription>Configure an AI agent with custom instructions. It searches your knowledge base before answering.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {createAgentError && <Alert variant="destructive" className="py-2"><AlertDescription className="text-sm">{createAgentError}</AlertDescription></Alert>}
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Name</label>
              <Input placeholder="e.g. Support Assistant, Onboarding Guide" value={newAgentName} onChange={(e) => setNewAgentName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Description <span className="text-muted-foreground font-normal">(optional)</span></label>
              <Input placeholder="e.g. Answers HR policy questions" value={newAgentDesc} onChange={(e) => setNewAgentDesc(e.target.value)} />
            </div>
            {newAgentTools.includes('salesforce') && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Connected org <span className="text-destructive">*</span></label>
                <Select
                  value={newAgentSalesforceOrgId ?? '__none__'}
                  onValueChange={(v) => setNewAgentSalesforceOrgId(v && v !== '__none__' ? v : '')}
                >
                  <SelectTrigger><SelectValue placeholder="Select a connected Salesforce org…" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Select org…</SelectItem>
                    {agentConnectedOrgs.map((o) => (
                      <SelectItem key={o.id} value={o.id}>{o.org_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Use the org from Connect Org. Queries run against this org.</p>
              </div>
            )}
            {newAgentTools.includes('jira') && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Jira instance <span className="text-destructive">*</span></label>
                <Select value={newAgentJiraInstanceId || '__none__'} onValueChange={(v) => setNewAgentJiraInstanceId(v && v !== '__none__' ? v : '')}>
                  <SelectTrigger><SelectValue placeholder="Select Jira instance…" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Select instance…</SelectItem>
                    {connectorInstances.filter((i) => i.connectorId === 'jira').map((i) => (
                      <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Use a connected Jira instance from Connectors.</p>
              </div>
            )}
            {newAgentTools.includes('github') && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">GitHub instance <span className="text-destructive">*</span></label>
                <Select value={newAgentGitHubInstanceId || '__none__'} onValueChange={(v) => setNewAgentGitHubInstanceId(v && v !== '__none__' ? v : '')}>
                  <SelectTrigger><SelectValue placeholder="Select GitHub instance…" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Select instance…</SelectItem>
                    {connectorInstances.filter((i) => i.connectorId === 'github').map((i) => (
                      <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Use a connected GitHub instance from Connectors.</p>
              </div>
            )}
            {newAgentTools.includes('search') && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Data source</label>
                <Select
                  value={newAgentSourceIds[0] ?? '__none__'}
                  onValueChange={(v) => setNewAgentSourceIds(v && v !== '__none__' ? [v] : [])}
                >
                  <SelectTrigger><SelectValue placeholder="Select a data source…" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">No data source (uses all)</SelectItem>
                    {sources.filter((s) => s.status === 'indexed').map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">This agent will search only the selected source. One agent = one data source recommended.</p>
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-sm font-medium">System Instructions <span className="text-muted-foreground font-normal">(optional)</span></label>
              <textarea
                className="w-full min-h-[120px] rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
                placeholder={`You are a helpful assistant for Acme Corp.\nAlways answer in a professional tone.`}
                value={newAgentInstructions}
                onChange={(e) => setNewAgentInstructions(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">Leave blank to use the default knowledge assistant persona.</p>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Tools <span className="text-muted-foreground font-normal">(optional)</span></label>
              <p className="text-xs text-muted-foreground">Enable tool-calling so the agent can search and call APIs on demand.</p>
              <div className="flex flex-wrap gap-2 mt-1">
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={newAgentTools.includes('search')} onChange={() => toggleAgentTool('search')} className="rounded border-input" />
                  Search knowledge base
                </label>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={newAgentTools.includes('http')} onChange={() => toggleAgentTool('http')} className="rounded border-input" />
                  HTTP request
                </label>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={newAgentTools.includes('salesforce')} onChange={() => toggleAgentTool('salesforce')} className="rounded border-input" />
                  Salesforce
                </label>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={newAgentTools.includes('jira')} onChange={() => toggleAgentTool('jira')} className="rounded border-input" />
                  Jira
                </label>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={newAgentTools.includes('github')} onChange={() => toggleAgentTool('github')} className="rounded border-input" />
                  GitHub
                </label>
              </div>
              <p className="text-[10px] text-muted-foreground">If none selected, the agent always searches first, then answers.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateAgentOpen(false)} disabled={creatingAgent}>Cancel</Button>
            <Button onClick={handleCreateAgent} disabled={creatingAgent} className="gap-2">
              {creatingAgent && <Loader2 className="h-4 w-4 animate-spin" />}{creatingAgent ? 'Creating…' : 'Create Agent'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Edit Agent Dialog ── */}
      <Dialog open={editAgentOpen} onOpenChange={(open) => { if (!open) { setEditAgentOpen(false); setEditingAgent(null); setEditAgentSalesforceOrgId(''); setEditAgentJiraInstanceId(''); setEditAgentGitHubInstanceId(''); setEditAgentError(''); } }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Pencil className="h-5 w-5 text-violet-500" />Edit Agent</DialogTitle>
            <DialogDescription>Update agent name, instructions, and tools.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {editAgentError && <Alert variant="destructive" className="py-2"><AlertDescription className="text-sm">{editAgentError}</AlertDescription></Alert>}
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Name</label>
              <Input placeholder="Agent name" value={editAgentName} onChange={(e) => setEditAgentName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Description <span className="text-muted-foreground font-normal">(optional)</span></label>
              <Input placeholder="e.g. Answers HR questions" value={editAgentDesc} onChange={(e) => setEditAgentDesc(e.target.value)} />
            </div>
            {editAgentTools.includes('salesforce') && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Connected org</label>
                <Select
                  value={editAgentSalesforceOrgId ?? '__none__'}
                  onValueChange={(v) => setEditAgentSalesforceOrgId(v && v !== '__none__' ? v : '')}
                >
                  <SelectTrigger><SelectValue placeholder="Select a connected Salesforce org…" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Select org…</SelectItem>
                    {agentConnectedOrgs.map((o) => (
                      <SelectItem key={o.id} value={o.id}>{o.org_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Use the org from Connect Org. Queries run against this org.</p>
              </div>
            )}
            {editAgentTools.includes('jira') && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Jira instance</label>
                <Select value={editAgentJiraInstanceId || '__none__'} onValueChange={(v) => setEditAgentJiraInstanceId(v && v !== '__none__' ? v : '')}>
                  <SelectTrigger><SelectValue placeholder="Select Jira instance…" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Select instance…</SelectItem>
                    {connectorInstances.filter((i) => i.connectorId === 'jira').map((i) => (
                      <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {editAgentTools.includes('github') && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">GitHub instance</label>
                <Select value={editAgentGitHubInstanceId || '__none__'} onValueChange={(v) => setEditAgentGitHubInstanceId(v && v !== '__none__' ? v : '')}>
                  <SelectTrigger><SelectValue placeholder="Select GitHub instance…" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Select instance…</SelectItem>
                    {connectorInstances.filter((i) => i.connectorId === 'github').map((i) => (
                      <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {editAgentTools.includes('search') && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Data source</label>
                <Select
                  value={editAgentSourceIds[0] ?? '__none__'}
                  onValueChange={(v) => setEditAgentSourceIds(v && v !== '__none__' ? [v] : [])}
                >
                  <SelectTrigger><SelectValue placeholder="Select a data source…" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">No data source (uses all)</SelectItem>
                    {sources.filter((s) => s.status === 'indexed').map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">This agent will search only the selected source.</p>
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-sm font-medium">System Instructions</label>
              <textarea
                className="w-full min-h-[120px] rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
                placeholder="You are a helpful assistant…"
                value={editAgentInstructions}
                onChange={(e) => setEditAgentInstructions(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Tools</label>
              <div className="flex flex-wrap gap-2 mt-1">
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={editAgentTools.includes('search')} onChange={() => toggleEditAgentTool('search')} className="rounded border-input" />
                  Search knowledge base
                </label>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={editAgentTools.includes('http')} onChange={() => toggleEditAgentTool('http')} className="rounded border-input" />
                  HTTP request
                </label>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={editAgentTools.includes('salesforce')} onChange={() => toggleEditAgentTool('salesforce')} className="rounded border-input" />
                  Salesforce
                </label>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={editAgentTools.includes('jira')} onChange={() => toggleEditAgentTool('jira')} className="rounded border-input" />
                  Jira
                </label>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={editAgentTools.includes('github')} onChange={() => toggleEditAgentTool('github')} className="rounded border-input" />
                  GitHub
                </label>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditAgentOpen(false)} disabled={savingAgent}>Cancel</Button>
            <Button onClick={handleSaveEditAgent} disabled={savingAgent} className="gap-2">
              {savingAgent && <Loader2 className="h-4 w-4 animate-spin" />}{savingAgent ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Create Workflow Dialog ── */}
      <Dialog open={createWorkflowOpen} onOpenChange={(open) => { setCreateWorkflowOpen(open); if (!open) resetCreateWorkflow(); }}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Zap className="h-5 w-5 text-amber-500" />
              {editingWorkflow ? 'Edit Workflow' : 'Create Workflow'}
            </DialogTitle>
            <DialogDescription>Build a multi-step pipeline that chains search, AI transforms, and webhooks. Use <code className="text-xs bg-muted px-1 py-0.5 rounded">{'{{input}}'}</code> and <code className="text-xs bg-muted px-1 py-0.5 rounded">{'{{steps.0.output}}'}</code> as template variables.</DialogDescription>
          </DialogHeader>
          <div className="space-y-5 py-2">
            {createWorkflowError && <Alert variant="destructive" className="py-2"><AlertDescription className="text-sm">{createWorkflowError}</AlertDescription></Alert>}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Name</label>
                <Input placeholder="e.g. Daily Knowledge Digest" value={wfName} onChange={(e) => setWfName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Description <span className="text-muted-foreground font-normal">(optional)</span></label>
                <Input placeholder="e.g. Searches docs and summarizes" value={wfDesc} onChange={(e) => setWfDesc(e.target.value)} />
              </div>
            </div>

            {!editingWorkflow && (
              <div>
                <label className="text-sm font-medium mb-2 block">Start from template</label>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'blank', name: 'Blank', nameFull: 'Blank workflow', desc: '', steps: [newStep('search')] },
                    {
                      id: 'search-summarize',
                      name: 'Search & summarize',
                      nameFull: 'Search & Summarize',
                      desc: 'Search knowledge base then summarize results',
                      steps: [
                        { ...newStep('search'), config: { query: '{{input}}', limit: '5' } },
                        { ...newStep('transform'), label: 'Summarize', config: { prompt: 'Summarize the following concisely:\n\n{{steps.0.output}}' } },
                      ],
                    },
                    {
                      id: 'ask-agent',
                      name: 'Ask agent',
                      nameFull: 'Ask Agent',
                      desc: 'Single agent step with user input',
                      steps: [{ ...newStep('agent'), config: { message: '{{input}}', instructions: 'You are a helpful assistant. Use the knowledge base context to answer the user.' } }],
                    },
                    {
                      id: 'conditional',
                      name: 'Conditional',
                      nameFull: 'Conditional branch',
                      desc: 'If/else based on input',
                      steps: [
                        { ...newStep('condition'), label: 'If input provided', config: { expression: '{{input}}', operator: 'not_empty' } },
                        { ...newStep('transform'), label: 'When true', config: { prompt: 'User said: {{input}}', run_if: '{{steps.0.output}}', run_if_branch: 'true' } },
                        { ...newStep('transform'), label: 'When false', config: { prompt: 'No input provided.', run_if: '{{steps.0.output}}', run_if_branch: 'false' } },
                      ],
                    },
                  ].map((t) => (
                    <Button
                      key={t.id}
                      variant="outline"
                      size="sm"
                      className="text-xs h-8"
                      onClick={() => {
                        setWfName(t.nameFull);
                        setWfDesc(t.desc);
                        setWfSteps(t.steps.map((s) => ({ ...newStep((s.type || 'search') as WorkflowStepConfig['type']), ...s })));
                      }}
                    >
                      {t.name}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {!editingWorkflow && (
              <div>
                <label className="text-sm font-medium mb-2 block">Import from JSON</label>
                <p className="text-xs text-muted-foreground mb-1.5">Paste exported workflow JSON to load name, description, and steps.</p>
                <textarea
                  className="w-full min-h-[80px] rounded-md border border-input bg-muted/30 px-3 py-2 text-xs font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
                  placeholder='{"name":"My workflow","description":"...","steps":[...]}'
                  value={importWorkflowJson}
                  onChange={(e) => { setImportWorkflowJson(e.target.value); setImportWorkflowError(''); }}
                />
                {importWorkflowError && <p className="text-xs text-destructive mt-1">{importWorkflowError}</p>}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="mt-1.5"
                  onClick={() => {
                    setImportWorkflowError('');
                    try {
                      const data = JSON.parse(importWorkflowJson.trim());
                      const name = typeof data.name === 'string' ? data.name : '';
                      const desc = typeof data.description === 'string' ? data.description : '';
                      const rawSteps = Array.isArray(data.steps) ? data.steps : [];
                      const steps: WorkflowStepConfig[] = rawSteps.map((s: any) => ({
                        ...newStep((s.type || 'search') as WorkflowStepConfig['type']),
                        type: (s.type || 'search') as WorkflowStepConfig['type'],
                        label: typeof s.label === 'string' ? s.label : (s.type || 'search'),
                        config: typeof s.config === 'object' && s.config ? s.config : {},
                      }));
                      setWfName(name);
                      setWfDesc(desc);
                      setWfSteps(steps.length ? steps : [newStep('search')]);
                    } catch (e: any) {
                      setImportWorkflowError(e?.message || 'Invalid JSON');
                    }
                  }}
                >
                  Apply
                </Button>
              </div>
            )}

            {/* Steps */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium">Steps</label>
              </div>
              <div className="space-y-3">
                {wfSteps.map((step, idx) => (
                  <div key={idx} className="rounded-lg border border-border/70 p-3 bg-muted/20 space-y-3">
                    <div className="flex items-center gap-2">
                      <StepTypeIcon type={step.type} />
                      <span className="text-xs text-muted-foreground font-mono">Step {idx + 1}</span>
                      <div className="flex-1 grid grid-cols-2 gap-2">
                        <Select value={step.type} onValueChange={(v) => updateStep(idx, { ...newStep(v as any), label: STEP_TYPE_META[v]?.label ?? v })}>
                          <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="search">Knowledge Search</SelectItem>
                            <SelectItem value="transform">LLM Transform</SelectItem>
                            <SelectItem value="agent">Agent Step</SelectItem>
                            <SelectItem value="condition">Condition (if/else)</SelectItem>
                            <SelectItem value="workflow">Run workflow</SelectItem>
                            <SelectItem value="webhook">Webhook Call</SelectItem>
                            <SelectItem value="http">HTTP Request</SelectItem>
                            <SelectItem value="salesforce">Salesforce</SelectItem>
                          </SelectContent>
                        </Select>
                        <Input
                          className="h-7 text-xs"
                          placeholder="Label"
                          value={step.label}
                          onChange={(e) => updateStep(idx, { label: e.target.value })}
                        />
                      </div>
                      <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive" onClick={() => removeStep(idx)}>
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {/* Type-specific config */}
                    {step.type === 'search' && (
                      <div className="grid gap-2 sm:grid-cols-4">
                        <div className="sm:col-span-3 space-y-1">
                          <label className="text-xs text-muted-foreground">Query</label>
                          <Input className="h-7 text-xs" placeholder="{{input}}" value={step.config.query ?? ''} onChange={(e) => updateStepConfig(idx, 'query', e.target.value)} />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Limit</label>
                          <Input className="h-7 text-xs" type="number" min={1} max={20} value={step.config.limit ?? '5'} onChange={(e) => updateStepConfig(idx, 'limit', e.target.value)} />
                        </div>
                      </div>
                    )}
                    {step.type === 'transform' && (
                      <div className="space-y-1">
                        <label className="text-xs text-muted-foreground">Prompt template</label>
                        <textarea
                          className="w-full min-h-[72px] rounded-md border border-input bg-background px-2 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
                          placeholder="Summarize the following:\n\n{{steps.0.output}}"
                          value={step.config.prompt ?? ''}
                          onChange={(e) => updateStepConfig(idx, 'prompt', e.target.value)}
                        />
                      </div>
                    )}
                    {step.type === 'agent' && (
                      <div className="space-y-2">
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Agent</label>
                          <Select
                            value={step.config.agent_id ?? '__none__'}
                            onValueChange={(v) => updateStepConfig(idx, 'agent_id', v === '__none__' ? '' : v)}
                          >
                            <SelectTrigger className="h-7 text-xs"><SelectValue placeholder="Inline instructions" /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">Inline instructions</SelectItem>
                              {agents.map((a) => (
                                <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <p className="text-[10px] text-muted-foreground">Choose an agent to reuse its system instructions.</p>
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Message</label>
                          <Input className="h-7 text-xs" placeholder="{{input}}" value={step.config.message ?? ''} onChange={(e) => updateStepConfig(idx, 'message', e.target.value)} />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Instructions (optional, overridden if agent chosen)</label>
                          <textarea
                            className="w-full min-h-[56px] rounded-md border border-input bg-background px-2 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
                            placeholder="You are a helpful assistant…"
                            value={step.config.instructions ?? ''}
                            onChange={(e) => updateStepConfig(idx, 'instructions', e.target.value)}
                          />
                        </div>
                      </div>
                    )}
                    {step.type === 'condition' && (
                      <div className="space-y-2">
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Expression</label>
                          <Input className="h-7 text-xs" placeholder="{{steps.0.output}}" value={step.config.expression ?? ''} onChange={(e) => updateStepConfig(idx, 'expression', e.target.value)} />
                        </div>
                        <div className="flex gap-2">
                          <div className="flex-1 space-y-1">
                            <label className="text-xs text-muted-foreground">Operator</label>
                            <Select value={step.config.operator ?? 'not_empty'} onValueChange={(v) => updateStepConfig(idx, 'operator', v)}>
                              <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="not_empty">Not empty</SelectItem>
                                <SelectItem value="contains">Contains</SelectItem>
                                <SelectItem value="equals">Equals</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          {(step.config.operator === 'contains' || step.config.operator === 'equals') && (
                            <div className="flex-1 space-y-1">
                              <label className="text-xs text-muted-foreground">Value</label>
                              <Input className="h-7 text-xs" placeholder="text" value={step.config.value ?? ''} onChange={(e) => updateStepConfig(idx, 'value', e.target.value)} />
                            </div>
                          )}
                        </div>
                        <p className="text-[10px] text-muted-foreground">Outputs true/false. Add &quot;Run if&quot; on the next step: {`{{steps.${idx}.output}}`}</p>
                      </div>
                    )}
                    {step.type === 'workflow' && (
                      <div className="space-y-2">
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Workflow</label>
                          <Select
                            value={step.config.workflow_id ?? ''}
                            onValueChange={(v) => updateStepConfig(idx, 'workflow_id', v)}
                          >
                            <SelectTrigger className="h-7 text-xs"><SelectValue placeholder="Select a workflow" /></SelectTrigger>
                            <SelectContent>
                              {workflows.filter((w) => w.id !== editingWorkflow?.id).map((w) => (
                                <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
                              ))}
                              {workflows.length === 0 && <SelectItem value="" disabled>No other workflows</SelectItem>}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Trigger input (optional)</label>
                          <Input className="h-7 text-xs" placeholder="{{input}}" value={step.config.trigger_input ?? '{{input}}'} onChange={(e) => updateStepConfig(idx, 'trigger_input', e.target.value)} />
                        </div>
                        <p className="text-[10px] text-muted-foreground">Runs the selected workflow; use {`{{input}}`} or {`{{steps.N.output}}`} to pass data.</p>
                      </div>
                    )}
                    {(step.type === 'webhook' || step.type === 'http') && (
                      <div className="space-y-2">
                        <div className="grid gap-2 sm:grid-cols-4">
                          <div className="sm:col-span-3 space-y-1">
                            <label className="text-xs text-muted-foreground">URL</label>
                            <Input className="h-7 text-xs" placeholder="https://api.example.com/…" value={step.config.url ?? ''} onChange={(e) => updateStepConfig(idx, 'url', e.target.value)} />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-muted-foreground">Method</label>
                            <Select value={step.config.method ?? 'POST'} onValueChange={(v) => updateStepConfig(idx, 'method', v)}>
                              <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="GET">GET</SelectItem>
                                <SelectItem value="POST">POST</SelectItem>
                                <SelectItem value="PUT">PUT</SelectItem>
                                <SelectItem value="PATCH">PATCH</SelectItem>
                                <SelectItem value="DELETE">DELETE</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Headers (JSON, optional)</label>
                          <Input className="h-7 text-xs font-mono" placeholder='{"Authorization": "Bearer …"}' value={step.config.headers ?? ''} onChange={(e) => updateStepConfig(idx, 'headers', e.target.value)} />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Body / Params (JSON template)</label>
                          <textarea
                            className="w-full min-h-[56px] rounded-md border border-input bg-background px-2 py-1.5 text-xs font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
                            placeholder={`{"data": "{{steps.0.output}}"}`}
                            value={step.config.payload ?? ''}
                            onChange={(e) => updateStepConfig(idx, 'payload', e.target.value)}
                          />
                        </div>
                      </div>
                    )}
                    {step.type === 'salesforce' && (
                      <div className="space-y-2">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="space-y-1">
                            <label className="text-xs text-muted-foreground">Salesforce Org</label>
                            {wfSfOrgs.length > 0 ? (
                              <Select value={step.config.org_id ?? ''} onValueChange={(v) => updateStepConfig(idx, 'org_id', v)}>
                                <SelectTrigger className="h-7 text-xs"><SelectValue placeholder="Select org…" /></SelectTrigger>
                                <SelectContent>
                                  {wfSfOrgs.map((org) => (
                                    <SelectItem key={org.id} value={org.id}>{org.org_name}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            ) : (
                              <div className="space-y-0.5">
                                <Input className="h-7 text-xs" placeholder="Paste org ID from Dashboard" value={step.config.org_id ?? ''} onChange={(e) => updateStepConfig(idx, 'org_id', e.target.value)} />
                                <p className="text-[10px] text-muted-foreground">
                                  <Link href="/orgs/connect" className="underline hover:text-foreground">Connect Salesforce</Link> to pick from a list.
                                </p>
                              </div>
                            )}
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-muted-foreground">Action</label>
                            <Select value={step.config.action ?? 'query'} onValueChange={(v) => updateStepConfig(idx, 'action', v)}>
                              <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="query">Query (SOQL)</SelectItem>
                                <SelectItem value="create">Create</SelectItem>
                                <SelectItem value="update">Update</SelectItem>
                                <SelectItem value="delete">Delete</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="space-y-1">
                            <label className="text-xs text-muted-foreground">Object</label>
                            <Input className="h-7 text-xs" placeholder="Account, Contact, Lead…" value={step.config.object ?? ''} onChange={(e) => updateStepConfig(idx, 'object', e.target.value)} />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-muted-foreground">Record ID (update/delete)</label>
                            <Input className="h-7 text-xs" placeholder="003…" value={step.config.record_id ?? ''} onChange={(e) => updateStepConfig(idx, 'record_id', e.target.value)} />
                          </div>
                        </div>
                        {step.config.action === 'query' && (
                          <div className="space-y-1">
                            <label className="text-xs text-muted-foreground">SOQL (template)</label>
                            <Input className="h-7 text-xs font-mono" placeholder="SELECT Id, Name FROM Account LIMIT 10" value={step.config.soql ?? ''} onChange={(e) => updateStepConfig(idx, 'soql', e.target.value)} />
                          </div>
                        )}
                        {(step.config.action === 'create' || step.config.action === 'update') && (
                          <div className="space-y-1">
                            <label className="text-xs text-muted-foreground">Data (JSON template)</label>
                            <textarea className="w-full min-h-[56px] rounded-md border border-input bg-background px-2 py-1.5 text-xs font-mono resize-y" placeholder='{"Name": "Acme"}' value={step.config.data ?? '{}'} onChange={(e) => updateStepConfig(idx, 'data', e.target.value)} />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {/* Add step */}
              <div className="mt-3 flex flex-wrap gap-2">
                {(['search', 'transform', 'agent', 'webhook', 'http', 'salesforce'] as const).map((type) => {
                  const meta = STEP_TYPE_META[type];
                  const Icon = meta.icon;
                  return (
                    <Button key={type} variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => addWfStep(type)}>
                      <Icon className={`h-3.5 w-3.5 ${meta.color}`} />+ {meta.label}
                    </Button>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateWorkflowOpen(false)} disabled={creatingWorkflow}>Cancel</Button>
            <Button onClick={handleCreateWorkflow} disabled={creatingWorkflow || wfSteps.length === 0} className="gap-2">
              {creatingWorkflow && <Loader2 className="h-4 w-4 animate-spin" />}
              {creatingWorkflow ? (editingWorkflow ? 'Saving…' : 'Creating…') : (editingWorkflow ? 'Save' : 'Create Workflow')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Run Workflow Dialog ── */}
      <Dialog open={!!runWorkflowTarget} onOpenChange={(open) => { if (!open) { setRunWorkflowTarget(null); setRunOutputs(null); setRunError(''); } }}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Play className="h-5 w-5 text-amber-500" />
              Run: {runWorkflowTarget?.name}
            </DialogTitle>
            <DialogDescription>
              Provide an optional input value. Use <code className="text-xs bg-muted px-1 py-0.5 rounded">{'{{input}}'}</code> in your steps to reference it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Trigger Input <span className="text-muted-foreground font-normal">(optional)</span></label>
              <Input
                placeholder="e.g. What is our refund policy?"
                value={runInput}
                onChange={(e) => setRunInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleRunWorkflow()}
                disabled={runningWorkflow}
              />
            </div>

            {runError && (
              <Alert variant="destructive" className="py-2">
                <AlertDescription className="text-sm">{runError}</AlertDescription>
              </Alert>
            )}

            {runningWorkflow && (
              <div className="flex items-center gap-2 text-muted-foreground text-sm py-4 justify-center">
                <Loader2 className="h-4 w-4 animate-spin" />Running workflow steps…
              </div>
            )}

            {runOutputs && runOutputs.length > 0 && (
              <div className="space-y-3">
                <p className="text-sm font-medium">Results</p>
                {runOutputs.map((out, i) => (
                  <div key={i} className="rounded-lg border border-border/70 p-3 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <StepTypeIcon type={out.type} />
                      <span className="text-xs font-medium">{out.label || out.type}</span>
                      <span className="text-xs text-muted-foreground ml-auto">Step {out.step + 1}</span>
                    </div>
                    {out.input && (
                      <div>
                        <p className="text-xs text-muted-foreground mb-0.5">Input</p>
                        <p className="text-xs bg-muted rounded px-2 py-1 line-clamp-2">{out.input}</p>
                      </div>
                    )}
                    <div>
                      <p className="text-xs text-muted-foreground mb-0.5">Output</p>
                      {out.error ? (
                        <p className="text-xs text-red-500 bg-red-50 dark:bg-red-950/20 rounded px-2 py-1">{out.error}</p>
                      ) : (
                        <p className="text-xs bg-muted rounded px-2 py-1 whitespace-pre-wrap max-h-40 overflow-y-auto">{out.output}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setRunWorkflowTarget(null); setRunOutputs(null); setRunError(''); }}>
              Close
            </Button>
            <Button onClick={handleRunWorkflow} disabled={runningWorkflow} className="gap-2">
              {runningWorkflow ? <><Loader2 className="h-4 w-4 animate-spin" />Running…</> : <><Play className="h-4 w-4" />Run</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Create / Edit Article Dialog ── */}
      <Dialog open={articleDialogOpen} onOpenChange={(open) => { setArticleDialogOpen(open); if (!open) resetArticleDialog(); }}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-emerald-500" />
              {editingArticle ? 'Edit Article' : 'New Article'}
            </DialogTitle>
            <DialogDescription>
              {editingArticle
                ? 'Update the article. Re-publish to sync changes to search.'
                : 'Write a new knowledge base article. Publish it to make it searchable.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Title</label>
              <Input
                placeholder="e.g. How to Configure SSO with Salesforce"
                value={articleTitle}
                onChange={(e) => setArticleTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Content <span className="text-muted-foreground font-normal">(Markdown supported)</span></label>
              <textarea
                className="w-full min-h-[280px] rounded-md border border-input bg-background px-3 py-2 text-sm font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
                placeholder="## Overview&#10;&#10;Write your article content here…&#10;&#10;## Key Points&#10;&#10;- Point one&#10;- Point two"
                value={articleContent}
                onChange={(e) => setArticleContent(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">{articleContent.split(/\s+/).filter(Boolean).length} words</p>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Tags <span className="text-muted-foreground font-normal">(comma separated, optional)</span></label>
              <Input placeholder="e.g. SSO, Salesforce, Security" value={articleTags} onChange={(e) => setArticleTags(e.target.value)} />
            </div>
          </div>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button variant="outline" onClick={() => setArticleDialogOpen(false)} disabled={savingArticle}>Cancel</Button>
            <Button onClick={handleSaveArticle} disabled={savingArticle || !articleTitle.trim()} className="gap-2">
              {savingArticle && <Loader2 className="h-4 w-4 animate-spin" />}
              {savingArticle ? 'Saving…' : editingArticle ? 'Save Changes' : 'Save as Draft'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── AI Generate Article Dialog ── */}
      <Dialog open={generateDialogOpen} onOpenChange={(open) => { setGenerateDialogOpen(open); if (!open) { setGenerateTopic(''); setGenerateError(''); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-violet-500" />
              AI Article Generation
            </DialogTitle>
            <DialogDescription>
              Enter a topic and AI will write a structured article, optionally grounded in your indexed knowledge sources.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {generateError && (
              <Alert variant="destructive" className="py-2">
                <AlertDescription className="text-sm">{generateError}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Topic</label>
              <Input
                placeholder="e.g. Best practices for data migration"
                value={generateTopic}
                onChange={(e) => setGenerateTopic(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleGenerateArticle()}
                disabled={generating}
              />
            </div>
            <div className="flex items-center gap-3 rounded-lg border border-border/60 px-3 py-2.5">
              <input
                id="use-kb"
                type="checkbox"
                checked={generateUseKB}
                onChange={(e) => setGenerateUseKB(e.target.checked)}
                className="h-4 w-4 rounded border-border"
                disabled={generating}
              />
              <div>
                <label htmlFor="use-kb" className="text-sm font-medium cursor-pointer">Ground in knowledge base</label>
                <p className="text-xs text-muted-foreground">Search your indexed sources for relevant context before generating.</p>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setGenerateDialogOpen(false)} disabled={generating}>Cancel</Button>
            <Button onClick={handleGenerateArticle} disabled={generating || !generateTopic.trim()} className="gap-2">
              {generating ? <><Loader2 className="h-4 w-4 animate-spin" />Generating…</> : <><Sparkles className="h-4 w-4" />Generate Article</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
