'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRightLeft,
  Copy,
  Check,
  Loader2,
  Search,
  FileCode,
  AlertTriangle,
  Coins,
  Code2,
  Zap,
  ChevronRight,
  ChevronLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  Cloud,
  ArrowRight,
  Info,
  Database,
  Layers,
  CheckCircle2,
  XCircle,
  Rocket,
  Filter,
  CheckSquare,
  Square,
  Plus,
  PackagePlus,
  AlertCircle,
  Edit2,
  ShieldCheck,
  History,
  X,
  Save,
  StickyNote,
  Eye,
  Download,
} from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useApi } from '@/hooks/useApi';
import { useConnections } from '@/hooks/useConnections';
import { OrbitLoader } from '@/components/orbit-loader';

// ─── Types ───

type ComponentType = 'apex_class' | 'trigger' | 'flow' | 'lwc' | 'aura';
type ConverterMode = 'code' | 'schema';

interface ComponentItem {
  id: string;
  name: string;
  type: ComponentType;
  label: string;
  code?: string;
  apiVersion?: string;
  status?: string;
  flowDef?: any;  // raw SF flow definition (decisions, assignments, etc.)
}

interface OrgInfo {
  orgName: string;
  instanceUrl: string;
  targetCrmId: string | null;
}

interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  model: string;
}

interface SchemaField {
  name: string;
  label: string;
  type: string;
  custom: boolean;
  required: boolean;
  unique: boolean;
  length?: number;
  referenceTo?: string;
  picklistValues?: any[];
  formula?: string;
}

interface SchemaObject {
  name: string;
  label: string;
  custom: boolean;
  fieldCount: number;
  fields: SchemaField[];
}

interface ObjectMapping {
  salesforceObject: string;
  targetObject: string;
  targetObjectLabel: string;
  notes: string | null;
  requiresCustom: boolean;
}

interface FieldTypeMapping {
  salesforceType: string;
  targetType: string;
  notes: string | null;
}

interface DeployResult {
  success: boolean;
  entityCreated: boolean;
  fieldsCreated: number;
  fieldsErrored: number;
  errors: string[];
  details: { field: string; status: string; error?: string }[];
}

interface ValidateResult {
  verdict: 'PASS' | 'FAIL' | 'SKIP';
  issues: string[];
  fixed_code: string;
}

interface HistoryItem {
  id: string;
  component_name: string;
  component_type: string;
  target_language: string;
  input_tokens: number;
  output_tokens: number;
  model: string;
  cost_usd: number;
  created_at: string;
}

interface DeployHistoryItem {
  id: string;
  component_name: string;
  component_type: string;
  target_crm: string;
  status: string;
  error_message?: string;
  log_text?: string;
  edit_url?: string;
  run_url?: string;
  created_at: string;
}

// ─── Pricing ───

const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  'gpt-4o': { input: 2.5, output: 10 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-4-turbo': { input: 10, output: 30 },
  'gpt-4': { input: 30, output: 60 },
  'gpt-3.5-turbo': { input: 0.5, output: 1.5 },
  'claude-opus-4-20250514': { input: 15, output: 75 },
  'claude-sonnet-4-20250514': { input: 3, output: 15 },
  'claude-haiku-3-5-20241022': { input: 0.8, output: 4 },
  'command-r-plus-08-2024': { input: 2.5, output: 10 },
  'command-r-08-2024': { input: 0.15, output: 0.6 },
  'gemini-1.5-pro': { input: 1.25, output: 5 },
  'gemini-1.5-flash': { input: 0.075, output: 0.3 },
  'gemini-2.0-flash': { input: 0.1, output: 0.4 },
};

function calculateCost(usage: TokenUsage) {
  const pricing = MODEL_PRICING[usage.model] || { input: 1, output: 2 };
  const inputCost = (usage.input_tokens / 1_000_000) * pricing.input;
  const outputCost = (usage.output_tokens / 1_000_000) * pricing.output;
  return { inputCost, outputCost, totalCost: inputCost + outputCost };
}

// ─── Constants ───

const TYPE_LABELS: Record<ComponentType, string> = {
  apex_class: 'Apex Classes',
  trigger: 'Triggers',
  flow: 'Flows',
  lwc: 'LWC',
  aura: 'Aura',
};

const TYPE_ICONS: Record<ComponentType, string> = {
  apex_class: 'CLS',
  trigger: 'TRG',
  flow: 'FLW',
  lwc: 'LWC',
  aura: 'AUR',
};

const TYPE_COLORS: Record<ComponentType, { bg: string; text: string; border: string; dot: string }> = {
  apex_class: { bg: 'bg-blue-500/10', text: 'text-blue-600 dark:text-blue-400', border: 'border-blue-500/20', dot: 'bg-blue-500' },
  trigger: { bg: 'bg-amber-500/10', text: 'text-amber-600 dark:text-amber-400', border: 'border-amber-500/20', dot: 'bg-amber-500' },
  flow: { bg: 'bg-emerald-500/10', text: 'text-emerald-600 dark:text-emerald-400', border: 'border-emerald-500/20', dot: 'bg-emerald-500' },
  lwc: { bg: 'bg-purple-500/10', text: 'text-purple-600 dark:text-purple-400', border: 'border-purple-500/20', dot: 'bg-purple-500' },
  aura: { bg: 'bg-pink-500/10', text: 'text-pink-600 dark:text-pink-400', border: 'border-pink-500/20', dot: 'bg-pink-500' },
};

const TARGET_CRM_LABELS: Record<string, { label: string; language: string }> = {
  dynamics365: { label: 'Dynamics 365', language: 'C#' },
  hubspot: { label: 'HubSpot', language: 'JavaScript' },
  zoho: { label: 'Zoho CRM', language: 'Deluge' },
  pipedrive: { label: 'Pipedrive', language: 'JavaScript' },
  freshsales: { label: 'Freshsales', language: 'JavaScript' },
};

// ─── Mapping Helpers ───

function getD365ObjectMapping(sfName: string, dbMappings: ObjectMapping[]) {
  const found = dbMappings.find((m) => m.salesforceObject === sfName);
  if (found) return { entity: found.targetObject, label: found.targetObjectLabel, isCustom: found.requiresCustom, notes: found.notes };
  // Fallback: custom objects get new_ prefix
  const baseName = sfName.replace(/__c$/, '').toLowerCase();
  return { entity: `new_${baseName}`, label: sfName, isCustom: true, notes: 'Auto-mapped (custom object)' };
}

function getD365FieldTypeMapping(sfType: string, dbMappings: FieldTypeMapping[]) {
  const found = dbMappings.find((m) => m.salesforceType === sfType.toLowerCase());
  if (found) return { targetType: found.targetType, notes: found.notes };
  return { targetType: 'SingleLine.Text', notes: 'Manual mapping required' };
}

// ─── Flow Code Builder ───

function buildFlowCode(flow: any): string {
  const lines: string[] = [];
  const name = flow.name || flow.label || 'Unknown';

  lines.push(`// ─── Flow: ${name} ───`);
  lines.push(`// Type: ${flow.processType || 'Unknown'}  |  Status: ${flow.status || 'Unknown'}  |  Trigger: ${flow.triggerType || 'None'}`);
  if (flow.description) lines.push(`// Description: ${flow.description}`);
  if (flow.lastModifiedDate) lines.push(`// Last Modified: ${flow.lastModifiedDate}`);
  lines.push('');

  const def = flow.definition;
  if (!def) {
    lines.push('// No flow definition available.');
    lines.push('// Re-extract metadata to fetch full flow logic.');
    return lines.join('\n');
  }

  // Start element
  if (def.start) {
    lines.push('// ─── START ───');
    lines.push(JSON.stringify(def.start, null, 2));
    lines.push('');
  }

  // Variables
  if (def.variables?.length) {
    lines.push(`// ─── VARIABLES (${def.variables.length}) ───`);
    lines.push(JSON.stringify(def.variables, null, 2));
    lines.push('');
  }

  // Formulas
  if (def.formulas?.length) {
    lines.push(`// ─── FORMULAS (${def.formulas.length}) ───`);
    lines.push(JSON.stringify(def.formulas, null, 2));
    lines.push('');
  }

  // Decisions
  if (def.decisions?.length) {
    lines.push(`// ─── DECISIONS (${def.decisions.length}) ───`);
    lines.push(JSON.stringify(def.decisions, null, 2));
    lines.push('');
  }

  // Assignments
  if (def.assignments?.length) {
    lines.push(`// ─── ASSIGNMENTS (${def.assignments.length}) ───`);
    lines.push(JSON.stringify(def.assignments, null, 2));
    lines.push('');
  }

  // Record Lookups
  if (def.recordLookups?.length) {
    lines.push(`// ─── RECORD LOOKUPS (${def.recordLookups.length}) ───`);
    lines.push(JSON.stringify(def.recordLookups, null, 2));
    lines.push('');
  }

  // Record Creates
  if (def.recordCreates?.length) {
    lines.push(`// ─── RECORD CREATES (${def.recordCreates.length}) ───`);
    lines.push(JSON.stringify(def.recordCreates, null, 2));
    lines.push('');
  }

  // Record Updates
  if (def.recordUpdates?.length) {
    lines.push(`// ─── RECORD UPDATES (${def.recordUpdates.length}) ───`);
    lines.push(JSON.stringify(def.recordUpdates, null, 2));
    lines.push('');
  }

  // Record Deletes
  if (def.recordDeletes?.length) {
    lines.push(`// ─── RECORD DELETES (${def.recordDeletes.length}) ───`);
    lines.push(JSON.stringify(def.recordDeletes, null, 2));
    lines.push('');
  }

  // Action Calls
  if (def.actionCalls?.length) {
    lines.push(`// ─── ACTION CALLS (${def.actionCalls.length}) ───`);
    lines.push(JSON.stringify(def.actionCalls, null, 2));
    lines.push('');
  }

  // Loops
  if (def.loops?.length) {
    lines.push(`// ─── LOOPS (${def.loops.length}) ───`);
    lines.push(JSON.stringify(def.loops, null, 2));
    lines.push('');
  }

  // Screens
  if (def.screens?.length) {
    lines.push(`// ─── SCREENS (${def.screens.length}) ───`);
    lines.push(JSON.stringify(def.screens, null, 2));
    lines.push('');
  }

  // Subflows
  if (def.subflows?.length) {
    lines.push(`// ─── SUBFLOWS (${def.subflows.length}) ───`);
    lines.push(JSON.stringify(def.subflows, null, 2));
    lines.push('');
  }

  // Waits
  if (def.waits?.length) {
    lines.push(`// ─── WAITS (${def.waits.length}) ───`);
    lines.push(JSON.stringify(def.waits, null, 2));
    lines.push('');
  }

  // Process Metadata Values
  if (def.processMetadataValues?.length) {
    lines.push(`// ─── PROCESS METADATA VALUES (${def.processMetadataValues.length}) ───`);
    lines.push(JSON.stringify(def.processMetadataValues, null, 2));
    lines.push('');
  }

  // If nothing was found in definition
  if (lines.length <= 5) {
    lines.push('// Flow definition is empty — this flow may have no elements.');
  }

  return lines.join('\n');
}

// ─── Deployability ───

const DEPLOYABLE_D365_TYPES = new Set([
  'SingleLine.Text', 'SingleLine.Email', 'SingleLine.Phone', 'SingleLine.URL',
  'Multiple Lines of Text', 'Whole Number', 'Floating Point Number',
  'Decimal Number', 'Currency', 'Two Options', 'Date Only', 'Date and Time',
]);

// ─── Component ───

