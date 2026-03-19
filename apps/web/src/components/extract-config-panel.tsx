'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { cn } from '@/lib/utils';
import {
  Settings2, Check, X, Search, ChevronDown, ChevronUp,
  Pencil, Save, RotateCcw, Database, Code2, Zap, Workflow,
  Component, Flame, ShieldCheck, Loader2, Info, CheckSquare2,
  Square, Plus,
} from 'lucide-react';
import { toast } from 'sonner';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ExtractConfig {
  componentTypes: {
    objects: boolean;
    apexClasses: boolean;
    triggers: boolean;
    flows: boolean;
    lwc: boolean;
    aura: boolean;
    validationRules: boolean;
  };
  objectFilter: {
    mode: 'all' | 'selected';
    selectedObjects: string[];
  };
  savedAt?: string;
}

const DEFAULT_CONFIG: ExtractConfig = {
  componentTypes: {
    objects: true,
    apexClasses: true,
    triggers: true,
    flows: true,
    lwc: true,
    aura: true,
    validationRules: true,
  },
  objectFilter: { mode: 'all', selectedObjects: [] },
};

// ─── Component type definitions ───────────────────────────────────────────────

const COMPONENT_TYPES = [
  {
    key: 'objects' as const,
    label: 'Objects & Fields',
    icon: Database,
    color: 'text-blue-500',
    bg: 'bg-blue-500/10',
    description: 'Custom and standard objects with all fields, relationships, and metadata',
  },
  {
    key: 'apexClasses' as const,
    label: 'Apex Classes',
    icon: Code2,
    color: 'text-violet-500',
    bg: 'bg-violet-500/10',
    description: 'Server-side Apex code classes used for business logic and integrations',
  },
  {
    key: 'triggers' as const,
    label: 'Apex Triggers',
    icon: Zap,
    color: 'text-amber-500',
    bg: 'bg-amber-500/10',
    description: 'Triggers that execute automatically on record create, update, or delete',
  },
  {
    key: 'flows' as const,
    label: 'Flows',
    icon: Workflow,
    color: 'text-emerald-500',
    bg: 'bg-emerald-500/10',
    description: 'Automation flows — Screen, Record-Triggered, Scheduled, and Auto-launched',
  },
  {
    key: 'lwc' as const,
    label: 'LWC Components',
    icon: Component,
    color: 'text-purple-500',
    bg: 'bg-purple-500/10',
    description: 'Lightning Web Components — modern standards-based Salesforce UI framework',
  },
  {
    key: 'aura' as const,
    label: 'Aura Components',
    icon: Flame,
    color: 'text-orange-500',
    bg: 'bg-orange-500/10',
    description: 'Aura components — older Salesforce UI framework still used in many orgs',
  },
  {
    key: 'validationRules' as const,
    label: 'Validation Rules',
    icon: ShieldCheck,
    color: 'text-rose-500',
    bg: 'bg-rose-500/10',
    description: 'Rules that enforce data quality by preventing invalid records from being saved',
  },
] as const;

// ─── Object bundles for quick-add ─────────────────────────────────────────────

interface BundleColorScheme {
  border: string;
  bg: string;
  header: string;
  button: string;
}

interface BundleCategory {
  name: string;
  emoji: string;
  purpose: string;
  objects: string[];
}

interface ObjectBundle {
  id: string;
  label: string;
  emoji: string;
  description: string;
  colorScheme: BundleColorScheme;
  categories: BundleCategory[];
}

const OBJECT_BUNDLES: ObjectBundle[] = [
  {
    id: 'sales-cloud',
    label: 'Sales Cloud',
    emoji: '🔵',
    description: 'Core lead-to-cash objects',
    colorScheme: {
      border: 'border-blue-200/80 dark:border-blue-700/40',
      bg: 'bg-blue-50/40 dark:bg-blue-900/10',
      header: 'bg-blue-100/60 dark:bg-blue-900/20',
      button: 'border-blue-300 text-blue-700 hover:bg-blue-100 dark:border-blue-700 dark:text-blue-300 dark:hover:bg-blue-900/30',
    },
    categories: [
      {
        name: 'Lead Management',
        emoji: '🧲',
        purpose: 'Capture & qualify prospects',
        objects: ['Lead', 'Campaign', 'CampaignMember'],
      },
      {
        name: 'Account & Contact',
        emoji: '🏢',
        purpose: 'Who you sell to',
        objects: ['Account', 'Contact', 'AccountContactRelation', 'AccountTeamMember'],
      },
      {
        name: 'Opportunity & Deals',
        emoji: '💼',
        purpose: 'Revenue lifecycle',
        objects: ['Opportunity', 'OpportunityLineItem', 'Pricebook2', 'Product2', 'Quote', 'QuoteLineItem', 'OpportunityTeamMember'],
      },
      {
        name: 'Activities & Engagement',
        emoji: '📅',
        purpose: 'Sales execution',
        objects: ['Task', 'Event', 'EmailMessage'],
      },
      {
        name: 'Sales Performance',
        emoji: '📊',
        purpose: 'Pipeline visibility',
        objects: ['ForecastingQuota', 'Territory2'],
      },
    ],
  },
  {
    id: 'service-cloud',
    label: 'Service Cloud',
    emoji: '🟢',
    description: 'Core customer support objects',
    colorScheme: {
      border: 'border-emerald-200/80 dark:border-emerald-700/40',
      bg: 'bg-emerald-50/40 dark:bg-emerald-900/10',
      header: 'bg-emerald-100/60 dark:bg-emerald-900/20',
      button: 'border-emerald-300 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-700 dark:text-emerald-300 dark:hover:bg-emerald-900/30',
    },
    categories: [
      {
        name: 'Case Management',
        emoji: '🎧',
        purpose: 'Customer issues & requests',
        objects: ['Case', 'CaseComment', 'CaseFeed', 'CaseTeamMember'],
      },
      {
        name: 'Customer & Entitlement',
        emoji: '🙋',
        purpose: 'Who gets support & how',
        objects: ['Account', 'Contact', 'Entitlement', 'CaseMilestone'],
      },
      {
        name: 'Knowledge & Self-Service',
        emoji: '📚',
        purpose: 'Deflection & faster resolution',
        objects: ['Knowledge__kav', 'KnowledgeArticleVersion', 'Topic'],
      },
      {
        name: 'Field Service',
        emoji: '🔧',
        purpose: 'On-site support',
        objects: ['WorkOrder', 'WorkOrderLineItem', 'ServiceAppointment', 'ServiceResource', 'Asset'],
      },
      {
        name: 'Digital Engagement',
        emoji: '💬',
        purpose: 'Multi-channel support',
        objects: ['LiveChatTranscript', 'MessagingSession', 'SocialPersona', 'VoiceCall'],
      },
      {
        name: 'Activities & Communication',
        emoji: '📝',
        purpose: 'Agent productivity',
        objects: ['Task', 'Event', 'EmailMessage', 'FeedItem'],
      },
    ],
  },
];

// ─── Props ───────────────────────────────────────────────────────────────────

interface ExtractConfigPanelProps {
  orgId: string;
  apiFetch: (url: string, opts?: any) => Promise<any>;
  existingObjectNames?: string[];
}

// ─── Component ───────────────────────────────────────────────────────────────