export default function CodeConverterPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const orgId = params.orgId as string;
  const urlPlanId = searchParams.get('planId');
  const { apiFetch, apiStream, isReady } = useApi();
  const { hasLLM, loading: connectionsLoading } = useConnections();

  // Shared state
  const [orgInfo, setOrgInfo] = useState<OrgInfo | null>(null);
  const [loadingMetadata, setLoadingMetadata] = useState(true);
  const [mode, setMode] = useState<ConverterMode>('code');

  // Code mode state
  const [components, setComponents] = useState<ComponentItem[]>([]);
  const [selectedType, setSelectedType] = useState<ComponentType | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedComponent, setSelectedComponent] = useState<ComponentItem | null>(null);
  const [convertedCode, setConvertedCode] = useState<string | null>(null);
  const [conversionNotes, setConversionNotes] = useState<string[]>([]);
  const [converting, setConverting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [targetInfo, setTargetInfo] = useState<{ language: string; crm: string } | null>(null);
  const [tokenUsage, setTokenUsage] = useState<TokenUsage | null>(null);

  // Edit / Validate / History state
  const [editMode, setEditMode] = useState(false);
  const [editedCode, setEditedCode] = useState('');
  const [validating, setValidating] = useState(false);
  const [validateResult, setValidateResult] = useState<ValidateResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [showNotesModal, setShowNotesModal] = useState(false);
  const [isLoadedFromSaved, setIsLoadedFromSaved] = useState(false);
  const [showDeployHistory, setShowDeployHistory] = useState(false);
  const [deployHistoryItems, setDeployHistoryItems] = useState<DeployHistoryItem[]>([]);
  const [loadingDeployHistory, setLoadingDeployHistory] = useState(false);
  const [deployLogs, setDeployLogs] = useState<string[]>([]);
  const [flowTab, setFlowTab] = useState<'raw' | 'visual' | 'chart' | 'xml'>('raw');

  // Power Automate deploy state (flows)
  const [paEnvs, setPaEnvs] = useState<{ id: string; displayName: string; isDefault: boolean }[]>([]);
  const [paEnvLoading, setPaEnvLoading] = useState(false);
  const [paDeployOpen, setPaDeployOpen] = useState(false);
  const [paEnvId, setPaEnvId] = useState('');
  const [paDeploying, setPaDeploying] = useState(false);
  const [paResult, setPaResult] = useState<{ ok: boolean; editUrl?: string; runUrl?: string; error?: string } | null>(null);

  // D365 code deploy state (apex, lwc, aura, trigger)
  const [d365DeployOpen, setD365DeployOpen] = useState(false);
  const [d365Deploying, setD365Deploying] = useState(false);
  const [d365DeployResult, setD365DeployResult] = useState<{
    success: boolean; isManual?: boolean; fallback?: boolean;
    resourceId?: string; editUrl?: string; resourceName?: string;
    assemblyId?: string; stepIds?: string[]; logText?: string; errors?: string[];
    instructions?: string[]; message?: string; error?: string;
    pluginRegistrationUrl?: string; dotnetAvailable?: boolean;
  } | null>(null);

  // Rulebook editor state
  const [rulebookOpen, setRulebookOpen] = useState(false);
  const [rulebookType, setRulebookType] = useState('');
  const [rulebookData, setRulebookData] = useState<{ title: string; system_prompt: string; rules: string } | null>(null);
  const [rulebookSaving, setRulebookSaving] = useState(false);

  // Panel collapse state
  const [sourceCollapsed, setSourceCollapsed] = useState(false);

  // Conversion step progress
  const [conversionSteps, setConversionSteps] = useState<{ id: string; label: string; status: 'pending' | 'in_progress' | 'done' | 'error' }[]>([]);

  // Mermaid chart state
  const [mermaidSvg, setMermaidSvg] = useState('');
  const [chartZoom, setChartZoom] = useState(0.65);
  const [chartPan, setChartPan] = useState({ x: 0, y: 0 });
  const chartDragRef = useRef<{ dragging: boolean; startX: number; startY: number; panX: number; panY: number }>({ dragging: false, startX: 0, startY: 0, panX: 0, panY: 0 });
  const chartContainerRef = useRef<HTMLDivElement>(null);

  // Schema mode state
  const [schemaObjects, setSchemaObjects] = useState<SchemaObject[]>([]);
  const [selectedObject, setSelectedObject] = useState<SchemaObject | null>(null);
  const [objectSearch, setObjectSearch] = useState('');
  const [objectMappings, setObjectMappings] = useState<ObjectMapping[]>([]);
  const [fieldTypeMappings, setFieldTypeMappings] = useState<FieldTypeMapping[]>([]);

  // Deploy state
  const [deployDialogOpen, setDeployDialogOpen] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [deployResult, setDeployResult] = useState<DeployResult | null>(null);

  // Field selection & overrides (schema mode)
  const [selectedFields, setSelectedFields] = useState<Set<string>>(new Set());
  const [fieldNameOverrides, setFieldNameOverrides] = useState<Record<string, string>>({});
  const [showOnlyDeployable, setShowOnlyDeployable] = useState(false);


  // Track last auto-selected object to prevent field reset on re-render
  const lastAutoSelectedObject = useRef<string | null>(null);

  // Add to Plan state
  const [planDialogOpen, setPlanDialogOpen] = useState(false);
  const [planDialogMode, setPlanDialogMode] = useState<'schema' | 'code'>('schema');
  const [existingPlans, setExistingPlans] = useState<{ id: string; name: string; status: string; totalItems: number }[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string | ''>('');
  const [newPlanName, setNewPlanName] = useState('');
  const [newPlanDesc, setNewPlanDesc] = useState('');
  const [creatingNewPlan, setCreatingNewPlan] = useState(false);
  const [addingToPlan, setAddingToPlan] = useState(false);

  const targetCrm = orgInfo?.targetCrmId
    ? TARGET_CRM_LABELS[orgInfo.targetCrmId] || { label: orgInfo.targetCrmId, language: 'C#' }
    : { label: 'Dynamics 365', language: 'C#' };

  // ─── Load Data ───

  const loadData = useCallback(async () => {
    try {
      const [orgData, metaData, schemaMappings] = await Promise.all([
        apiFetch(`/api/orgs/${orgId}`),
        apiFetch(`/api/orgs/${orgId}/metadata`).catch(() => null),
        apiFetch(`/api/orgs/${orgId}/schema-mappings`).catch(() => null),
      ]);

      setOrgInfo({
        orgName: orgData.orgName || orgData.orgId || 'Unknown',
        instanceUrl: orgData.instanceUrl || '',
        targetCrmId: orgData.targetCrmId || null,
      });

      if (schemaMappings) {
        setObjectMappings(schemaMappings.objectMappings || []);
        setFieldTypeMappings(schemaMappings.fieldTypeMappings || []);
      }

      if (metaData?.metadata) {
        const md = metaData.metadata;
        const items: ComponentItem[] = [];

        // Build code components
        for (const cls of md.apexClasses || []) {
          items.push({ id: cls.id || cls.name, name: cls.name, type: 'apex_class', label: cls.name, code: cls.body || '// No source code available', apiVersion: cls.apiVersion, status: cls.status });
        }
        for (const trg of md.apexTriggers || []) {
          items.push({ id: trg.id || trg.name, name: trg.name, type: 'trigger', label: `${trg.name} (${trg.tableEnumOrId || 'Unknown'})`, code: trg.body || '// No source code available', apiVersion: trg.apiVersion, status: trg.status });
        }
        for (const flow of md.flows || []) {
          const flowCode = buildFlowCode(flow);
          items.push({ id: flow.id || flow.name, name: flow.name || flow.label, type: 'flow', label: flow.label || flow.name, code: flowCode, status: flow.status, flowDef: flow.definition || null });
        }
        for (const lwc of md.lwcComponents || []) {
          let code = '';
          if (lwc.files && lwc.files.length > 0) {
            code = lwc.files.map((f: any) => `// ─── ${f.filePath || 'file'} ───\n${f.source || '// Empty file'}`).join('\n\n');
          } else {
            code = `// Lightning Web Component: ${lwc.developerName}\n// No source files available`;
          }
          items.push({ id: lwc.id || lwc.developerName, name: lwc.developerName, type: 'lwc', label: lwc.masterLabel || lwc.developerName, code, apiVersion: lwc.apiVersion });
        }
        for (const aura of md.auraComponents || []) {
          let code = '';
          if (aura.files && aura.files.length > 0) {
            code = aura.files.map((f: any) => `// ─── ${f.defType || 'file'} (${f.format || ''}) ───\n${f.source || '// Empty file'}`).join('\n\n');
          } else {
            code = `// Aura Component: ${aura.developerName}\n// No source files available`;
          }
          items.push({ id: aura.id || aura.developerName, name: aura.developerName, type: 'aura', label: aura.masterLabel || aura.developerName, code, apiVersion: aura.apiVersion });
        }
        setComponents(items);

        // Build schema objects
        const objects: SchemaObject[] = (md.objects || []).map((obj: any) => ({
          name: obj.name,
          label: obj.label || obj.name,
          custom: !!obj.custom,
          fieldCount: obj.fieldCount || (obj.fields || []).length,
          fields: (obj.fields || []).map((f: any) => ({
            name: f.name,
            label: f.label || f.name,
            type: f.type || 'string',
            custom: !!f.custom,
            required: !!f.required,
            unique: !!f.unique,
            length: f.length,
            referenceTo: f.referenceTo,
            picklistValues: f.picklistValues,
            formula: f.formula,
          })),
        }));
        setSchemaObjects(objects);
      }
    } catch (error) {
      console.error('Failed to load data:', error);
    } finally {
      setLoadingMetadata(false);
    }
  }, [apiFetch, orgId]);

  useEffect(() => {
    if (!isReady) return;
    loadData();
  }, [isReady, loadData]);

  // Mermaid chart rendering
  useEffect(() => {
    if (flowTab !== 'chart' || !selectedComponent?.flowDef) return;
    setMermaidSvg('');
    setChartPan({ x: 0, y: 0 });
    setChartZoom(0.65);
    const chartDef = buildMermaidChart(selectedComponent.flowDef);
    const renderChart = async () => {
      if (typeof window === 'undefined') return;
      const win = window as any;
      if (!win.mermaid) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js';
          script.onload = () => resolve();
          script.onerror = () => reject(new Error('Failed to load Mermaid'));
          document.head.appendChild(script);
        });
      }
      win.mermaid.initialize({
        startOnLoad: false,
        theme: 'dark',
        securityLevel: 'loose',
        flowchart: { curve: 'basis', useMaxWidth: false, htmlLabels: false },
        themeVariables: {
          darkMode: true,
          background: '#1a1a2e',
          primaryColor: '#3b82f6',
          primaryTextColor: '#f1f5f9',
          edgeLabelBackground: '#1e293b',
          lineColor: '#64748b',
        },
      });
      const id = `mermaid-chart-${Date.now()}`;
      try {
        const { svg } = await win.mermaid.render(id, chartDef);
        setMermaidSvg(svg);
      } catch (e) {
        setMermaidSvg(`<pre style="color:#f87171;padding:12px">Chart error: ${String(e)}</pre>`);
      }
    };
    renderChart().catch(console.error);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flowTab, selectedComponent?.id]);

  // ─── Code Mode Logic ───

  const filteredComponents = components.filter((c) => {
    const matchesType = selectedType === 'all' || c.type === selectedType;
    const matchesSearch = !searchQuery || (c.name || '').toLowerCase().includes(searchQuery.toLowerCase()) || (c.label || '').toLowerCase().includes(searchQuery.toLowerCase());
    return matchesType && matchesSearch;
  });

  const typeCounts = components.reduce((acc, c) => { acc[c.type] = (acc[c.type] || 0) + 1; return acc; }, {} as Record<string, number>);

  const handleConvert = async () => {
    if (!selectedComponent || !selectedComponent.code) return;
    setConverting(true);
    setConvertedCode(null);
    setConversionNotes([]);
    setTargetInfo(null);
    setTokenUsage(null);
    setEditMode(false);
    setValidateResult(null);
    setSavedId(null);
    setFlowTab('raw');
    setPaResult(null);
    setMermaidSvg('');
    setConversionSteps([
      { id: 'reading_rulebook', label: 'Reading rulebook', status: 'pending' },
      { id: 'analyzing_code',   label: 'Analysing source code', status: 'pending' },
      { id: 'loading_mappings', label: 'Loading field mappings', status: 'pending' },
      { id: 'calling_ai',       label: 'Calling AI model', status: 'pending' },
    ]);

    let finalConverted = '';
    let finalNotes: string[] = [];
    let finalUsage: TokenUsage | null = null;
    let finalTarget: { language: string; crm: string } | null = null;

    try {
      const gen = apiStream(`/api/orgs/${orgId}/migrate/stream`, {
        method: 'POST',
        body: JSON.stringify({
          code: selectedComponent.code,
          componentType: selectedComponent.type === 'apex_class' ? 'class' : selectedComponent.type,
        }),
      });

      for await (const event of gen) {
        if (event.type === 'step') {
          setConversionSteps(prev =>
            prev.map(s => s.id === event.id ? { ...s, status: event.status } : s)
          );
        } else if (event.type === 'convert_done') {
          finalConverted = event.convertedCode || '// No conversion result';
          finalNotes = event.notes || [];
          finalUsage = event.usage || null;
          finalTarget = { language: event.targetLanguage || targetCrm.language, crm: event.targetCrm || targetCrm.label };
        } else if (event.type === 'error') {
          throw new Error(event.message || 'Conversion failed');
        }
      }

      if (finalConverted) {
        setConvertedCode(finalConverted);
        setConversionNotes(finalNotes);
        if (finalUsage) setTokenUsage(finalUsage);
        if (finalTarget) setTargetInfo(finalTarget);
        setIsLoadedFromSaved(false);
        // Auto-save the conversion
        try {
          const cost = finalUsage ? calculateCost(finalUsage).totalCost : 0;
          const saveRes = await apiFetch(`/api/orgs/${orgId}/conversions`, {
            method: 'POST',
            body: JSON.stringify({
              component_name: selectedComponent.name,
              component_type: selectedComponent.type,
              source_code: selectedComponent.code?.substring(0, 10000),
              converted_code: finalConverted,
              target_crm: orgInfo?.targetCrmId || 'dynamics365',
              target_language: finalTarget?.language || targetCrm.language,
              notes: finalNotes,
              input_tokens: finalUsage?.input_tokens || 0,
              output_tokens: finalUsage?.output_tokens || 0,
              model: finalUsage?.model || '',
              cost_usd: cost,
            }),
          });
          setSavedId(saveRes.id);
        } catch {
          // auto-save failed silently; user can still manually save
        }
      } else {
        setConvertedCode('// No conversion result');
      }
    } catch (error: any) {
      setConvertedCode(`// Conversion failed\n// Error: ${error.message || 'Unknown error'}`);
      setConversionNotes([error.message || 'Conversion failed']);
    } finally {
      setConverting(false);
    }
  };

  const handleCopy = async () => {
    if (!convertedCode) return;
    try {
      await navigator.clipboard.writeText(convertedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = convertedCode;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleValidate = async () => {
    const codeToValidate = editMode ? editedCode : (convertedCode || '');
    if (!codeToValidate) return;
    setValidating(true);
    setValidateResult(null);
    try {
      const result = await apiFetch(`/api/orgs/${orgId}/conversions/validate`, {
        method: 'POST',
        body: JSON.stringify({
          code: codeToValidate,
          component_type: selectedComponent?.type || 'apex_class',
          target_crm: orgInfo?.targetCrmId || 'dynamics365',
          target_language: targetCrm.language,
        }),
      });
      setValidateResult(result as ValidateResult);
    } catch (e: any) {
      setValidateResult({ verdict: 'SKIP', issues: [e.message || 'Validation failed'], fixed_code: '' });
    } finally {
      setValidating(false);
    }
  };

  const handleSave = async () => {
    if (!convertedCode || !selectedComponent) return;
    setSaving(true);
    try {
      const cost = tokenUsage ? calculateCost(tokenUsage).totalCost : 0;
      const result = await apiFetch(`/api/orgs/${orgId}/conversions`, {
        method: 'POST',
        body: JSON.stringify({
          component_name: selectedComponent.name,
          component_type: selectedComponent.type,
          source_code: selectedComponent.code?.substring(0, 10000),
          converted_code: editMode ? editedCode : convertedCode,
          target_crm: orgInfo?.targetCrmId || 'dynamics365',
          target_language: targetCrm.language,
          notes: conversionNotes,
          input_tokens: tokenUsage?.input_tokens || 0,
          output_tokens: tokenUsage?.output_tokens || 0,
          model: tokenUsage?.model || '',
          cost_usd: cost,
        }),
      });
      setSavedId(result.id);
    } catch (e: any) {
      alert(`Save failed: ${e.message || 'Unknown error'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdited = async () => {
    if (!savedId) {
      await handleSave();
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/api/orgs/${orgId}/conversions/${savedId}`, {
        method: 'PUT',
        body: JSON.stringify({ converted_code: editedCode }),
      });
      setConvertedCode(editedCode);
      setEditMode(false);
    } catch (e: any) {
      alert(`Update failed: ${e.message || 'Unknown error'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleLoadHistory = async () => {
    setLoadingHistory(true);
    try {
      const componentFilter = selectedComponent
        ? `&component_name=${encodeURIComponent(selectedComponent.name)}`
        : '';
      const res = await apiFetch(`/api/orgs/${orgId}/conversions?limit=50${componentFilter}`);
      setHistoryItems(res.items || []);
    } catch {
      setHistoryItems([]);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleLoadDeployHistory = async () => {
    setLoadingDeployHistory(true);
    try {
      const componentFilter = selectedComponent
        ? `&component_name=${encodeURIComponent(selectedComponent.name)}`
        : '';
      const res = await apiFetch(`/api/orgs/${orgId}/deployment-logs?limit=20${componentFilter}`);
      setDeployHistoryItems(res.logs || []);
    } catch {
      setDeployHistoryItems([]);
    } finally {
      setLoadingDeployHistory(false);
    }
  };

  const handleDeleteHistoryItem = async (id: string) => {
    try {
      await apiFetch(`/api/orgs/${orgId}/conversions/${id}`, { method: 'DELETE' });
      setHistoryItems((prev) => prev.filter((h) => h.id !== id));
    } catch {
      // ignore
    }
  };

  const downloadHistoryItem = async (item: HistoryItem) => {
    try {
      const full = await apiFetch(`/api/orgs/${orgId}/conversions/${item.id}`);
      const ext = item.target_language === 'C#' ? 'cs' : item.target_language === 'JavaScript' ? 'js' : 'txt';
      const notes: string[] = full.notes || [];
      const notesText = notes.length
        ? `\n\n/* ── Conversion Notes ──\n${notes.map((n: string, i: number) => `${i + 1}. ${n}`).join('\n')}\n*/`
        : '';
      const header = `// ${item.component_name} — Converted ${new Date(item.created_at).toLocaleString()}\n// Model: ${item.model || 'unknown'} | Tokens: ${item.input_tokens}/${item.output_tokens} | Cost: $${(item.cost_usd || 0).toFixed(4)}\n\n`;
      const content = header + (full.converted_code || '') + notesText;
      const blob = new Blob([content], { type: 'text/plain' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${item.component_name}_${item.id.slice(0, 8)}.${ext}`;
      a.click();
    } catch (e: any) {
      alert('Download failed: ' + (e.message || 'Unknown error'));
    }
  };

  const handleSelectComponent = async (comp: ComponentItem) => {
    setSelectedComponent(comp);
    setConvertedCode(null);
    setConversionNotes([]);
    setTokenUsage(null);
    setSavedId(null);
    setTargetInfo(null);
    setValidateResult(null);
    setEditMode(false);
    setIsLoadedFromSaved(false);
    // Load latest saved conversion for this component
    try {
      const res = await apiFetch(`/api/orgs/${orgId}/conversions/latest?component_name=${encodeURIComponent(comp.name)}`);
      if (res && res.converted_code) {
        setConvertedCode(res.converted_code);
        setConversionNotes(res.notes || []);
        setSavedId(res.id);
        if (res.input_tokens || res.output_tokens) {
          setTokenUsage({ input_tokens: res.input_tokens || 0, output_tokens: res.output_tokens || 0, model: res.model || '' });
        }
        if (res.target_language || res.target_crm) {
          setTargetInfo({ language: res.target_language || '', crm: res.target_crm || '' });
        }
        setIsLoadedFromSaved(true);
      }
    } catch {
      // no saved conversion for this component
    }
  };

  // ─── PA Deploy ───

  const handleOpenPaDeploy = async () => {
    setPaDeployOpen(true);
    setPaResult(null);
    if (paEnvs.length === 0) {
      setPaEnvLoading(true);
      try {
        const res = await apiFetch(`/api/orgs/${orgId}/pa-environments`);
        const envs = res.environments || [];
        setPaEnvs(envs);
        const def = envs.find((e: any) => e.isDefault);
        if (def) setPaEnvId(def.id);
        else if (envs.length > 0) setPaEnvId(envs[0].id);
      } catch (e: any) {
        setPaResult({ ok: false, error: e.message || 'Failed to load PA environments' });
      } finally {
        setPaEnvLoading(false);
      }
    }
  };

  const handlePaDeploy = async () => {
    if (!paEnvId || !convertedCode || !selectedComponent) return;
    setPaDeploying(true);
    setPaResult(null);
    try {
      const res = await apiFetch(`/api/orgs/${orgId}/pa-deploy`, {
        method: 'POST',
        body: JSON.stringify({
          environmentId: paEnvId,
          flowName: selectedComponent.name,
          flowJson: convertedCode,
        }),
      });
      setPaResult(res);
    } catch (e: any) {
      setPaResult({ ok: false, error: e.message || 'Deploy failed' });
    } finally {
      setPaDeploying(false);
    }
  };

  // ─── D365 Code Deploy (Apex / LWC / Aura / Trigger) ───

  const handleOpenD365Deploy = () => {
    setD365DeployResult(null);
    setD365DeployOpen(true);
  };

  const handleD365Deploy = async () => {
    if (!convertedCode || !selectedComponent) return;
    setD365Deploying(true);
    setD365DeployResult(null);
    setDeployLogs([]);
    const ts = () => new Date().toLocaleTimeString();
    const addLog = (line: string) => setDeployLogs(prev => [...prev, `[${ts()}] ${line}`]);
    addLog(`Starting deployment for: ${selectedComponent.name}`);
    addLog(`Component type: ${selectedComponent.type}`);
    if (selectedComponent.type === 'apex_class' || selectedComponent.type === 'trigger') {
      addLog('Sending to AI service for C# compilation...');
      addLog('This may take 1–3 minutes (dotnet build + D365 plugin registration)');
    } else {
      addLog('Authenticating with Dynamics 365...');
    }
    try {
      const res = await apiFetch(`/api/orgs/${orgId}/deploy-code`, {
        method: 'POST',
        body: JSON.stringify({
          componentName: selectedComponent.name,
          componentType: selectedComponent.type,
          convertedCode: editMode ? editedCode : convertedCode,
          conversionId: savedId || undefined,
          sourceCode: selectedComponent.code || '',
        }),
      });
      // Replace with actual log text if available, otherwise show summary
      if (res.logText) {
        setDeployLogs(res.logText.split('\n').filter((l: string) => l.trim()));
      } else if (res.success) {
        addLog('✓ Deployment completed successfully.');
        if (res.resourceId || res.assemblyId) addLog(`Resource ID: ${res.resourceId || res.assemblyId}`);
      } else if (res.errors?.length) {
        for (const err of res.errors) addLog(`✗ ${err}`);
      } else if (res.error) {
        addLog(`✗ ${res.error}`);
      } else if (res.isManual) {
        addLog('⚠ AI service unavailable — manual deployment required.');
      }
      setD365DeployResult(res);
    } catch (e: any) {
      const msg = e.message || 'Deploy failed';
      addLog(`✗ Error: ${msg}`);
      setD365DeployResult({ success: false, error: msg });
    } finally {
      setD365Deploying(false);
      // Silently refresh deploy history so new entry appears immediately
      handleLoadDeployHistory().catch(() => {});
    }
  };

  // ─── Rulebook Editor ───

  const handleOpenRulebook = async () => {
    const type = selectedComponent?.type || 'apex_class';
    setRulebookType(type);
    setRulebookData(null);
    setRulebookOpen(true);
    try {
      const res = await apiFetch(`/api/orgs/${orgId}/rulebooks`);
      const rb = (res.rulebooks || []).find((r: any) => r.component_type === type);
      if (rb) setRulebookData({ title: rb.title, system_prompt: rb.system_prompt, rules: rb.rules });
    } catch {
      // ignore
    }
  };

  const handleSaveRulebook = async () => {
    if (!rulebookData) return;
    setRulebookSaving(true);
    try {
      await apiFetch(`/api/orgs/${orgId}/rulebooks/${rulebookType}`, {
        method: 'PUT',
        body: JSON.stringify(rulebookData),
      });
      setRulebookOpen(false);
    } catch (e: any) {
      alert(`Save failed: ${e.message}`);
    } finally {
      setRulebookSaving(false);
    }
  };

  // ─── Mermaid Chart ───

  const sanitizeMmd = (s: string) => (s || '').replace(/["#<>{}[\]|]/g, ' ').replace(/\s+/g, ' ').trim().substring(0, 35);

  const buildMermaidChart = (def: any): string => {
    if (!def) return 'flowchart TD\n    A(["No flow definition"])';
    const lines: string[] = ['flowchart TD'];
    const nodeMap: Record<string, string> = {};
    let nc = 0;
    const nid = (name: string) => { if (!nodeMap[name]) nodeMap[name] = `N${nc++}`; return nodeMap[name]; };

    // Start node
    const start = def.start || {};
    const startLabel = start.object ? `Start ${start.object}` : 'Start';
    lines.push(`    START(["🚀 ${sanitizeMmd(startLabel)}"])`);

    // Collect all elements by type
    const allEls: Record<string, any> = {};
    const typeConf = [
      { key: 'decisions',     shape: 'diamond',  icon: '🔀' },
      { key: 'recordLookups', shape: 'rect',     icon: '🔍' },
      { key: 'recordCreates', shape: 'rect',     icon: '➕' },
      { key: 'recordUpdates', shape: 'rect',     icon: '✏️' },
      { key: 'recordDeletes', shape: 'rect',     icon: '🗑️' },
      { key: 'assignments',   shape: 'rect',     icon: '📋' },
      { key: 'actionCalls',   shape: 'rounded',  icon: '⚡' },
      { key: 'screens',       shape: 'rounded',  icon: '🖥️' },
      { key: 'subflows',      shape: 'rounded',  icon: '🔄' },
      { key: 'loops',         shape: 'hex',      icon: '🔁' },
    ];

    for (const { key, shape, icon } of typeConf) {
      for (const el of (def[key] || [])) {
        if (!el.name) continue;
        allEls[el.name] = { ...el, _key: key };
        const id = nid(el.name);
        const label = sanitizeMmd(`${icon} ${el.label || el.name}`);
        if (shape === 'diamond') lines.push(`    ${id}{"${label}"}`);
        else if (shape === 'hex') lines.push(`    ${id}{{"${label}"}}`);
        else if (shape === 'rounded') lines.push(`    ${id}("${label}")`);
        else lines.push(`    ${id}["${label}"]`);
      }
    }

    lines.push('    END(["🏁 End"])');

    // Edge from start
    const s0 = start.connector?.targetReference;
    lines.push(`    START --> ${s0 && allEls[s0] ? nid(s0) : 'END'}`);

    // Edges between elements (follow actual flow connectors)
    for (const [name, el] of Object.entries(allEls)) {
      const id = nid(name);
      if (el._key === 'decisions') {
        for (const rule of (el.rules || [])) {
          const t = rule.connector?.targetReference;
          if (!t) continue;
          const lbl = sanitizeMmd(rule.label || rule.name || '');
          lines.push(`    ${id} -->|"${lbl}"| ${allEls[t] ? nid(t) : 'END'}`);
        }
        const dt = el.defaultConnector?.targetReference;
        if (dt) {
          const dlbl = sanitizeMmd(el.defaultConnectorLabel || 'Default');
          lines.push(`    ${id} -->|"${dlbl}"| ${allEls[dt] ? nid(dt) : 'END'}`);
        }
      } else if (el._key === 'loops') {
        const nv = el.nextValueConnector?.targetReference;
        const nm = el.noMoreValuesConnector?.targetReference;
        if (nv) lines.push(`    ${id} -->|"Each item"| ${allEls[nv] ? nid(nv) : 'END'}`);
        if (nm) lines.push(`    ${id} -->|"No more"| ${allEls[nm] ? nid(nm) : 'END'}`);
      } else {
        const t = el.connector?.targetReference;
        lines.push(`    ${id} --> ${t && allEls[t] ? nid(t) : 'END'}`);
      }
    }

    // Class styles
    lines.push('');
    lines.push('    classDef decision fill:#f59e0b,stroke:#d97706,color:#1c1917,font-weight:bold');
    lines.push('    classDef record   fill:#3b82f6,stroke:#2563eb,color:#fff');
    lines.push('    classDef action   fill:#8b5cf6,stroke:#7c3aed,color:#fff');
    lines.push('    classDef loop     fill:#ec4899,stroke:#db2777,color:#fff');
    lines.push('    classDef terminal fill:#10b981,stroke:#059669,color:#fff,font-weight:bold');

    const decIds  = (def.decisions || []).filter((e: any) => e.name).map((e: any) => nid(e.name));
    const recIds  = [...(def.recordLookups || []), ...(def.recordCreates || []), ...(def.recordUpdates || []), ...(def.recordDeletes || []), ...(def.assignments || [])].filter((e: any) => e.name).map((e: any) => nid(e.name));
    const actIds  = [...(def.actionCalls || []), ...(def.subflows || []), ...(def.screens || [])].filter((e: any) => e.name).map((e: any) => nid(e.name));
    const loopIds = (def.loops || []).filter((e: any) => e.name).map((e: any) => nid(e.name));

    if (decIds.length)  lines.push(`    class ${decIds.join(',')} decision`);
    if (recIds.length)  lines.push(`    class ${recIds.join(',')} record`);
    if (actIds.length)  lines.push(`    class ${actIds.join(',')} action`);
    if (loopIds.length) lines.push(`    class ${loopIds.join(',')} loop`);
    lines.push('    class START,END terminal');

    return lines.join('\n');
  };

  // ─── Schema Mode Logic ───

  const filteredObjects = schemaObjects.filter((obj) => {
    if (!objectSearch) return true;
    const q = objectSearch.toLowerCase();
    return (obj.name || '').toLowerCase().includes(q) || (obj.label || '').toLowerCase().includes(q);
  });

  const standardObjectCount = schemaObjects.filter((o) => !o.custom).length;
  const customObjectCount = schemaObjects.filter((o) => o.custom).length;

  // ─── Field Deployability & Selection Helpers ───

  const isFieldDeployable = useCallback((field: SchemaField): boolean => {
    const mapping = getD365FieldTypeMapping(field.type, fieldTypeMappings);
    return DEPLOYABLE_D365_TYPES.has(mapping.targetType);
  }, [fieldTypeMappings]);

  const getEffectiveAttrName = useCallback((field: SchemaField): string => {
    if (fieldNameOverrides[field.name]) return fieldNameOverrides[field.name];
    return field.custom
      ? `new_${(field.name || '').replace(/__c$/, '').toLowerCase()}`
      : (field.name || '').toLowerCase();
  }, [fieldNameOverrides]);

  const displayFields = selectedObject
    ? (showOnlyDeployable
        ? selectedObject.fields.filter(isFieldDeployable)
        : selectedObject.fields)
    : [];

  const deployableCount = selectedObject?.fields.filter(isFieldDeployable).length || 0;
  const selectedCount = selectedFields.size;

  // Auto-select deployable fields only when a different object is chosen
  useEffect(() => {
    if (!selectedObject) {
      setSelectedFields(new Set());
      setFieldNameOverrides({});
      lastAutoSelectedObject.current = null;
      return;
    }
    // Skip if the same object is already selected (prevents reset on dialog open/close)
    if (lastAutoSelectedObject.current === selectedObject.name) return;
    lastAutoSelectedObject.current = selectedObject.name;

    const deployable = new Set(
      selectedObject.fields.filter((f) => {
        const mapping = getD365FieldTypeMapping(f.type, fieldTypeMappings);
        return DEPLOYABLE_D365_TYPES.has(mapping.targetType);
      }).map((f) => f.name)
    );
    setSelectedFields(deployable);
    setFieldNameOverrides({});
    setShowOnlyDeployable(false);
  }, [selectedObject, fieldTypeMappings]);

  const toggleField = (fieldName: string) => {
    setSelectedFields((prev) => {
      const next = new Set(prev);
      next.has(fieldName) ? next.delete(fieldName) : next.add(fieldName);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedFields(new Set(displayFields.map((f) => f.name)));
  };

  const selectNone = () => {
    setSelectedFields(new Set());
  };

  const handleAttrNameChange = (fieldName: string, value: string) => {
    setFieldNameOverrides((prev) => ({ ...prev, [fieldName]: value }));
  };

  // ─── Deploy ───

  const handleDeploy = async () => {
    if (!selectedObject || selectedFields.size === 0) return;
    setDeployDialogOpen(true);
    setDeploying(true);
    setDeployResult(null);

    const mapping = getD365ObjectMapping(selectedObject.name, objectMappings);
    const fields = selectedObject.fields
      .filter((f) => selectedFields.has(f.name))
      .map((f) => ({
        salesforceName: f.name,
        salesforceType: f.type,
        targetAttribute: getEffectiveAttrName(f),
        targetType: getD365FieldTypeMapping(f.type, fieldTypeMappings).targetType,
        required: f.required,
        length: f.length,
      }));

    try {
      const result = await apiFetch(`/api/dynamics/deploy-schema`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orgId,
          entityLogicalName: mapping.entity,
          entityDisplayName: selectedObject.label,
          entitySchemaName: mapping.entity.charAt(0).toUpperCase() + mapping.entity.slice(1),
          isCustomEntity: mapping.isCustom,
          fields,
        }),
      });
      setDeployResult(result);
    } catch (error: any) {
      setDeployResult({
        success: false,
        entityCreated: false,
        fieldsCreated: 0,
        fieldsErrored: fields.length,
        errors: [error.message || 'Deployment failed'],
        details: [],
      });
    } finally {
      setDeploying(false);
    }
  };

  // ─── Add to Plan ───

  const openAddToPlan = async (planMode: 'schema' | 'code') => {
    setPlanDialogMode(planMode);
    setPlanDialogOpen(true);
    setSelectedPlanId('');
    setNewPlanName('');
    setNewPlanDesc('');
    setCreatingNewPlan(false);
    // Fetch existing draft plans
    try {
      const data = await apiFetch(`/api/orgs/${orgId}/plans`);
      const drafts = (data.plans || []).filter((p: any) => p.status === 'draft');
      setExistingPlans(drafts);
      // Auto-select plan from URL param if present
      if (urlPlanId && drafts.some((p: any) => p.id === urlPlanId)) {
        setSelectedPlanId(urlPlanId);
      }
    } catch {
      setExistingPlans([]);
    }
  };

  const handleAddToPlan = async () => {
    setAddingToPlan(true);
    try {
      let targetPlanId = selectedPlanId;

      // Create new plan if needed
      if (creatingNewPlan || !targetPlanId) {
        if (!newPlanName.trim()) {
          alert('Please enter a plan name');
          setAddingToPlan(false);
          return;
        }
        const planData = await apiFetch(`/api/orgs/${orgId}/plans`, {
          method: 'POST',
          body: JSON.stringify({ name: newPlanName.trim(), description: newPlanDesc.trim() || undefined }),
        });
        targetPlanId = planData.plan.id;
      }

      // Build the item config based on mode
      let itemPayload: any;

      if (planDialogMode === 'schema' && selectedObject) {
        const mapping = getD365ObjectMapping(selectedObject.name, objectMappings);
        const fields = selectedObject.fields
          .filter((f) => selectedFields.has(f.name))
          .map((f) => ({
            sfFieldName: f.name,
            salesforceType: f.type,
            logicalName: getEffectiveAttrName(f),
            d365Type: getD365FieldTypeMapping(f.type, fieldTypeMappings).targetType,
            required: f.required,
            length: f.length,
          }));

        itemPayload = {
          item_type: 'schema',
          item_name: selectedObject.name,
          config: {
            entityLogicalName: mapping.entity,
            entityDisplayName: selectedObject.label,
            entitySchemaName: mapping.entity.charAt(0).toUpperCase() + mapping.entity.slice(1),
            isCustomEntity: mapping.isCustom,
            fields,
          },
        };
      } else if (planDialogMode === 'code' && selectedComponent && convertedCode) {
        itemPayload = {
          item_type: 'code',
          item_name: selectedComponent.name,
          config: {
            componentName: selectedComponent.name,
            componentType: selectedComponent.type,
            sourceCode: selectedComponent.code?.substring(0, 5000),
            convertedCode: convertedCode.substring(0, 10000),
            targetLanguage: targetCrm.language,
          },
        };
      } else {
        alert('Nothing to add. Select fields or convert code first.');
        setAddingToPlan(false);
        return;
      }

      await apiFetch(`/api/orgs/${orgId}/plans/${targetPlanId}/items`, {
        method: 'POST',
        body: JSON.stringify(itemPayload),
      });

      setPlanDialogOpen(false);

      // If opened from plan detail page, redirect back
      if (urlPlanId && targetPlanId === urlPlanId) {
        router.push(`/orgs/${orgId}/deployments/${urlPlanId}`);
      } else {
        alert(`Added to deployment plan successfully!`);
      }
    } catch (err: any) {
      console.error('Add to plan error:', err);
      const msg = err.message || 'Failed to add to plan';
      alert(`Error: ${msg}`);
    } finally {
      setAddingToPlan(false);
    }
  };

  // ─── Render ───

  if (loadingMetadata) {
    return (
      <div className="flex flex-col items-center justify-center h-full">
        <OrbitLoader size="md" text="Loading metadata..." />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Plan context banner */}
      {urlPlanId && (
        <div className="shrink-0 bg-blue-500/10 border-b border-blue-500/20 px-4 py-2 flex items-center justify-between">
          <p className="text-xs text-blue-600 dark:text-blue-400">
            <span className="font-medium">Adding to deployment plan</span> — Select items below, then use "Add to Plan" to add them
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 text-xs text-blue-600 dark:text-blue-400 hover:text-blue-700"
            onClick={() => router.push(`/orgs/${orgId}/deployments/${urlPlanId}`)}
          >
            <ArrowLeft className="mr-1 h-3 w-3" /> Back to Plan
          </Button>
        </div>
      )}
      {/* LLM not configured banner */}
      {!connectionsLoading && !hasLLM && (
        <div className="shrink-0 border-b border-amber-300 bg-amber-50/50 dark:bg-amber-900/10 px-4 py-2 flex items-center gap-2">
          <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
          <p className="text-xs text-amber-700 dark:text-amber-400">
            Code Converter requires an LLM.{' '}
            <Link href="/llm" className="font-semibold underline">Connect an LLM</Link> in the sidebar to convert code.
          </p>
        </div>
      )}

      {/* ─── Top Toolbar ─── */}
      <div className="converter-toolbar shrink-0">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5">
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 rounded-lg min-h-[44px] min-w-[44px] sm:h-8 sm:w-8 sm:min-h-0 sm:min-w-0" asChild>
            <Link href={`/orgs/${orgId}`}>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3 flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center">
                {mode === 'code' ? <Code2 className="h-4 w-4 text-primary" /> : <Database className="h-4 w-4 text-primary" />}
              </div>
              <div>
                <h1 className="text-sm font-semibold leading-tight">
                  {mode === 'code' ? 'Code Converter' : 'Schema Mapping'}
                </h1>
                {orgInfo && (
                  <p className="text-[11px] text-muted-foreground leading-tight">{orgInfo.orgName}</p>
                )}
              </div>
            </div>

            {/* Code/Schema Toggle */}
            <div className="flex items-center bg-muted rounded-lg p-0.5 ml-3">
              <button
                onClick={() => setMode('code')}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all',
                  mode === 'code'
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Code2 className="h-3.5 w-3.5" />
                Code
              </button>
              <button
                onClick={() => setMode('schema')}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all',
                  mode === 'schema'
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Database className="h-3.5 w-3.5" />
                Schema
              </button>
              <Link
                href={`/orgs/${orgId}/deployments`}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all text-muted-foreground hover:text-foreground"
              >
                <Rocket className="h-3.5 w-3.5" />
                Deployment Plans
              </Link>
            </div>

            {/* Source → Target Flow Indicator (code mode only) */}
            {mode === 'code' && (
              <div className="hidden md:flex items-center gap-2 ml-4 px-3 py-1.5 rounded-full bg-muted/50 border border-border/50">
                <div className="flex items-center gap-1.5">
                  <Cloud className="h-3.5 w-3.5 text-blue-500" />
                  <span className="text-xs font-medium">Salesforce Apex</span>
                </div>
                <ArrowRight className="h-3 w-3 text-muted-foreground" />
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                  <span className="text-xs font-medium">{targetCrm.label} {targetCrm.language}</span>
                </div>
              </div>
            )}
          </div>

          {/* Rulebook editor (code mode) */}
          {mode === 'code' && (
            <Button variant="ghost" size="sm" className="shrink-0 gap-1.5 text-xs text-muted-foreground" onClick={handleOpenRulebook}>
              <FileCode className="h-3.5 w-3.5" /> Rulebook
            </Button>
          )}

          {/* Convert Action (code mode) */}
          {mode === 'code' && (
            <Button
              onClick={handleConvert}
              disabled={!selectedComponent || converting}
              size="sm"
              className="shrink-0 gap-2 converter-btn-convert"
            >
              {converting ? (
                <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Converting...</>
              ) : (
                <><Zap className="h-3.5 w-3.5" /> Convert</>
              )}
            </Button>
          )}
        </div>
      </div>

      {/* ─── Main Content: Split Panels ─── */}
      <div className="flex-1 flex min-h-0 overflow-hidden">

        {mode === 'code' ? (
          <>
            {/* ═══════════════════ CODE MODE ═══════════════════ */}

            {/* LEFT: Source Panel */}
            <div className={cn('flex flex-col border-r transition-all duration-200', sourceCollapsed ? 'w-9 shrink-0' : 'converter-panel-width')}>
              <div className="flex items-center justify-between px-2 py-1.5 bg-muted/40 border-b shrink-0">
                {!sourceCollapsed && (
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="h-2 w-2 rounded-full bg-blue-500 shrink-0" />
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground truncate">Source</span>
                  </div>
                )}
                {!sourceCollapsed && <span className="text-[11px] text-muted-foreground shrink-0">{components.length}</span>}
                <button
                  onClick={() => setSourceCollapsed(!sourceCollapsed)}
                  className={cn('flex items-center justify-center h-6 w-6 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors shrink-0', sourceCollapsed && 'mx-auto')}
                  title={sourceCollapsed ? 'Expand source panel' : 'Collapse source panel'}
                >
                  {sourceCollapsed ? <PanelLeftOpen className="h-3.5 w-3.5" /> : <PanelLeftClose className="h-3.5 w-3.5" />}
                </button>
              </div>

              {/* Search + Filters */}
              <div className={cn('px-3 py-2.5 border-b bg-card/50 space-y-2 shrink-0', sourceCollapsed && 'hidden')}>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input placeholder="Search components..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="h-8 pl-8 text-xs bg-background" />
                </div>
                <div className="flex gap-1 flex-wrap">
                  <button onClick={() => setSelectedType('all')} className={cn('converter-filter-pill', selectedType === 'all' && 'converter-filter-pill-active')}>
                    All <span className="converter-filter-count">{components.length}</span>
                  </button>
                  {(Object.keys(TYPE_LABELS) as ComponentType[]).map((type) =>
                    typeCounts[type] ? (
                      <button key={type} onClick={() => setSelectedType(type)} className={cn('converter-filter-pill', selectedType === type && 'converter-filter-pill-active')}>
                        <span className={cn('h-1.5 w-1.5 rounded-full', TYPE_COLORS[type].dot)} />
                        {TYPE_LABELS[type]}
                        <span className="converter-filter-count">{typeCounts[type]}</span>
                      </button>
                    ) : null
                  )}
                </div>
              </div>

              {/* Component List + Code Split */}
              <div className={cn('flex-1 flex min-h-0', sourceCollapsed && 'hidden')}>
                <div className="w-60 border-r overflow-auto shrink-0 converter-sidebar">
                  {filteredComponents.length === 0 ? (
                    <div className="p-6 text-center">
                      <div className="h-12 w-12 rounded-xl bg-muted flex items-center justify-center mx-auto mb-3">
                        <FileCode className="h-6 w-6 text-muted-foreground" />
                      </div>
                      <p className="text-xs text-muted-foreground font-medium">
                        {components.length === 0 ? 'No metadata extracted yet' : 'No matching components'}
                      </p>
                    </div>
                  ) : (
                    filteredComponents.map((comp) => {
                      const isSelected = selectedComponent?.id === comp.id && selectedComponent?.type === comp.type;
                      const colors = TYPE_COLORS[comp.type];
                      return (
                        <button
                          key={`${comp.type}-${comp.id}`}
                          onClick={() => handleSelectComponent(comp)}
                          className={cn('converter-component-item group', isSelected && 'converter-component-item-active')}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={cn('shrink-0 inline-flex items-center justify-center h-5 px-1.5 rounded text-[10px] font-bold border', colors.bg, colors.text, colors.border)}>
                              {TYPE_ICONS[comp.type]}
                            </span>
                            <span className="text-xs font-medium truncate">{comp.name || comp.label || comp.id}</span>
                          </div>
                          <ChevronRight className={cn('h-3 w-3 shrink-0 text-muted-foreground/40 transition-all group-hover:text-muted-foreground group-hover:translate-x-0.5', isSelected && 'text-primary')} />
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Source Code View */}
                <div className="flex-1 min-w-0 flex flex-col">
                  {selectedComponent ? (
                    selectedComponent.type === 'flow' ? (
                      // ─── Flow: tab-based source view ───
                      <>
                        <div className="flex items-center gap-2 px-3 py-1.5 border-b bg-[#1e1e1e] shrink-0 flex-wrap">
                          <FileCode className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                          <span className="text-xs text-[#d4d4d4]/80 font-mono truncate">{selectedComponent.name}</span>
                          {selectedComponent.status && (
                            <Badge variant="outline" className={cn('h-4 text-[9px] px-1 border-[#424242] bg-transparent ml-auto shrink-0',
                              selectedComponent.status === 'Active' ? 'text-emerald-400' : 'text-[#888]')}>
                              {selectedComponent.status}
                            </Badge>
                          )}
                          <div className="flex items-center bg-[#2d2d2d] rounded p-0.5 ml-1 shrink-0">
                            {([
                              { id: 'raw',    label: 'Raw',    icon: <Code2 className="h-2.5 w-2.5" /> },
                              { id: 'visual', label: 'Visual', icon: <Eye className="h-2.5 w-2.5" /> },
                              { id: 'chart',  label: 'Chart',  icon: <Layers className="h-2.5 w-2.5" /> },
                              { id: 'xml',    label: 'XML',    icon: <FileCode className="h-2.5 w-2.5" /> },
                            ] as const).map((tab) => (
                              <button key={tab.id} onClick={() => setFlowTab(tab.id as any)}
                                className={cn('flex items-center gap-0.5 px-2 py-0.5 rounded text-[10px] font-medium transition-all',
                                  flowTab === tab.id
                                    ? 'bg-[#1e1e1e] text-white shadow-sm'
                                    : 'text-[#888] hover:text-[#ccc]')}>
                                {tab.icon} {tab.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Flow tab content */}
                        {flowTab === 'raw' ? (
                          <div className="flex-1" style={{ position: 'relative' }}>
                            <div style={{ position: 'absolute', inset: 0, overflow: 'auto', background: '#1e1e1e', fontFamily: "'Cascadia Code','Fira Code','JetBrains Mono',Consolas,monospace", fontSize: '13px', lineHeight: '1.6', color: '#d4d4d4' }}>
                              <table style={{ borderCollapse: 'collapse', minWidth: '100%' }}>
                                <tbody>
                                  {(selectedComponent.code || '// No source code available').split('\n').map((line, i) => (
                                    <tr key={i}>
                                      <td style={{ width: '52px', padding: '0 12px 0 16px', textAlign: 'right', color: '#555', userSelect: 'none', fontSize: '12px', borderRight: '1px solid #2d2d2d', verticalAlign: 'top', whiteSpace: 'nowrap', position: 'sticky', left: 0, background: '#1e1e1e' }}>{i + 1}</td>
                                      <td style={{ paddingLeft: '16px', whiteSpace: 'pre', verticalAlign: 'top' }}>{line || '\u00a0'}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        ) : flowTab === 'visual' ? (
                          <div className="flex-1 overflow-auto bg-card p-3">
                            {selectedComponent.flowDef ? (
                              <div className="space-y-2 text-xs">
                                {/* Flow header card */}
                                <div className="rounded-lg border border-border/60 bg-muted/30 px-3 py-2 flex flex-wrap gap-2 items-center">
                                  <span className="font-semibold text-sm">{selectedComponent.label || selectedComponent.name}</span>
                                  {selectedComponent.status && (
                                    <Badge variant={selectedComponent.status === 'Active' ? 'default' : 'secondary'} className="h-4 text-[9px] px-1.5">
                                      {selectedComponent.status}
                                    </Badge>
                                  )}
                                </div>
                                {[
                                  { key: 'decisions',     label: 'Decisions',      color: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
                                  { key: 'recordLookups', label: 'Record Lookups', color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
                                  { key: 'recordCreates', label: 'Record Creates', color: 'bg-blue-500/10 text-blue-700 dark:text-blue-300' },
                                  { key: 'recordUpdates', label: 'Record Updates', color: 'bg-amber-500/10 text-amber-700 dark:text-amber-300' },
                                  { key: 'recordDeletes', label: 'Record Deletes', color: 'bg-red-500/10 text-red-700 dark:text-red-300' },
                                  { key: 'assignments',   label: 'Assignments',    color: 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300' },
                                  { key: 'actionCalls',   label: 'Action Calls',   color: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300' },
                                  { key: 'screens',       label: 'Screens',        color: 'bg-orange-500/10 text-orange-700 dark:text-orange-300' },
                                  { key: 'subflows',      label: 'Subflows',       color: 'bg-pink-500/10 text-pink-700 dark:text-pink-300' },
                                  { key: 'loops',         label: 'Loops',          color: 'bg-teal-500/10 text-teal-700 dark:text-teal-300' },
                                  { key: 'variables',     label: 'Variables',      color: 'bg-gray-500/10 text-gray-700 dark:text-gray-300' },
                                ].filter(({ key }) => (selectedComponent.flowDef as any)[key]?.length > 0).map(({ key, label, color }) => (
                                  <div key={key} className="rounded-lg border border-border/60 overflow-hidden">
                                    <div className={cn('px-3 py-1.5 font-semibold text-[11px] uppercase tracking-wider flex items-center justify-between', color)}>
                                      <span>{label}</span>
                                      <Badge variant="outline" className="h-4 text-[9px] px-1">{(selectedComponent.flowDef as any)[key].length}</Badge>
                                    </div>
                                    <div className="divide-y divide-border/30">
                                      {((selectedComponent.flowDef as any)[key] as any[]).map((item: any, i: number) => (
                                        <div key={i} className="px-3 py-1.5 hover:bg-muted/20">
                                          <p className="font-medium text-[11px]">{item.label || item.name || `Item ${i + 1}`}</p>
                                          {item.description && <p className="text-[10px] text-muted-foreground mt-0.5">{item.description}</p>}
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                                {Object.values(selectedComponent.flowDef).every((v: any) => !Array.isArray(v) || v.length === 0) && (
                                  <p className="text-sm text-muted-foreground text-center py-8">No flow elements in definition</p>
                                )}
                              </div>
                            ) : (
                              <p className="text-sm text-muted-foreground text-center py-8">Flow definition not available. Re-extract metadata.</p>
                            )}
                          </div>
                        ) : flowTab === 'chart' ? (
                          <div
                            ref={chartContainerRef}
                            className="flex-1 overflow-hidden bg-[#1a1a2e] relative select-none"
                            style={{ cursor: chartDragRef.current.dragging ? 'grabbing' : 'grab' }}
                            onMouseDown={(e) => {
                              if (e.button !== 0) return;
                              chartDragRef.current = { dragging: true, startX: e.clientX, startY: e.clientY, panX: chartPan.x, panY: chartPan.y };
                            }}
                            onMouseMove={(e) => {
                              if (!chartDragRef.current.dragging) return;
                              setChartPan({
                                x: chartDragRef.current.panX + (e.clientX - chartDragRef.current.startX),
                                y: chartDragRef.current.panY + (e.clientY - chartDragRef.current.startY),
                              });
                            }}
                            onMouseUp={() => { chartDragRef.current.dragging = false; }}
                            onMouseLeave={() => { chartDragRef.current.dragging = false; }}
                            onWheel={(e) => {
                              e.preventDefault();
                              setChartZoom((z) => Math.min(2, Math.max(0.2, z - e.deltaY * 0.001)));
                            }}
                          >
                            {selectedComponent.flowDef ? (
                              <>
                                {/* Controls */}
                                <div className="absolute top-2 right-2 z-10 flex items-center gap-1 bg-black/50 backdrop-blur-sm border border-white/10 rounded-lg px-2 py-1">
                                  <button onClick={() => setChartZoom((z) => Math.min(z + 0.15, 2))} className="text-white/70 hover:text-white text-xs px-1.5 py-0.5">+</button>
                                  <span className="text-white/50 text-[10px] w-8 text-center">{Math.round(chartZoom * 100)}%</span>
                                  <button onClick={() => setChartZoom((z) => Math.max(z - 0.15, 0.2))} className="text-white/70 hover:text-white text-xs px-1.5 py-0.5">−</button>
                                  <div className="w-px h-3 bg-white/20 mx-0.5" />
                                  <button onClick={() => { setChartZoom(0.65); setChartPan({ x: 0, y: 0 }); }} className="text-white/50 hover:text-white text-[10px] px-1.5 py-0.5" title="Reset">↺</button>
                                </div>
                                <p className="absolute bottom-2 left-1/2 -translate-x-1/2 text-white/20 text-[10px] pointer-events-none z-10">Drag to pan · Scroll to zoom</p>
                                {mermaidSvg ? (
                                  <div
                                    style={{
                                      position: 'absolute',
                                      top: '50%',
                                      left: '50%',
                                      transform: `translate(-50%, -50%) translate(${chartPan.x}px, ${chartPan.y}px) scale(${chartZoom})`,
                                      transformOrigin: 'center center',
                                    }}
                                    dangerouslySetInnerHTML={{ __html: mermaidSvg }}
                                  />
                                ) : (
                                  <div className="flex items-center justify-center h-full">
                                    <div className="text-center">
                                      <Loader2 className="h-8 w-8 animate-spin text-indigo-400 mx-auto mb-3" />
                                      <p className="text-sm text-white/60">Rendering flowchart...</p>
                                    </div>
                                  </div>
                                )}
                              </>
                            ) : (
                              <div className="flex items-center justify-center h-full">
                                <div className="text-center px-8">
                                  <Layers className="h-10 w-10 text-white/20 mx-auto mb-3" />
                                  <p className="text-sm text-white/50 font-medium">No flow definition available</p>
                                  <p className="text-xs text-white/30 mt-1">Re-extract metadata to fetch the full flow structure</p>
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          // XML tab
                          <div className="flex-1 overflow-auto bg-[#1e1e1e]">
                            <pre className="code-block p-4 text-[11px] text-[#d4d4d4] whitespace-pre-wrap overflow-auto">
                              {selectedComponent.flowDef
                                ? JSON.stringify(selectedComponent.flowDef, null, 2)
                                : '// No flow definition available'}
                            </pre>
                          </div>
                        )}
                      </>
                    ) : (
                      // ─── Non-flow: plain source code ───
                      <>
                        <div className="flex items-center gap-2 px-3 py-1.5 border-b bg-[#1e1e1e] shrink-0">
                          <FileCode className="h-3.5 w-3.5 text-blue-400" />
                          <span className="text-xs text-[#d4d4d4]/80 font-mono">
                            {selectedComponent.name}
                            {selectedComponent.type === 'apex_class' ? '.cls' : selectedComponent.type === 'trigger' ? '.trigger' : selectedComponent.type === 'lwc' ? '.js' : selectedComponent.type === 'aura' ? '.cmp' : ''}
                          </span>
                          {selectedComponent.apiVersion && (
                            <Badge variant="outline" className="h-4 text-[9px] px-1 border-[#424242] text-[#888] bg-transparent ml-auto">v{selectedComponent.apiVersion}</Badge>
                          )}
                        </div>
                        <div className="flex-1" style={{ position: 'relative' }}>
                          <div style={{ position: 'absolute', inset: 0, overflow: 'auto', background: '#1e1e1e', fontFamily: "'Cascadia Code','Fira Code','JetBrains Mono',Consolas,monospace", fontSize: '13px', lineHeight: '1.6', color: '#d4d4d4' }}>
                            <table style={{ borderCollapse: 'collapse', minWidth: '100%' }}>
                              <tbody>
                                {(selectedComponent.code || '// No source code available').split('\n').map((line, i) => (
                                  <tr key={i}>
                                    <td style={{ width: '52px', padding: '0 12px 0 16px', textAlign: 'right', color: '#555', userSelect: 'none', fontSize: '12px', borderRight: '1px solid #2d2d2d', verticalAlign: 'top', whiteSpace: 'nowrap', position: 'sticky', left: 0, background: '#1e1e1e' }}>{i + 1}</td>
                                    <td style={{ paddingLeft: '16px', whiteSpace: 'pre', verticalAlign: 'top' }}>{line || '\u00a0'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </>
                    )
                  ) : (
                    <div className="flex-1 flex items-center justify-center bg-[#1e1e1e]">
                      <div className="text-center px-8">
                        <div className="h-16 w-16 rounded-2xl bg-[#2d2d2d] flex items-center justify-center mx-auto mb-4">
                          <FileCode className="h-8 w-8 text-[#555]" />
                        </div>
                        <p className="text-sm text-[#888] font-medium">Select a component</p>
                        <p className="text-xs text-[#555] mt-1.5">Choose from the sidebar to view its source code</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT: Target Panel */}
            <div className="flex-1 flex flex-col min-w-0">
              <div className="flex items-center justify-between px-3 py-1.5 bg-muted/40 border-b shrink-0 gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <div className="h-2 w-2 rounded-full bg-emerald-500" />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Target</span>
                  <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-mono">{targetInfo?.language || targetCrm.language}</Badge>
                  {selectedComponent?.type === 'flow' && (
                    <Badge variant="outline" className="h-4 text-[10px] px-1.5 text-emerald-600 border-emerald-500/30">Power Automate</Badge>
                  )}
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  {convertedCode && (
                    <>
                      <Button variant="ghost" size="sm" className="h-6 text-[11px] gap-1 px-2 hover:bg-accent"
                        onClick={() => { if (!editMode) setEditedCode(convertedCode); setEditMode(!editMode); setValidateResult(null); }}>
                        <Edit2 className="h-3 w-3" /> {editMode ? 'Cancel' : 'Edit'}
                      </Button>
                      {editMode && (
                        <Button variant="ghost" size="sm" className="h-6 text-[11px] gap-1 px-2 hover:bg-accent text-emerald-600 hover:text-emerald-700" onClick={handleSaveEdited} disabled={saving}>
                          {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />} Save Edit
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" className="h-6 text-[11px] gap-1 px-2 hover:bg-accent text-violet-500 hover:text-violet-600"
                        onClick={handleValidate} disabled={validating}>
                        {validating ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3" />} Validate
                      </Button>
                      <Button variant="ghost" size="sm" className="h-6 text-[11px] gap-1 px-2 hover:bg-accent text-primary hover:text-primary/80"
                        onClick={handleSave} disabled={saving || !!savedId}>
                        {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                        {savedId ? 'Saved ✓' : 'Save'}
                      </Button>
                      <Button variant="ghost" size="sm" className="h-6 text-[11px] gap-1 px-2 hover:bg-accent" onClick={handleCopy}>
                        {copied ? (<><Check className="h-3 w-3 text-emerald-500" /> Copied!</>) : (<><Copy className="h-3 w-3" /> Copy</>)}
                      </Button>
                      {conversionNotes.length > 0 && (
                        <Button variant="ghost" size="sm" className="h-6 text-[11px] gap-1 px-2 hover:bg-accent text-amber-600 hover:text-amber-700"
                          onClick={() => setShowNotesModal(true)}>
                          <StickyNote className="h-3 w-3" /> Notes ({conversionNotes.length})
                        </Button>
                      )}
                      {selectedComponent?.type === 'flow' ? (
                        <Button variant="ghost" size="sm" className="h-6 text-[11px] gap-1 px-2 hover:bg-accent text-indigo-500 hover:text-indigo-600"
                          onClick={handleOpenPaDeploy}>
                          <Rocket className="h-3 w-3" /> Deploy to PA
                        </Button>
                      ) : (selectedComponent?.type === 'lwc' || selectedComponent?.type === 'aura' || selectedComponent?.type === 'apex_class' || selectedComponent?.type === 'trigger') && (
                        <Button variant="ghost" size="sm" className="h-6 text-[11px] gap-1 px-2 hover:bg-accent text-indigo-500 hover:text-indigo-600"
                          onClick={handleOpenD365Deploy}>
                          <Rocket className="h-3 w-3" /> Deploy to D365
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" className="h-6 text-[11px] gap-1 px-2 hover:bg-accent text-blue-500 hover:text-blue-600" onClick={() => openAddToPlan('code')}>
                        <PackagePlus className="h-3 w-3" /> Plan
                      </Button>
                    </>
                  )}
                  <Button variant="ghost" size="sm" className="h-6 text-[11px] gap-1 px-2 hover:bg-accent text-muted-foreground"
                    onClick={() => { setShowHistory(true); handleLoadHistory(); }}>
                    <History className="h-3 w-3" /> Conv. History
                  </Button>
                  <Button variant="ghost" size="sm" className="h-6 text-[11px] gap-1 px-2 hover:bg-accent text-muted-foreground"
                    onClick={() => { setShowDeployHistory(true); handleLoadDeployHistory(); }}>
                    <Rocket className="h-3 w-3" /> Deploy History
                  </Button>
                </div>
              </div>

              {/* Validate Result Banner */}
              {validateResult && (
                <div className={cn('shrink-0 px-3 py-2 border-b flex flex-col gap-2', validateResult.verdict === 'PASS' ? 'bg-emerald-500/10' : validateResult.verdict === 'FAIL' ? 'bg-destructive/10' : 'bg-muted/60')}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {validateResult.verdict === 'PASS' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                      ) : validateResult.verdict === 'FAIL' ? (
                        <XCircle className="h-4 w-4 text-destructive shrink-0" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                      )}
                      <span className={cn('text-xs font-semibold', validateResult.verdict === 'PASS' ? 'text-emerald-600' : validateResult.verdict === 'FAIL' ? 'text-destructive' : 'text-amber-600')}>
                        {validateResult.verdict === 'PASS' ? 'Validation passed — no issues found' : validateResult.verdict === 'FAIL' ? `Validation failed — ${validateResult.issues.length} issue${validateResult.issues.length !== 1 ? 's' : ''} found` : 'Validation skipped'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {validateResult.verdict === 'FAIL' && validateResult.fixed_code && (
                        <Button variant="ghost" size="sm" className="h-5 text-[10px] px-2 text-emerald-600 hover:text-emerald-700" onClick={() => { setConvertedCode(validateResult.fixed_code); setValidateResult(null); }}>
                          Apply Fix
                        </Button>
                      )}
                      <button onClick={() => setValidateResult(null)} className="text-muted-foreground hover:text-foreground">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {validateResult.issues.length > 0 && (
                    <ul className="space-y-0.5 pl-6">
                      {validateResult.issues.map((issue, i) => (
                        <li key={i} className="text-[11px] text-muted-foreground list-disc">{issue}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="flex-1 flex min-h-0">
                <div className="flex-1 flex flex-col min-h-0">
                  {converting ? (
                    <div className="flex-1 flex items-center justify-center bg-[#1e1e1e]">
                      <div className="text-center max-w-xs w-full px-8">
                        <OrbitLoader size="lg" text="" />
                        <p className="text-sm text-[#ccc] font-semibold mt-5">
                          {selectedComponent?.type === 'flow' ? 'Converting to Power Automate...' : `Converting to ${targetCrm.language}...`}
                        </p>
                        {conversionSteps.length > 0 && (
                          <div className="mt-6 space-y-3 text-left">
                            {conversionSteps.map(step => (
                              <div key={step.id} className="flex items-center gap-3">
                                {step.status === 'done' ? (
                                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                                ) : step.status === 'in_progress' ? (
                                  <Loader2 className="h-4 w-4 text-blue-400 animate-spin shrink-0" />
                                ) : (
                                  <div className="h-4 w-4 rounded-full border border-[#444] shrink-0" />
                                )}
                                <span className={cn(
                                  'text-xs flex-1',
                                  step.status === 'done' ? 'text-[#666]' :
                                  step.status === 'in_progress' ? 'text-white font-medium' :
                                  'text-[#444]'
                                )}>
                                  {step.label}
                                </span>
                                {step.status === 'done' && (
                                  <span className="text-[10px] text-emerald-400 shrink-0">Done</span>
                                )}
                                {step.status === 'in_progress' && (
                                  <span className="text-[10px] text-blue-400 shrink-0">In progress</span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : convertedCode ? (
                    <>
                      {tokenUsage && (
                        <div className="shrink-0 px-3 py-2 border-b bg-card/80">
                          <div className="flex items-center gap-3 flex-wrap">
                            <div className="flex items-center gap-1.5">
                              <Coins className="h-3.5 w-3.5 text-amber-500" />
                              <span className="text-[11px] font-semibold text-muted-foreground">Usage</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="converter-usage-chip"><span className="text-muted-foreground">In:</span><span className="font-semibold">{tokenUsage.input_tokens.toLocaleString()}</span></div>
                              <div className="converter-usage-chip"><span className="text-muted-foreground">Out:</span><span className="font-semibold">{tokenUsage.output_tokens.toLocaleString()}</span></div>
                              <div className="converter-usage-chip"><span className="text-muted-foreground">Model:</span><span className="font-semibold font-mono">{tokenUsage.model}</span></div>
                              <div className="converter-usage-chip converter-usage-cost"><span className="text-muted-foreground">Cost:</span><span className="font-bold text-emerald-600 dark:text-emerald-400">${calculateCost(tokenUsage).totalCost.toFixed(4)}</span></div>
                            </div>
                          </div>
                        </div>
                      )}
                      {isLoadedFromSaved && (
                        <div className="shrink-0 px-3 py-1.5 border-b bg-blue-500/5 border-blue-500/10 flex items-center gap-2">
                          <CheckCircle2 className="h-3 w-3 text-blue-500 shrink-0" />
                          <span className="text-[11px] text-blue-600 dark:text-blue-400">Loaded from last saved conversion</span>
                        </div>
                      )}
                      {editMode ? (
                        <div className="flex-1 flex flex-col min-h-0 bg-[#1e1e1e]">
                          <div className="flex items-center gap-2 px-3 py-1.5 border-b border-[#3e3e3e] shrink-0">
                            <Edit2 className="h-3.5 w-3.5 text-amber-400" />
                            <span className="text-xs text-[#d4d4d4]/80 font-mono">Editing — {selectedComponent?.name || 'output'}</span>
                            <span className="text-[10px] text-amber-400/70 ml-1">unsaved changes</span>
                          </div>
                          <textarea
                            className="flex-1 w-full bg-[#1e1e1e] text-[#d4d4d4] font-mono text-xs p-4 resize-none outline-none border-0 focus:ring-0"
                            value={editedCode}
                            onChange={(e) => setEditedCode(e.target.value)}
                            spellCheck={false}
                          />
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2 px-3 py-1.5 border-b bg-[#1e1e1e] shrink-0">
                            <FileCode className="h-3.5 w-3.5 text-emerald-400" />
                            <span className="text-xs text-[#d4d4d4]/80 font-mono">
                              {selectedComponent?.name || 'output'}
                              {selectedComponent?.type === 'flow' ? '.json' : targetCrm.language === 'C#' ? '.cs' : targetCrm.language === 'JavaScript' ? '.js' : targetCrm.language === 'Deluge' ? '.dg' : '.json'}
                            </span>
                          </div>
                          <div className="flex-1" style={{ position: 'relative' }}>
                            <div style={{ position: 'absolute', inset: 0, overflow: 'auto', background: '#1e1e1e', fontFamily: "'Cascadia Code','Fira Code','JetBrains Mono',Consolas,monospace", fontSize: '13px', lineHeight: '1.6', color: '#d4d4d4' }}>
                              <table style={{ borderCollapse: 'collapse', minWidth: '100%' }}>
                                <tbody>
                                  {convertedCode.split('\n').map((line, i) => (
                                    <tr key={i}>
                                      <td style={{ width: '52px', padding: '0 12px 0 16px', textAlign: 'right', color: '#555', userSelect: 'none', fontSize: '12px', borderRight: '1px solid #2d2d2d', verticalAlign: 'top', whiteSpace: 'nowrap', position: 'sticky', left: 0, background: '#1e1e1e' }}>{i + 1}</td>
                                      <td style={{ paddingLeft: '16px', whiteSpace: 'pre', verticalAlign: 'top' }}>{line || '\u00a0'}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </>
                      )}
                    </>
                  ) : (
                    <div className="flex-1 flex items-center justify-center bg-[#1e1e1e]">
                      <div className="text-center px-8">
                        <div className="relative mx-auto mb-6 h-20 w-20">
                          <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-blue-500/20 to-emerald-500/20 animate-pulse" />
                          <div className="absolute inset-2 rounded-xl bg-[#2d2d2d] flex items-center justify-center">
                            <ArrowRightLeft className="h-8 w-8 text-[#555]" />
                          </div>
                        </div>
                        <p className="text-sm text-[#aaa] font-medium">
                          {selectedComponent ? 'Ready to convert' : 'Select a component to begin'}
                        </p>
                        <p className="text-xs text-[#555] mt-1.5 max-w-[240px] mx-auto">
                          {selectedComponent
                            ? `Click Convert to transform this ${TYPE_LABELS[selectedComponent.type] || 'component'} to ${targetCrm.language}`
                            : `Choose a component from the sidebar, then convert it to ${targetCrm.language}`}
                        </p>
                        {selectedComponent && (
                          <Button onClick={handleConvert} disabled={converting} size="sm" className="mt-4 gap-2 converter-btn-convert">
                            <Zap className="h-3.5 w-3.5" /> Convert to {targetCrm.language}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

              </div>
            </div>
          </>
        ) : (
          <>
            {/* ═══════════════════ SCHEMA MODE ═══════════════════ */}

            {/* LEFT: Salesforce Objects */}
            <div className="flex flex-col converter-panel-width border-r">
              {/* Panel Label */}
              <div className="flex items-center justify-between px-3 py-1.5 bg-muted/40 border-b shrink-0">
                <div className="flex items-center gap-2">
                  <div className="h-2 w-2 rounded-full bg-blue-500" />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Salesforce Objects</span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="h-4 text-[10px] px-1.5">{standardObjectCount} std</Badge>
                  <Badge variant="outline" className="h-4 text-[10px] px-1.5">{customObjectCount} custom</Badge>
                </div>
              </div>

              {/* Object Search */}
              <div className="px-3 py-2.5 border-b bg-card/50 shrink-0">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input placeholder="Search objects..." value={objectSearch} onChange={(e) => setObjectSearch(e.target.value)} className="h-8 pl-8 text-xs bg-background" />
                </div>
              </div>

              {/* Object List + Field Table Split */}
              <div className="flex-1 flex min-h-0">
                {/* Object Sidebar */}
                <div className="w-64 border-r overflow-auto shrink-0 converter-sidebar">
                  {filteredObjects.length === 0 ? (
                    <div className="p-6 text-center">
                      <div className="h-12 w-12 rounded-xl bg-muted flex items-center justify-center mx-auto mb-3">
                        <Database className="h-6 w-6 text-muted-foreground" />
                      </div>
                      <p className="text-xs text-muted-foreground font-medium">
                        {schemaObjects.length === 0 ? 'No objects extracted' : 'No matching objects'}
                      </p>
                    </div>
                  ) : (
                    filteredObjects.map((obj) => {
                      const isSelected = selectedObject?.name === obj.name;
                      return (
                        <button
                          key={obj.name}
                          onClick={() => setSelectedObject(obj)}
                          className={cn('converter-component-item group', isSelected && 'converter-component-item-active')}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={cn(
                              'shrink-0 inline-flex items-center justify-center h-5 px-1.5 rounded text-[10px] font-bold border',
                              obj.custom
                                ? 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20'
                                : 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20'
                            )}>
                              {obj.custom ? 'CST' : 'STD'}
                            </span>
                            <div className="min-w-0">
                              <span className="text-xs font-medium truncate block">{obj.label}</span>
                              {obj.label !== obj.name && (
                                <span className="text-[10px] text-muted-foreground truncate block">{obj.name}</span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[10px] text-muted-foreground">{obj.fieldCount}</span>
                            <ChevronRight className={cn('h-3 w-3 text-muted-foreground/40 transition-all group-hover:translate-x-0.5', isSelected && 'text-primary')} />
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Field Table */}
                <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
                  {selectedObject ? (
                    <>
                      <div className="flex items-center gap-2 px-3 py-1.5 border-b bg-card shrink-0">
                        <Layers className="h-3.5 w-3.5 text-blue-500" />
                        <span className="text-xs font-semibold">{selectedObject.label}</span>
                        <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-mono ml-1">{selectedObject.name}</Badge>
                        <span className="text-[11px] text-muted-foreground ml-auto">{selectedObject.fields.length} fields</span>
                      </div>
                      <div className="flex-1 overflow-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="text-[11px] h-8">Field Label</TableHead>
                              <TableHead className="text-[11px] h-8">API Name</TableHead>
                              <TableHead className="text-[11px] h-8">Type</TableHead>
                              <TableHead className="text-[11px] h-8 text-center">Req</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {selectedObject.fields.map((field) => (
                              <TableRow key={field.name}>
                                <TableCell className="py-1.5 px-4">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs">{field.label}</span>
                                    {field.custom && <Badge variant="outline" className="h-3.5 text-[8px] px-1">Custom</Badge>}
                                  </div>
                                </TableCell>
                                <TableCell className="py-1.5 px-4">
                                  <span className="text-xs font-mono text-muted-foreground">{field.name}</span>
                                </TableCell>
                                <TableCell className="py-1.5 px-4">
                                  <Badge variant="secondary" className="h-5 text-[10px] px-1.5 font-mono">{field.type}</Badge>
                                </TableCell>
                                <TableCell className="py-1.5 px-4 text-center">
                                  {field.required && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 mx-auto" />}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </>
                  ) : (
                    <div className="flex-1 flex items-center justify-center">
                      <div className="text-center px-8">
                        <div className="h-16 w-16 rounded-2xl bg-muted flex items-center justify-center mx-auto mb-4">
                          <Layers className="h-8 w-8 text-muted-foreground/40" />
                        </div>
                        <p className="text-sm text-muted-foreground font-medium">Select an object</p>
                        <p className="text-xs text-muted-foreground/60 mt-1.5">Choose from the sidebar to view its fields</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT: D365 Mapping Panel */}
            <div className="flex-1 flex flex-col min-w-0">
              {/* Panel Label */}
              <div className="flex items-center justify-between px-3 py-1.5 bg-muted/40 border-b shrink-0">
                <div className="flex items-center gap-2">
                  <div className="h-2 w-2 rounded-full bg-emerald-500" />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {targetCrm.label} Mapping
                  </span>
                  <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-mono">Dataverse</Badge>
                </div>
              </div>

              {selectedObject ? (
                <div className="flex-1 flex flex-col min-h-0 overflow-auto">
                  {/* Object Mapping Card */}
                  <div className="px-4 py-3 border-b bg-card/50">
                    <div className="flex items-center gap-3">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <Cloud className="h-3.5 w-3.5 text-blue-500" />
                          <span className="text-xs font-semibold">{selectedObject.name}</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground">Salesforce Object</p>
                      </div>
                      <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                          <span className="text-xs font-semibold">
                            {getD365ObjectMapping(selectedObject.name, objectMappings).entity}
                          </span>
                          {getD365ObjectMapping(selectedObject.name, objectMappings).isCustom && (
                            <Badge variant="outline" className="h-3.5 text-[8px] px-1 text-orange-600 border-orange-400">Custom</Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground">D365 Entity</p>
                      </div>
                    </div>
                    {getD365ObjectMapping(selectedObject.name, objectMappings).notes && (
                      <div className="flex items-start gap-1.5 mt-2 p-2 rounded bg-muted/50">
                        <Info className="h-3 w-3 shrink-0 mt-0.5 text-blue-500/60" />
                        <span className="text-[11px] text-muted-foreground">
                          {getD365ObjectMapping(selectedObject.name, objectMappings).notes}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Selection Toolbar */}
                  <div className="flex items-center gap-3 px-3 py-2 border-b bg-muted/30 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={selectAllVisible}
                        className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors px-1.5 py-0.5 rounded hover:bg-muted"
                      >
                        <CheckSquare className="h-3.5 w-3.5" />
                        All
                      </button>
                      <span className="text-muted-foreground/30">|</span>
                      <button
                        onClick={selectNone}
                        className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors px-1.5 py-0.5 rounded hover:bg-muted"
                      >
                        <Square className="h-3.5 w-3.5" />
                        None
                      </button>
                    </div>
                    <div className="h-4 w-px bg-border" />
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showOnlyDeployable}
                        onChange={(e) => setShowOnlyDeployable(e.target.checked)}
                        className="h-3 w-3 rounded border-muted-foreground/40 accent-emerald-600"
                      />
                      <Filter className="h-3 w-3 text-muted-foreground" />
                      <span className="text-[11px] text-muted-foreground">Deployable only</span>
                    </label>
                    <div className="flex-1" />
                    <span className={cn(
                      "text-[11px] font-semibold tabular-nums",
                      selectedCount > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                    )}>
                      {selectedCount} of {selectedObject.fields.length} selected
                    </span>
                  </div>

                  {/* Field Mapping Table */}
                  <div className="flex-1 overflow-auto">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-background z-10">
                        <tr className="border-b">
                          <th className="text-[10px] font-medium text-muted-foreground h-7 w-8 px-2 text-left"></th>
                          <th className="text-[10px] font-medium text-muted-foreground h-7 px-2 text-left">SF Field</th>
                          <th className="text-[10px] font-medium text-muted-foreground h-7 px-2 text-left w-[70px]">Type</th>
                          <th className="text-[10px] font-medium text-muted-foreground h-7 px-1 text-left">D365 Attribute</th>
                          <th className="text-[10px] font-medium text-muted-foreground h-7 px-2 text-left">D365 Type</th>
                        </tr>
                      </thead>
                      <tbody>
                        {displayFields.map((field) => {
                          const typeMapping = getD365FieldTypeMapping(field.type, fieldTypeMappings);
                          const deployable = isFieldDeployable(field);
                          const isSelected = selectedFields.has(field.name);
                          return (
                            <tr
                              key={field.name}
                              className={cn(
                                "border-b border-border/50 cursor-pointer transition-colors hover:bg-muted/30",
                                !isSelected && !deployable && "opacity-40",
                                isSelected && "bg-emerald-500/5"
                              )}
                              onClick={() => toggleField(field.name)}
                            >
                              <td className="py-1 px-2 w-8">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleField(field.name)}
                                  onClick={(e) => e.stopPropagation()}
                                  className="h-3.5 w-3.5 rounded accent-emerald-600 cursor-pointer"
                                />
                              </td>
                              <td className="py-1 px-2">
                                <span className="text-[11px] font-mono truncate block max-w-[130px]" title={field.name}>{field.name}</span>
                              </td>
                              <td className="py-1 px-2 w-[70px]">
                                <span className={cn(
                                  "text-[10px] font-mono px-1.5 py-0.5 rounded-sm",
                                  deployable ? "bg-muted text-muted-foreground" : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                                )}>{field.type}</span>
                              </td>
                              <td className="py-0.5 px-1" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="text"
                                  value={getEffectiveAttrName(field)}
                                  onChange={(e) => handleAttrNameChange(field.name, e.target.value)}
                                  className="w-full h-6 text-[11px] font-mono px-1.5 rounded border border-transparent bg-transparent text-emerald-600 dark:text-emerald-400 hover:border-border focus:border-emerald-500 focus:bg-background focus:outline-none transition-colors"
                                />
                              </td>
                              <td className="py-1 px-2">
                                <div className="flex items-center gap-1.5">
                                  <div
                                    className={cn(
                                      "h-1.5 w-1.5 rounded-full shrink-0",
                                      deployable ? "bg-emerald-500" : "bg-amber-500"
                                    )}
                                  />
                                  <span className={cn(
                                    "text-[10px] font-mono truncate",
                                    deployable ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"
                                  )} title={typeMapping.targetType}>
                                    {typeMapping.targetType}
                                  </span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Deploy & Add to Plan Buttons */}
                  <div className="shrink-0 border-t bg-card/80 p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <Button
                        onClick={handleDeploy}
                        disabled={deploying || selectedCount === 0}
                        size="sm"
                        className="flex-1 gap-2 converter-btn-convert"
                      >
                        {deploying ? (
                          <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Deploying...</>
                        ) : (
                          <><Rocket className="h-3.5 w-3.5" /> Deploy {selectedCount} Field{selectedCount !== 1 ? 's' : ''}</>
                        )}
                      </Button>
                      <Button
                        onClick={() => openAddToPlan('schema')}
                        disabled={selectedCount === 0}
                        size="sm"
                        variant="outline"
                        className="gap-1.5"
                      >
                        <PackagePlus className="h-3.5 w-3.5" /> Add to Plan
                      </Button>
                    </div>
                    {!selectedObject.custom && (
                      <p className="text-[10px] text-muted-foreground text-center">
                        Standard entity — only custom fields will be deployed
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center">
                  <div className="text-center px-8">
                    <div className="relative mx-auto mb-6 h-20 w-20">
                      <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-blue-500/20 to-emerald-500/20 animate-pulse" />
                      <div className="absolute inset-2 rounded-xl bg-muted flex items-center justify-center">
                        <Database className="h-8 w-8 text-muted-foreground/40" />
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground font-medium">Select an object to view mapping</p>
                    <p className="text-xs text-muted-foreground/60 mt-1.5 max-w-[240px] mx-auto">
                      Choose a Salesforce object to see how its fields map to {targetCrm.label} attributes
                    </p>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* ─── History Modal ─── */}
      <Dialog open={showHistory} onOpenChange={setShowHistory}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-5 w-5 text-muted-foreground" />
              Conversion History
              {selectedComponent && (
                <span className="text-sm font-normal text-muted-foreground">— {selectedComponent.name}</span>
              )}
            </DialogTitle>
            <DialogDescription>
              {selectedComponent
                ? `Previous conversions for ${selectedComponent.name}`
                : 'All saved conversions for this org'}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-96 overflow-y-auto -mx-1 px-1">
            {loadingHistory ? (
              <div className="flex justify-center py-8"><OrbitLoader size="sm" text="Loading..." /></div>
            ) : historyItems.length === 0 ? (
              <div className="text-center py-10 px-4">
                <History className="h-8 w-8 text-muted-foreground/30 mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">No saved conversions yet</p>
                <p className="text-xs text-muted-foreground/60 mt-1">Conversions are auto-saved after each run</p>
              </div>
            ) : (
              <div className="divide-y divide-border/40">
                {historyItems.map((item) => (
                  <div key={item.id} className="py-2.5 hover:bg-muted/30 group rounded px-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{item.component_name}</p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <Badge variant="outline" className="h-3.5 text-[9px] px-1">{item.component_type}</Badge>
                          <span className="text-xs text-muted-foreground">{item.target_language}</span>
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-[11px] text-muted-foreground/60">
                          {item.model && <span className="font-mono truncate max-w-[100px]">{item.model}</span>}
                          {(item.input_tokens > 0 || item.output_tokens > 0) && (
                            <span>{item.input_tokens.toLocaleString()} / {item.output_tokens.toLocaleString()} tokens</span>
                          )}
                          {item.cost_usd > 0 && <span>${item.cost_usd.toFixed(4)}</span>}
                          <span>{new Date(item.created_at).toLocaleString()}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button onClick={() => downloadHistoryItem(item)} className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-blue-500 transition-opacity p-1" title="Download converted code + notes">
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button onClick={() => handleDeleteHistoryItem(item.id)} className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-opacity p-1">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setShowHistory(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Deploy History Modal ─── */}
      <Dialog open={showDeployHistory} onOpenChange={setShowDeployHistory}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Rocket className="h-5 w-5 text-indigo-500" />
              Deployment History
              {selectedComponent && (
                <span className="text-sm font-normal text-muted-foreground">— {selectedComponent.name}</span>
              )}
            </DialogTitle>
            <DialogDescription>
              {selectedComponent
                ? `All deployments for ${selectedComponent.name}`
                : 'All deployments for this org'}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[28rem] overflow-y-auto -mx-1 px-1 space-y-2">
            {loadingDeployHistory ? (
              <div className="flex justify-center py-8"><OrbitLoader size="sm" text="Loading..." /></div>
            ) : deployHistoryItems.length === 0 ? (
              <div className="text-center py-10">
                <Rocket className="h-8 w-8 text-muted-foreground/30 mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">No deployments yet</p>
              </div>
            ) : (
              deployHistoryItems.map((item) => (
                <div key={item.id} className={`rounded-lg border p-3 space-y-1.5 ${
                  item.status === 'success' ? 'border-emerald-500/30 bg-emerald-500/5'
                  : item.status === 'failed' ? 'border-destructive/30 bg-destructive/5'
                  : 'border-amber-500/30 bg-amber-500/5'
                }`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {item.status === 'success'
                        ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                        : item.status === 'failed'
                        ? <XCircle className="h-3.5 w-3.5 text-destructive shrink-0" />
                        : <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
                      <span className={`text-xs font-semibold capitalize ${
                        item.status === 'success' ? 'text-emerald-600 dark:text-emerald-400'
                        : item.status === 'failed' ? 'text-destructive'
                        : 'text-amber-600 dark:text-amber-400'
                      }`}>{item.status}</span>
                      <Badge variant="outline" className="h-3.5 text-[9px] px-1">{item.component_type}</Badge>
                    </div>
                    <span className="text-[10px] text-muted-foreground">{new Date(item.created_at).toLocaleString()}</span>
                  </div>
                  {item.error_message && (
                    <p className="text-xs text-destructive/80 font-mono bg-destructive/10 rounded px-2 py-1 break-words">{item.error_message}</p>
                  )}
                  {item.edit_url && (
                    <a href={item.edit_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[11px] text-blue-500 hover:underline">
                      <ArrowRight className="h-3 w-3" /> View in D365
                    </a>
                  )}
                  {item.log_text && (
                    <div className="mt-1 space-y-1">
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => { const blob = new Blob([item.log_text!], { type: 'text/plain' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `deploy_${item.component_name}_${item.id.slice(0,8)}.txt`; a.click(); }}
                          className="flex items-center gap-1 text-[11px] text-blue-500 hover:underline"
                        >
                          <Download className="h-3 w-3" /> Download log
                        </button>
                      </div>
                      <details>
                        <summary className="text-[11px] text-muted-foreground cursor-pointer hover:text-foreground">Show deployment log</summary>
                        <pre className="mt-1.5 p-2 bg-[#111] rounded text-[10px] leading-relaxed text-zinc-300 overflow-auto max-h-40 whitespace-pre-wrap font-mono">
                          {item.log_text}
                        </pre>
                      </details>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setShowDeployHistory(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Notes Modal ─── */}
      <Dialog open={showNotesModal} onOpenChange={setShowNotesModal}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <StickyNote className="h-5 w-5 text-amber-500" />
              Conversion Notes
            </DialogTitle>
            <DialogDescription>
              Observations and migration guidance from the AI conversion
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-80 overflow-y-auto py-2">
            {conversionNotes.map((note, i) => (
              <div key={i} className="flex items-start gap-2.5 p-2.5 rounded-lg bg-muted/50">
                <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-blue-500" />
                <span className="text-sm text-muted-foreground">{note}</span>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button size="sm" onClick={() => setShowNotesModal(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── PA Deploy Dialog ─── */}
      <Dialog open={paDeployOpen} onOpenChange={setPaDeployOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Rocket className="h-5 w-5 text-blue-500" />
              Deploy to Power Automate
            </DialogTitle>
            <DialogDescription>
              Select an environment to deploy the converted flow definition
            </DialogDescription>
          </DialogHeader>

          {paResult ? (
            <div className="space-y-4 py-2">
              {paResult.ok ? (
                <div className="flex flex-col items-center gap-3 py-4">
                  <CheckCircle2 className="h-10 w-10 text-emerald-500" />
                  <p className="text-sm font-medium text-emerald-600">Flow deployed successfully!</p>
                  <div className="flex gap-2 w-full">
                    {paResult.editUrl && (
                      <a
                        href={paResult.editUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 flex items-center justify-center gap-1.5 text-xs px-3 py-2 rounded-md border border-blue-500 text-blue-600 hover:bg-blue-50 transition-colors"
                      >
                        <Edit2 className="h-3.5 w-3.5" /> Edit Flow
                      </a>
                    )}
                    {paResult.runUrl && (
                      <a
                        href={paResult.runUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 flex items-center justify-center gap-1.5 text-xs px-3 py-2 rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors"
                      >
                        <Rocket className="h-3.5 w-3.5" /> Run Flow
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 py-4">
                  <XCircle className="h-10 w-10 text-red-500" />
                  <p className="text-sm font-medium text-red-600">Deployment failed</p>
                  <p className="text-xs text-muted-foreground text-center">{paResult.error}</p>
                </div>
              )}
              <Button variant="outline" className="w-full" size="sm" onClick={() => { setPaResult(null); }}>
                Try Again
              </Button>
            </div>
          ) : (
            <div className="space-y-4 py-2">
              {paEnvLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : paEnvs.length === 0 ? (
                <div className="text-center py-6 text-sm text-muted-foreground">
                  <p>No Power Automate environments found.</p>
                  <p className="text-xs mt-1">Ensure your D365 connection has the correct scopes.</p>
                </div>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  <Label className="text-xs text-muted-foreground">Select environment</Label>
                  {paEnvs.map((env) => (
                    <button
                      key={env.id}
                      onClick={() => setPaEnvId(env.id)}
                      className={cn(
                        'w-full flex items-center justify-between px-3 py-2 rounded-md text-sm border transition-colors text-left',
                        paEnvId === env.id
                          ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30 text-foreground'
                          : 'border-border hover:border-blue-300 text-muted-foreground'
                      )}
                    >
                      <span className="font-medium truncate">{env.displayName}</span>
                      {env.isDefault && (
                        <Badge variant="outline" className="text-[10px] shrink-0 ml-2 text-blue-600 border-blue-300">
                          Default
                        </Badge>
                      )}
                    </button>
                  ))}
                </div>
              )}

              <DialogFooter>
                <Button variant="outline" size="sm" onClick={() => setPaDeployOpen(false)} disabled={paDeploying}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handlePaDeploy}
                  disabled={paDeploying || !paEnvId}
                  className="bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {paDeploying ? (
                    <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Deploying...</>
                  ) : (
                    <><Rocket className="mr-1.5 h-3.5 w-3.5" /> Deploy</>
                  )}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ─── D365 Deploy Dialog ─── */}
      <Dialog open={d365DeployOpen} onOpenChange={setD365DeployOpen}>
        <DialogContent className="sm:max-w-2xl w-full p-0 gap-0 overflow-hidden">
          {/* Header */}
          <div className={`px-5 py-4 border-b border-border/50 flex items-start justify-between gap-3 transition-colors ${
            d365DeployResult?.success === true ? 'bg-emerald-950/40' :
            d365DeployResult?.success === false && !d365DeployResult?.isManual ? 'bg-red-950/40' :
            d365DeployResult?.isManual ? 'bg-amber-950/30' :
            'bg-muted/30'
          }`}>
            <div className="flex items-center gap-3">
              <div className={`rounded-lg p-2 ${
                d365DeployResult?.success === true ? 'bg-emerald-500/20' :
                d365DeployResult?.success === false && !d365DeployResult?.isManual ? 'bg-red-500/20' :
                d365DeployResult?.isManual ? 'bg-amber-500/20' :
                'bg-indigo-500/20'
              }`}>
                {d365DeployResult?.success === true ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : d365DeployResult?.success === false && !d365DeployResult?.isManual ? (
                  <XCircle className="h-4 w-4 text-red-400" />
                ) : d365DeployResult?.isManual ? (
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                ) : (
                  <Rocket className="h-4 w-4 text-indigo-400" />
                )}
              </div>
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  {d365DeployResult?.success === true ? 'Deployment Successful' :
                   d365DeployResult?.success === false && !d365DeployResult?.isManual ? 'Deployment Failed' :
                   d365DeployResult?.isManual ? 'Manual Deployment Required' :
                   'Deploy to Dynamics 365'}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {selectedComponent?.name && <span className="font-mono text-indigo-400/80">{selectedComponent.name}</span>}
                  {selectedComponent?.name && ' · '}
                  {selectedComponent?.type === 'lwc' || selectedComponent?.type === 'aura'
                    ? 'Web resource deployment'
                    : 'C# plugin registration'}
                </p>
              </div>
            </div>
            <button onClick={() => setD365DeployOpen(false)} className="text-muted-foreground hover:text-foreground transition-colors mt-0.5">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="px-5 py-4 space-y-4">
            {/* Pre-deploy info */}
            {!d365DeployResult && !d365Deploying && (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-border/50 bg-muted/30 px-3 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium mb-1">Component</p>
                  <p className="text-sm font-medium text-foreground truncate">{selectedComponent?.name}</p>
                </div>
                <div className="rounded-lg border border-border/50 bg-muted/30 px-3 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium mb-1">Type</p>
                  <p className="text-sm font-medium text-foreground capitalize">{selectedComponent?.type?.replace('_', ' ')}</p>
                </div>
                <div className="col-span-2 rounded-lg border border-indigo-500/20 bg-indigo-500/5 px-3 py-2.5 flex items-start gap-2">
                  <Info className="h-3.5 w-3.5 text-indigo-400 mt-0.5 shrink-0" />
                  <p className="text-xs text-muted-foreground">
                    {(selectedComponent?.type === 'lwc' || selectedComponent?.type === 'aura')
                      ? 'Will be deployed as a JScript/HTML web resource to your connected D365 environment.'
                      : 'Will compile the C# code to a .dll and automatically register it as a plugin assembly in D365.'}
                  </p>
                </div>
              </div>
            )}

            {/* Deploying spinner */}
            {d365Deploying && deployLogs.length === 0 && (
              <div className="flex items-center gap-3 rounded-lg border border-indigo-500/20 bg-indigo-500/5 px-4 py-3">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-400 shrink-0" />
                <span className="text-sm text-muted-foreground">
                  {(selectedComponent?.type === 'apex_class' || selectedComponent?.type === 'trigger')
                    ? 'Compiling C# and registering plugin in D365...'
                    : 'Deploying to D365...'}
                </span>
              </div>
            )}

            {/* Log console */}
            {deployLogs.length > 0 && (
              <div className="rounded-lg border border-border/50 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 bg-[#161616] border-b border-border/40">
                  <div className="flex items-center gap-2">
                    <div className="flex gap-1">
                      <span className="h-2.5 w-2.5 rounded-full bg-red-500/60" />
                      <span className="h-2.5 w-2.5 rounded-full bg-yellow-500/60" />
                      <span className="h-2.5 w-2.5 rounded-full bg-green-500/60" />
                    </div>
                    <span className="text-[10px] font-medium text-zinc-500 tracking-wider uppercase">
                      {d365Deploying ? (
                        <span className="flex items-center gap-1.5"><Loader2 className="h-2.5 w-2.5 animate-spin" /> Running...</span>
                      ) : (
                        deployLogs[deployLogs.length - 1]?.includes('SUCCESS') ? '✓ Complete' :
                        deployLogs[deployLogs.length - 1]?.includes('FAILED') ? '✗ Failed' : 'Output'
                      )}
                    </span>
                  </div>
                </div>
                <div className="max-h-80 overflow-y-auto overflow-x-auto bg-[#0d0d0d] p-3">
                  <pre className="text-[10px] leading-[1.7] font-mono whitespace-pre min-w-max">
                    {deployLogs.map((line, i) => {
                      const isOk = line.includes('✓') || line.includes('SUCCESS');
                      const isErr = line.includes('✗') || line.includes('FAILED') || line.includes('error');
                      const isStep = line.includes('►');
                      return (
                        <span key={i} className={`block ${isOk ? 'text-emerald-400' : isErr ? 'text-red-400' : isStep ? 'text-indigo-300' : 'text-zinc-400'}`}>
                          {line}
                        </span>
                      );
                    })}
                  </pre>
                </div>
                <div className="flex items-center gap-3 px-3 py-2 bg-[#161616] border-t border-border/40">
                  <button
                    onClick={() => { const blob = new Blob([deployLogs.join('\n')], { type: 'text/plain' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `deploy_${selectedComponent?.name || 'log'}_${Date.now()}.txt`; a.click(); }}
                    className="flex items-center gap-1 text-[11px] text-blue-500 hover:underline"
                  >
                    <Download className="h-3 w-3" /> Download log
                  </button>
                </div>
              </div>
            )}

            {/* Result panels */}
            {!d365Deploying && d365DeployResult && (
              <>
                {/* Error (network/auth) */}
                {d365DeployResult.error && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 flex gap-2.5">
                    <XCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-medium text-red-400 mb-1">Deployment Failed</p>
                      <p className="text-xs text-muted-foreground">{d365DeployResult.error}</p>
                    </div>
                  </div>
                )}

                {/* Apex/Trigger failed (success=false) */}
                {d365DeployResult.success === false && !d365DeployResult.isManual && !d365DeployResult.error && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <XCircle className="h-4 w-4 text-red-400 shrink-0" />
                      <p className="text-sm font-medium text-red-400">Deployment Failed</p>
                    </div>
                    {(d365DeployResult.errors || []).length > 0 && (
                      <div className="space-y-1 pl-6">
                        {d365DeployResult.errors!.map((e, i) => (
                          <p key={i} className="text-xs text-muted-foreground font-mono">{e}</p>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Manual deploy */}
                {d365DeployResult.isManual && (
                  <div className="space-y-3">
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                      <div className="flex items-center gap-2 mb-2">
                        <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                        <p className="text-sm font-medium text-amber-400">
                          {d365DeployResult.fallback ? 'AI Service Unavailable' : 'Manual Steps Required'}
                        </p>
                      </div>
                      <ol className="space-y-1.5 pl-6">
                        {(d365DeployResult.instructions || []).map((step, i) => (
                          <li key={i} className="text-xs text-muted-foreground list-decimal">{step.replace(/^\d+\.\s*/, '')}</li>
                        ))}
                      </ol>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" className="flex-1 h-8 gap-1.5 text-xs"
                        onClick={() => { const blob = new Blob([convertedCode || ''], { type: 'text/plain' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${selectedComponent?.name || 'plugin'}.cs`; a.click(); }}>
                        <FileCode className="h-3.5 w-3.5" /> Download .cs
                      </Button>
                      {d365DeployResult.pluginRegistrationUrl && (
                        <Button size="sm" variant="outline" className="flex-1 h-8 gap-1.5 text-xs" asChild>
                          <a href={d365DeployResult.pluginRegistrationUrl} target="_blank" rel="noreferrer">
                            <ArrowRight className="h-3.5 w-3.5" /> Plugin Reg. Docs
                          </a>
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {/* Apex/Trigger success */}
                {d365DeployResult.assemblyId && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2.5">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      <p className="text-sm font-semibold text-emerald-400">
                        {d365DeployResult.success ? 'Plugin registered in Dynamics 365' : 'Deployed with warnings'}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pl-6">
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">Assembly ID</p>
                        <p className="text-xs font-mono text-foreground/80 truncate">{d365DeployResult.assemblyId}</p>
                      </div>
                      {(d365DeployResult.stepIds || []).length > 0 && (
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">Steps Registered</p>
                          <p className="text-xs font-mono text-foreground/80">{d365DeployResult.stepIds!.length}</p>
                        </div>
                      )}
                    </div>
                    {(d365DeployResult.errors || []).length > 0 && (
                      <div className="pl-6 space-y-1">
                        {d365DeployResult.errors!.map((e, i) => (
                          <p key={i} className="text-xs text-amber-400">{e}</p>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* LWC/Aura success */}
                {!d365DeployResult.assemblyId && d365DeployResult.success === true && !d365DeployResult.isManual && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2.5">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      <p className="text-sm font-semibold text-emerald-400">Web resource deployed to D365</p>
                    </div>
                    {d365DeployResult.resourceName && (
                      <div className="pl-6">
                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">Resource Name</p>
                        <p className="text-xs font-mono text-foreground/80">{d365DeployResult.resourceName}</p>
                      </div>
                    )}
                    {d365DeployResult.editUrl && (
                      <div className="pl-6">
                        <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" asChild>
                          <a href={d365DeployResult.editUrl} target="_blank" rel="noreferrer">
                            <ArrowRight className="h-3 w-3" /> View in D365
                          </a>
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-3 border-t border-border/50 bg-muted/20 flex items-center justify-between gap-2">
            <div className="text-[11px] text-muted-foreground">
              {d365DeployResult?.success && <span className="text-emerald-500">● Deployed {new Date().toLocaleTimeString()}</span>}
              {d365DeployResult?.success === false && !d365DeployResult.isManual && <span className="text-red-400">● Failed — check logs above</span>}
              {d365DeployResult?.isManual && <span className="text-amber-400">● Manual steps required</span>}
              {d365Deploying && <span className="text-indigo-400 flex items-center gap-1"><Loader2 className="h-2.5 w-2.5 animate-spin inline" /> Deploying...</span>}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setD365DeployOpen(false)} disabled={d365Deploying}>
                {d365DeployResult ? 'Close' : 'Cancel'}
              </Button>
              {!d365DeployResult && (
                <Button size="sm" className="h-8 bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5 text-xs" onClick={handleD365Deploy} disabled={d365Deploying}>
                  {d365Deploying ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Deploying...</> : <><Rocket className="h-3.5 w-3.5" /> Deploy Now</>}
                </Button>
              )}
              {d365DeployResult && !d365DeployResult.success && (
                <Button size="sm" className="h-8 bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5 text-xs" onClick={handleD365Deploy} disabled={d365Deploying}>
                  <Rocket className="h-3.5 w-3.5" /> Retry
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── Rulebook Editor Dialog ─── */}
      <Dialog open={rulebookOpen} onOpenChange={setRulebookOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileCode className="h-5 w-5 text-primary" />
              Edit Rulebook — {rulebookType}
            </DialogTitle>
            <DialogDescription>
              Customize the conversion rules and system prompt for this component type
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            {rulebookData === null ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="rb-system-prompt" className="text-xs">System Prompt</Label>
                  <Textarea
                    id="rb-system-prompt"
                    rows={5}
                    value={rulebookData.system_prompt}
                    onChange={(e) => setRulebookData({ ...rulebookData, system_prompt: e.target.value })}
                    placeholder="Override the default conversion system prompt..."
                    className="font-mono text-xs resize-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rb-rules" className="text-xs">Additional Rules</Label>
                  <Textarea
                    id="rb-rules"
                    rows={4}
                    value={rulebookData.rules}
                    onChange={(e) => setRulebookData({ ...rulebookData, rules: e.target.value })}
                    placeholder="One rule per line. E.g.: Always use async/await patterns..."
                    className="font-mono text-xs resize-none"
                  />
                </div>
              </>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setRulebookOpen(false)} disabled={rulebookSaving}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleSaveRulebook} disabled={rulebookSaving || rulebookData === null}>
              {rulebookSaving ? (
                <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Saving...</>
              ) : (
                <><Save className="mr-1.5 h-3.5 w-3.5" /> Save Rulebook</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Deploy Dialog ─── */}
      <Dialog open={deployDialogOpen} onOpenChange={setDeployDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Rocket className="h-5 w-5" />
              Deploy Schema to {targetCrm.label}
            </DialogTitle>
            <DialogDescription>
              {deploying
                ? `Deploying ${selectedObject?.label || 'entity'} schema...`
                : deployResult?.success
                  ? 'Deployment completed successfully'
                  : 'Deployment completed with errors'}
            </DialogDescription>
          </DialogHeader>

          {deploying ? (
            <div className="flex flex-col items-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-primary mb-4" />
              <p className="text-sm text-muted-foreground">Creating entity and attributes in Dataverse...</p>
            </div>
          ) : deployResult ? (
            <div className="space-y-4">
              {/* Summary */}
              <div className="grid grid-cols-3 gap-3">
                <div className="text-center p-3 rounded-lg bg-muted">
                  <p className="text-lg font-bold">{deployResult.entityCreated ? 1 : 0}</p>
                  <p className="text-[11px] text-muted-foreground">Entity Created</p>
                </div>
                <div className="text-center p-3 rounded-lg bg-emerald-500/10">
                  <p className="text-lg font-bold text-emerald-600">{deployResult.fieldsCreated}</p>
                  <p className="text-[11px] text-muted-foreground">Fields Created</p>
                </div>
                <div className="text-center p-3 rounded-lg bg-red-500/10">
                  <p className="text-lg font-bold text-red-600">{deployResult.fieldsErrored}</p>
                  <p className="text-[11px] text-muted-foreground">Fields Errored</p>
                </div>
              </div>

              {/* Errors */}
              {deployResult.errors.length > 0 && (
                <div className="p-3 rounded-lg bg-destructive/10 space-y-1">
                  {deployResult.errors.map((err, i) => (
                    <div key={i} className="flex items-start gap-2 text-xs">
                      <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-destructive" />
                      <span className="text-destructive">{err}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Per-field detail */}
              {deployResult.details.length > 0 && (
                <div className="max-h-48 overflow-auto rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-[11px] h-7">Field</TableHead>
                        <TableHead className="text-[11px] h-7">Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {deployResult.details.map((d, i) => (
                        <TableRow key={i}>
                          <TableCell className="py-1 px-3 text-xs font-mono">{d.field}</TableCell>
                          <TableCell className="py-1 px-3">
                            {d.status === 'created' ? (
                              <span className="flex items-center gap-1 text-xs text-emerald-600">
                                <CheckCircle2 className="h-3 w-3" /> Created
                              </span>
                            ) : (
                              <span className="flex items-center gap-1 text-xs text-red-600" title={d.error}>
                                <XCircle className="h-3 w-3" /> {d.error || 'Error'}
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              <Button onClick={() => setDeployDialogOpen(false)} className="w-full" size="sm">
                Close
              </Button>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* ─── Add to Plan Dialog ─── */}
      <Dialog open={planDialogOpen} onOpenChange={setPlanDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PackagePlus className="h-5 w-5 text-primary" />
              Add to Deployment Plan
            </DialogTitle>
            <DialogDescription>
              {planDialogMode === 'schema'
                ? `Add ${selectedObject?.name || 'schema'} (${selectedCount} field${selectedCount !== 1 ? 's' : ''}) to a deployment plan`
                : `Add ${selectedComponent?.name || 'code'} conversion to a deployment plan`}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Existing Plans */}
            {existingPlans.length > 0 && !creatingNewPlan && (
              <div className="space-y-2">
                <Label>Select a draft plan</Label>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {existingPlans.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setSelectedPlanId(p.id)}
                      className={cn(
                        'w-full flex items-center justify-between px-3 py-2 rounded-md text-sm border transition-colors text-left',
                        selectedPlanId === p.id
                          ? 'border-primary bg-primary/5 text-foreground'
                          : 'border-border hover:border-primary/50 text-muted-foreground'
                      )}
                    >
                      <span className="font-medium truncate">{p.name}</span>
                      <Badge variant="outline" className="text-[10px] shrink-0 ml-2">
                        {p.totalItems} item{p.totalItems !== 1 ? 's' : ''}
                      </Badge>
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => { setCreatingNewPlan(true); setSelectedPlanId(''); }}
                  className="flex items-center gap-1.5 text-xs text-primary hover:underline mt-1"
                >
                  <Plus className="h-3 w-3" /> Create new plan instead
                </button>
              </div>
            )}

            {/* Create New Plan */}
            {(existingPlans.length === 0 || creatingNewPlan) && (
              <div className="space-y-3">
                {creatingNewPlan && (
                  <button
                    onClick={() => setCreatingNewPlan(false)}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    ← Back to existing plans
                  </button>
                )}
                <div className="space-y-2">
                  <Label htmlFor="new-plan-name">Plan Name</Label>
                  <Input
                    id="new-plan-name"
                    placeholder="e.g., Q1 Account Migration"
                    value={newPlanName}
                    onChange={(e) => setNewPlanName(e.target.value)}
                    autoFocus
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="new-plan-desc">Description (optional)</Label>
                  <Textarea
                    id="new-plan-desc"
                    placeholder="Describe what this deployment covers..."
                    rows={2}
                    value={newPlanDesc}
                    onChange={(e) => setNewPlanDesc(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setPlanDialogOpen(false)} disabled={addingToPlan}>
              Cancel
            </Button>
            <Button
              onClick={handleAddToPlan}
              disabled={addingToPlan || (!selectedPlanId && !newPlanName.trim())}
            >
              {addingToPlan ? (
                <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Adding...</>
              ) : (
                <><PackagePlus className="mr-1.5 h-3.5 w-3.5" /> Add to Plan</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