export function ExtractConfigPanel({ orgId, apiFetch, existingObjectNames = [] }: ExtractConfigPanelProps) {
  const [saved, setSaved] = useState<ExtractConfig>(DEFAULT_CONFIG);
  const [draft, setDraft] = useState<ExtractConfig>(DEFAULT_CONFIG);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [hasConfig, setHasConfig] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  // Object search/select
  const [objectInput, setObjectInput] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);

  // Bundle expand state
  const [expandedBundle, setExpandedBundle] = useState<string | null>(null);

  // ─── Load ───────────────────────────────────────────────────────────────────

  useEffect(() => {
    let active = true;
    apiFetch(`/api/orgs/${orgId}/extract-config`)
      .then((data: any) => {
        if (!active) return;
        if (data?.config) {
          const loaded: ExtractConfig = { ...DEFAULT_CONFIG, ...data.config };
          setSaved(loaded);
          setDraft(loaded);
          setHasConfig(true);
        } else {
          // No config yet — start in edit mode so user configures before extracting
          setIsEditing(true);
        }
      })
      .catch(() => { if (active) setIsEditing(true); })
      .finally(() => { if (active) setIsLoading(false); });
    return () => { active = false; };
  }, [orgId]);

  // ─── Actions ─────────────────────────────────────────────────────────────────

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const toSave: ExtractConfig = { ...draft, savedAt: new Date().toISOString() };
      await apiFetch(`/api/orgs/${orgId}/extract-config`, {
        method: 'PUT',
        body: JSON.stringify({ config: toSave }),
      });
      setSaved(toSave);
      setHasConfig(true);
      setIsEditing(false);
      toast.success('Extract configuration saved');
    } catch (err: any) {
      toast.error('Failed to save configuration', { description: err?.message });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setDraft(saved);
    setIsEditing(false);
    setObjectInput('');
    setShowDropdown(false);
    setExpandedBundle(null);
  };

  // ─── Bundle helpers ───────────────────────────────────────────────────────

  const addBundleObjects = (objects: string[]) => {
    setDraft((prev) => {
      const existing = new Set(prev.objectFilter.selectedObjects);
      const newItems = objects.filter((o) => !existing.has(o));
      if (newItems.length === 0) return prev;
      return {
        ...prev,
        objectFilter: {
          ...prev.objectFilter,
          selectedObjects: [...prev.objectFilter.selectedObjects, ...newItems],
        },
      };
    });
  };

  // ─── Component type toggles ───────────────────────────────────────────────

  const toggleType = (key: keyof ExtractConfig['componentTypes']) => {
    setDraft((prev) => ({
      ...prev,
      componentTypes: { ...prev.componentTypes, [key]: !prev.componentTypes[key] },
    }));
  };

  const allSelected = COMPONENT_TYPES.every((c) => draft.componentTypes[c.key]);
  const noneSelected = COMPONENT_TYPES.every((c) => !draft.componentTypes[c.key]);

  const selectAll = () =>
    setDraft((prev) => ({
      ...prev,
      componentTypes: Object.fromEntries(COMPONENT_TYPES.map((c) => [c.key, true])) as ExtractConfig['componentTypes'],
    }));

  const selectNone = () =>
    setDraft((prev) => ({
      ...prev,
      componentTypes: Object.fromEntries(COMPONENT_TYPES.map((c) => [c.key, false])) as ExtractConfig['componentTypes'],
    }));

  // ─── Object filter ────────────────────────────────────────────────────────

  const addObject = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setDraft((prev) => {
      if (prev.objectFilter.selectedObjects.includes(trimmed)) return prev;
      return {
        ...prev,
        objectFilter: { ...prev.objectFilter, selectedObjects: [...prev.objectFilter.selectedObjects, trimmed] },
      };
    });
    setObjectInput('');
    setShowDropdown(false);
  };

  const removeObject = (name: string) =>
    setDraft((prev) => ({
      ...prev,
      objectFilter: {
        ...prev.objectFilter,
        selectedObjects: prev.objectFilter.selectedObjects.filter((o) => o !== name),
      },
    }));

  const handleObjectKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && objectInput.trim()) { e.preventDefault(); addObject(objectInput); }
    if (e.key === 'Escape') { setShowDropdown(false); setObjectInput(''); }
  };

  const filteredSuggestions = existingObjectNames.filter(
    (o) => o.toLowerCase().includes(objectInput.toLowerCase()) && !draft.objectFilter.selectedObjects.includes(o)
  );

  // ─── Display helpers ──────────────────────────────────────────────────────

  const display = isEditing ? draft : saved;
  const enabledCount = COMPONENT_TYPES.filter((c) => display.componentTypes[c.key]).length;

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="mb-6 rounded-xl border border-border/60 bg-card overflow-hidden">

      {/* ── Header ── */}
      <div
        className={cn(
          'flex items-center justify-between px-4 py-3 bg-muted/30 border-b border-border/40',
          !isEditing && 'cursor-pointer select-none'
        )}
        onClick={() => { if (!isEditing) setCollapsed((v) => !v); }}
      >
        <div className="flex items-center gap-2.5">
          <Settings2 className="h-4 w-4 text-muted-foreground shrink-0" />
          <span className="text-sm font-semibold">Extract Configuration</span>

          {!isLoading && (
            hasConfig ? (
              <Badge variant="secondary" className="text-xs font-normal gap-1">
                {enabledCount}/{COMPONENT_TYPES.length} types
                {display.objectFilter.mode === 'selected' && display.objectFilter.selectedObjects.length > 0 &&
                  `, ${display.objectFilter.selectedObjects.length} objects`}
              </Badge>
            ) : (
              <Badge className="text-xs font-normal border-amber-300 bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-400">
                Setup required
              </Badge>
            )
          )}
        </div>

        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          {hasConfig && !isEditing && (
            <Button
              size="sm" variant="ghost"
              className="h-7 px-2.5 text-xs gap-1.5"
              onClick={() => { setIsEditing(true); setCollapsed(false); }}
            >
              <Pencil className="h-3 w-3" /> Edit
            </Button>
          )}
          {!isEditing && (
            <button className="p-1 text-muted-foreground hover:text-foreground transition-colors">
              {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
            </button>
          )}
        </div>
      </div>

      {/* ── Body ── */}
      {!collapsed && (
        <div className="p-4 sm:p-5">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading configuration…
            </div>
          ) : (
            <div className="space-y-5">

              {/* First-time setup banner */}
              {!hasConfig && (
                <Alert className="border-blue-200 bg-blue-50/50 dark:bg-blue-900/10 py-2.5">
                  <Info className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                  <AlertDescription className="text-xs text-blue-700 dark:text-blue-400 ml-1">
                    Choose which metadata types to extract before running extraction. You can update this anytime to add or remove components.
                  </AlertDescription>
                </Alert>
              )}

              {/* ── Metadata types ── */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Metadata types</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">Select which components to extract from Salesforce</p>
                  </div>
                  {isEditing && (
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm" variant="ghost"
                        className="h-6 px-2 text-[11px] gap-1"
                        onClick={selectAll} disabled={allSelected}
                      >
                        <CheckSquare2 className="h-3 w-3" /> All
                      </Button>
                      <Button
                        size="sm" variant="ghost"
                        className="h-6 px-2 text-[11px] gap-1"
                        onClick={selectNone} disabled={noneSelected}
                      >
                        <Square className="h-3 w-3" /> None
                      </Button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                  {COMPONENT_TYPES.map(({ key, label, icon: Icon, color, bg, description }) => {
                    const checked = display.componentTypes[key];
                    return (
                      <div
                        key={key}
                        className={cn(
                          'flex items-start gap-3 rounded-lg border p-3 transition-all',
                          isEditing ? 'cursor-pointer hover:bg-muted/40' : 'cursor-default',
                          checked
                            ? 'border-emerald-300/70 bg-emerald-50/40 dark:border-emerald-700/40 dark:bg-emerald-900/10'
                            : 'border-border/40 bg-muted/10 opacity-50'
                        )}
                        onClick={() => isEditing && toggleType(key)}
                      >
                        {/* Checkbox indicator */}
                        <div className="mt-0.5 shrink-0">
                          <div className={cn(
                            'h-4 w-4 rounded border-2 flex items-center justify-center transition-colors',
                            checked
                              ? 'border-emerald-600 bg-emerald-600'
                              : 'border-muted-foreground/30 bg-background'
                          )}>
                            {checked && <Check className="h-2.5 w-2.5 text-white stroke-[3]" />}
                          </div>
                        </div>

                        {/* Label + description */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <div className={cn('flex items-center justify-center h-5 w-5 rounded shrink-0', bg)}>
                              <Icon className={cn('h-3 w-3', color)} />
                            </div>
                            <span className="text-xs font-semibold truncate">{label}</span>
                          </div>
                          <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-2">{description}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* ── Object scope (only shown when Objects type is enabled) ── */}
              {display.componentTypes.objects && (
                <div className="border-t border-border/40 pt-5">
                  <div className="mb-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Object scope</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">Choose which Salesforce objects to include in extraction</p>
                  </div>

                  {/* Mode picker */}
                  <div className="flex flex-wrap gap-2 mb-4">
                    {(['all', 'selected'] as const).map((mode) => {
                      const active = display.objectFilter.mode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          disabled={!isEditing}
                          onClick={() => isEditing && setDraft((prev) => ({
                            ...prev, objectFilter: { ...prev.objectFilter, mode },
                          }))}
                          className={cn(
                            'flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium transition-all',
                            active ? 'border-primary bg-primary/10 text-primary' : 'border-border/50 text-muted-foreground',
                            isEditing && !active && 'hover:bg-muted/50 cursor-pointer',
                            !isEditing && 'cursor-default'
                          )}
                        >
                          <div className={cn(
                            'h-4 w-4 rounded-full border-2 flex items-center justify-center shrink-0',
                            active ? 'border-primary' : 'border-muted-foreground/30'
                          )}>
                            {active && <div className="h-2 w-2 rounded-full bg-primary" />}
                          </div>
                          <span>{mode === 'all' ? 'All objects' : 'Selected objects only'}</span>
                          {mode === 'all' && (
                            <span className="text-[10px] text-muted-foreground">(recommended for first extraction)</span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Selected objects area */}
                  {display.objectFilter.mode === 'selected' && (
                    <div className="space-y-3">
                      {isEditing && (
                        <>
                          {/* ── Quick-add bundles ── */}
                          <div>
                            <p className="text-[11px] font-medium text-muted-foreground mb-2 uppercase tracking-wide">Quick-add bundles</p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {OBJECT_BUNDLES.map((bundle) => {
                                const isExpanded = expandedBundle === bundle.id;
                                const uniqueObjects = Array.from(new Set(bundle.categories.flatMap((c) => c.objects)));
                                const remaining = uniqueObjects.filter((o) => !draft.objectFilter.selectedObjects.includes(o)).length;

                                return (
                                  <div
                                    key={bundle.id}
                                    className={cn('rounded-lg border overflow-hidden', bundle.colorScheme.border, bundle.colorScheme.bg)}
                                  >
                                    {/* Bundle header */}
                                    <div className={cn('flex items-center justify-between px-3 py-2 gap-2', bundle.colorScheme.header)}>
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span className="text-sm leading-none">{bundle.emoji}</span>
                                        <div className="min-w-0">
                                          <p className="text-xs font-semibold leading-tight">{bundle.label}</p>
                                          <p className="text-[10px] text-muted-foreground leading-tight mt-0.5">{bundle.description}</p>
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          disabled={remaining === 0}
                                          onClick={() => addBundleObjects(uniqueObjects)}
                                          className={cn(
                                            'flex items-center gap-1 h-6 px-2 rounded border text-[10px] font-medium transition-colors',
                                            remaining === 0
                                              ? 'border-border/30 text-muted-foreground/50 cursor-default'
                                              : bundle.colorScheme.button
                                          )}
                                        >
                                          {remaining === 0 ? (
                                            <Check className="h-2.5 w-2.5 shrink-0" />
                                          ) : (
                                            <Plus className="h-2.5 w-2.5 shrink-0" />
                                          )}
                                          {remaining === 0 ? 'All added' : `Add all ${uniqueObjects.length}`}
                                        </button>
                                        <button
                                          type="button"
                                          className="p-0.5 text-muted-foreground hover:text-foreground transition-colors"
                                          onClick={() => setExpandedBundle(isExpanded ? null : bundle.id)}
                                          title={isExpanded ? 'Collapse categories' : 'Expand categories'}
                                        >
                                          {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                        </button>
                                      </div>
                                    </div>

                                    {/* Expandable categories */}
                                    {isExpanded && (
                                      <div className="divide-y divide-border/20">
                                        {bundle.categories.map((cat) => {
                                          const catRemaining = cat.objects.filter((o) => !draft.objectFilter.selectedObjects.includes(o)).length;
                                          return (
                                            <div key={cat.name} className="flex items-center gap-2 px-3 py-1.5">
                                              <span className="text-xs leading-none shrink-0">{cat.emoji}</span>
                                              <div className="flex-1 min-w-0">
                                                <span className="text-[11px] font-medium truncate block">{cat.name}</span>
                                                <span className="text-[10px] text-muted-foreground truncate block">{cat.purpose}</span>
                                              </div>
                                              <div className="flex items-center gap-1.5 shrink-0">
                                                <span className="text-[10px] text-muted-foreground">
                                                  {cat.objects.length} obj{cat.objects.length !== 1 ? 's' : ''}
                                                </span>
                                                <button
                                                  type="button"
                                                  disabled={catRemaining === 0}
                                                  onClick={() => catRemaining > 0 && addBundleObjects(cat.objects)}
                                                  className={cn(
                                                    'h-5 min-w-[36px] px-1.5 rounded border text-[10px] font-medium transition-colors',
                                                    catRemaining === 0
                                                      ? 'border-border/30 text-muted-foreground/40 cursor-default'
                                                      : 'border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/50'
                                                  )}
                                                >
                                                  {catRemaining === 0 ? '✓' : `+ ${catRemaining}`}
                                                </button>
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          {/* ── Search input ── */}
                          <div className="relative">
                            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                            <Input
                              className="h-9 pl-8 text-xs pr-4"
                              placeholder={
                                existingObjectNames.length > 0
                                  ? 'Search from previous extraction or type API name (e.g. Account)…'
                                  : 'Type object API name (e.g. Account, MyObject__c) and press Enter…'
                              }
                              value={objectInput}
                              onChange={(e) => {
                                const val = e.target.value;
                                setObjectInput(val);
                                setShowDropdown(val.trim().length > 0);
                              }}
                              onKeyDown={handleObjectKeyDown}
                              onBlur={() => setTimeout(() => setShowDropdown(false), 150)}
                            />

                            {/* Dropdown suggestions — only when user has typed something */}
                            {showDropdown && objectInput.trim().length > 0 && (
                              <div className="absolute top-full mt-1 left-0 right-0 z-30 rounded-md border border-border bg-popover shadow-lg overflow-hidden">
                                <div className="max-h-52 overflow-y-auto">
                                  {filteredSuggestions.length > 0 ? (
                                    <>
                                      {existingObjectNames.length > 0 && (
                                        <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground bg-muted/30 border-b border-border/40">
                                          From previous extraction
                                        </div>
                                      )}
                                      {filteredSuggestions.slice(0, 25).map((name) => (
                                        <button
                                          key={name}
                                          type="button"
                                          className="w-full text-left px-3 py-2 text-xs font-mono hover:bg-muted transition-colors"
                                          onMouseDown={(e) => { e.preventDefault(); addObject(name); }}
                                        >
                                          {name}
                                        </button>
                                      ))}
                                    </>
                                  ) : objectInput.trim() ? (
                                    <button
                                      type="button"
                                      className="w-full text-left px-3 py-2 text-xs hover:bg-muted transition-colors"
                                      onMouseDown={(e) => { e.preventDefault(); addObject(objectInput); }}
                                    >
                                      Add <span className="font-mono font-semibold">{objectInput.trim()}</span>
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            )}
                          </div>
                        </>
                      )}

                      {/* Selected objects chips */}
                      {display.objectFilter.selectedObjects.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {display.objectFilter.selectedObjects.map((name) => (
                            <Badge
                              key={name}
                              variant="secondary"
                              className="text-xs font-mono gap-1 pl-2 pr-1 py-0.5 h-6"
                            >
                              {name}
                              {isEditing && (
                                <button
                                  type="button"
                                  className="ml-0.5 rounded-sm hover:text-destructive transition-colors"
                                  onClick={() => removeObject(name)}
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        isEditing ? (
                          <p className="text-xs text-muted-foreground italic">
                            No objects selected — use a bundle above or type an API name and press Enter.
                          </p>
                        ) : (
                          <p className="text-xs text-muted-foreground italic">No objects selected (all objects will be skipped).</p>
                        )
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ── Save / Cancel ── */}
              {isEditing && (
                <div className="flex items-center justify-between gap-3 border-t border-border/40 pt-4">
                  <div className="text-[11px] text-muted-foreground">
                    {saved.savedAt
                      ? `Last saved: ${new Date(saved.savedAt).toLocaleString()}`
                      : 'Not yet saved'}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {hasConfig && (
                      <Button size="sm" variant="ghost" className="h-8 px-3 text-xs gap-1.5" onClick={handleCancel} disabled={isSaving}>
                        <RotateCcw className="h-3 w-3" /> Cancel
                      </Button>
                    )}
                    <Button size="sm" className="h-8 px-4 text-xs gap-1.5" onClick={handleSave} disabled={isSaving}>
                      {isSaving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                      {isSaving ? 'Saving…' : 'Save configuration'}
                    </Button>
                  </div>
                </div>
              )}

            </div>
          )}
        </div>
      )}
    </div>
  );
}
