'use client';

import { useState, useCallback, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft, BookOpen, Save, Loader2, Plus, Trash2, AlertCircle, Check
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useApi } from '@/hooks/useApi';
import { OrbitLoader } from '@/components/orbit-loader';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface Rulebook {
  id: string;
  component_type: string;
  title: string;
  system_prompt: string;
  rules: string;
  is_default: number;
  updated_at: string;
}

const TYPE_COLORS: Record<string, string> = {
  apex_class:    'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  apex_trigger:  'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  lwc:           'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  aura:          'bg-orange-500/10 text-orange-600 dark:text-orange-400',
  flow:          'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
};

const DEFAULT_ORDER = ['apex_class', 'apex_trigger', 'lwc', 'aura', 'flow'];

export default function RulebookPage() {
  const params = useParams();
  const orgId = params.orgId as string;
  const { apiFetch, isReady } = useApi();

  const [loading, setLoading] = useState(true);
  const [rulebooks, setRulebooks] = useState<Rulebook[]>([]);
  const [selectedType, setSelectedType] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState<Record<string, boolean>>({});

  // Add rulebook state
  const [addingNew, setAddingNew] = useState(false);
  const [newType, setNewType] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [addError, setAddError] = useState('');
  const [addLoading, setAddLoading] = useState(false);

  // Form state for editing
  const [editState, setEditState] = useState<Record<string, { system_prompt: string; rules: string }>>({});

  const fetchRulebooks = useCallback(async () => {
    try {
      const data = await apiFetch('/api/rulebook');
      const list: Rulebook[] = data.rulebooks || [];
      setRulebooks(list);

      // Initialize edit state
      const initEdit: Record<string, { system_prompt: string; rules: string }> = {};
      const initSavedAt: Record<string, string> = {};
      for (const rb of list) {
        initEdit[rb.component_type] = { system_prompt: rb.system_prompt || '', rules: rb.rules || '' };
        if (rb.updated_at) initSavedAt[rb.component_type] = rb.updated_at;
      }
      setEditState(initEdit);
      setSavedAt(initSavedAt);

      // Select first by default order
      if (!selectedType || !list.find(r => r.component_type === selectedType)) {
        const first = list.find(r => DEFAULT_ORDER.includes(r.component_type)) || list[0];
        if (first) setSelectedType(first.component_type);
      }
    } catch (e) {
      console.error('Failed to load rulebooks:', e);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, selectedType]);

  useEffect(() => {
    if (!isReady) return;
    fetchRulebooks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady]);

  const handleSave = async (componentType: string) => {
    const rb = rulebooks.find(r => r.component_type === componentType);
    if (!rb) return;
    const editData = editState[componentType];
    if (!editData) return;

    setSaving(true);
    try {
      await apiFetch(`/api/rulebook/${componentType}`, {
        method: 'PUT',
        body: JSON.stringify({ title: rb.title, systemPrompt: editData.system_prompt, rules: editData.rules }),
      });
      const now = new Date().toISOString();
      setSavedAt(prev => ({ ...prev, [componentType]: now }));
      setDirty(prev => ({ ...prev, [componentType]: false }));
      // Update local rulebook data
      setRulebooks(prev => prev.map(r =>
        r.component_type === componentType
          ? { ...r, system_prompt: editData.system_prompt, rules: editData.rules, updated_at: now }
          : r
      ));
      toast.success(`${rb.title} rulebook saved`);
    } catch (e: any) {
      toast.error('Failed to save', { description: e.message });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (componentType: string) => {
    const rb = rulebooks.find(r => r.component_type === componentType);
    if (!rb || rb.is_default) return;
    if (!confirm(`Delete "${rb.title}" rulebook? This cannot be undone.`)) return;

    try {
      await apiFetch(`/api/rulebook/${componentType}`, { method: 'DELETE' });
      setRulebooks(prev => prev.filter(r => r.component_type !== componentType));
      setEditState(prev => { const n = { ...prev }; delete n[componentType]; return n; });
      setSavedAt(prev => { const n = { ...prev }; delete n[componentType]; return n; });
      setDirty(prev => { const n = { ...prev }; delete n[componentType]; return n; });
      // Select a different rulebook
      const remaining = rulebooks.filter(r => r.component_type !== componentType);
      if (remaining.length > 0) setSelectedType(remaining[0].component_type);
      toast.success(`"${rb.title}" deleted`);
    } catch (e: any) {
      toast.error('Failed to delete', { description: e.message });
    }
  };

  const handleAddNew = async () => {
    setAddError('');
    if (!newType.trim()) { setAddError('Component type is required'); return; }
    if (!newTitle.trim()) { setAddError('Title is required'); return; }

    setAddLoading(true);
    try {
      const data = await apiFetch('/api/rulebook', {
        method: 'POST',
        body: JSON.stringify({ componentType: newType.trim(), title: newTitle.trim() }),
      });
      const rb: Rulebook = data.rulebook;
      setRulebooks(prev => [...prev, rb]);
      setEditState(prev => ({ ...prev, [rb.component_type]: { system_prompt: rb.system_prompt || '', rules: rb.rules || '' } }));
      setSavedAt(prev => ({ ...prev, [rb.component_type]: rb.updated_at }));
      setSelectedType(rb.component_type);
      setAddingNew(false);
      setNewType('');
      setNewTitle('');
      toast.success(`"${rb.title}" rulebook created`);
    } catch (e: any) {
      setAddError(e.message || 'Failed to create rulebook');
    } finally {
      setAddLoading(false);
    }
  };

  const updateField = (componentType: string, field: 'system_prompt' | 'rules', value: string) => {
    setEditState(prev => ({ ...prev, [componentType]: { ...prev[componentType], [field]: value } }));
    setDirty(prev => ({ ...prev, [componentType]: true }));
  };

  const formatDate = (iso: string) => {
    try { return new Date(iso).toLocaleString(); }
    catch { return iso; }
  };

  if (loading) {
    return <div className="flex justify-center items-center h-64"><OrbitLoader size="md" text="Loading rulebooks..." /></div>;
  }

  // Sort: defaults in DEFAULT_ORDER order, then custom alphabetically
  const sortedRulebooks = [
    ...DEFAULT_ORDER.map(t => rulebooks.find(r => r.component_type === t)).filter(Boolean) as Rulebook[],
    ...rulebooks.filter(r => !r.is_default).sort((a, b) => a.title.localeCompare(b.title)),
  ];

  const selectedRulebook = rulebooks.find(r => r.component_type === selectedType);
  const selectedEdit = editState[selectedType];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6">
      <Link href={`/orgs/${orgId}`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-5">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Org
      </Link>

      <div className="mb-5">
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
          <BookOpen className="h-6 w-6 text-primary" />
          Conversion Rulebook
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Define system prompts and conversion rules per component type. These are injected into LLM prompts during code conversion.
        </p>
      </div>

      <div className="flex gap-0 border border-border/60 rounded-xl overflow-hidden min-h-[560px]">
        {/* Sidebar */}
        <div className="w-56 shrink-0 border-r border-border/60 bg-muted/20 flex flex-col">
          <div className="p-2 space-y-0.5 flex-1">
            {sortedRulebooks.map(rb => {
              const color = TYPE_COLORS[rb.component_type] || 'bg-gray-500/10 text-gray-600 dark:text-gray-400';
              const isDirty = dirty[rb.component_type];
              const isSelected = selectedType === rb.component_type;
              return (
                <button
                  key={rb.component_type}
                  type="button"
                  onClick={() => { setSelectedType(rb.component_type); setAddingNew(false); }}
                  className={cn(
                    'w-full text-left px-3 py-2.5 rounded-lg transition-colors flex items-center justify-between gap-2 group',
                    isSelected
                      ? 'bg-background shadow-sm border border-border/60'
                      : 'hover:bg-background/60'
                  )}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{rb.title}</p>
                    <span className={cn('text-[10px] px-1.5 py-0.5 rounded-full font-medium', color)}>
                      {rb.component_type}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {isDirty && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" title="Unsaved changes" />}
                    {!rb.is_default && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleDelete(rb.component_type); }}
                        className="opacity-0 group-hover:opacity-100 text-destructive hover:text-destructive/80 transition-opacity"
                        title="Delete"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Add Rulebook */}
          <div className="p-2 border-t border-border/60">
            <button
              type="button"
              onClick={() => { setAddingNew(true); setSelectedType(''); }}
              className={cn(
                'w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors',
                addingNew
                  ? 'bg-background shadow-sm border border-border/60 text-primary'
                  : 'hover:bg-background/60 text-muted-foreground hover:text-foreground'
              )}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Rulebook
            </button>
          </div>
        </div>

        {/* Right panel */}
        <div className="flex-1 min-w-0 p-5 overflow-y-auto">
          {addingNew ? (
            <div className="space-y-4 max-w-lg">
              <div>
                <h2 className="text-base font-semibold">New Rulebook</h2>
                <p className="text-xs text-muted-foreground mt-0.5">Create a custom rulebook for a new component type.</p>
              </div>
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Component Type <span className="text-muted-foreground">(slug, e.g. vf_page)</span></Label>
                  <Input
                    className="text-sm"
                    value={newType}
                    onChange={e => { setNewType(e.target.value); setAddError(''); }}
                    placeholder="e.g. vf_page, batch_apex"
                    autoFocus
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Display Title</Label>
                  <Input
                    className="text-sm"
                    value={newTitle}
                    onChange={e => { setNewTitle(e.target.value); setAddError(''); }}
                    placeholder="e.g. Visualforce Page"
                    onKeyDown={e => e.key === 'Enter' && handleAddNew()}
                  />
                </div>
                {addError && (
                  <div className="flex items-center gap-1.5 text-xs text-destructive">
                    <AlertCircle className="h-3.5 w-3.5" />
                    {addError}
                  </div>
                )}
                <div className="flex gap-2">
                  <Button size="sm" onClick={handleAddNew} disabled={addLoading}>
                    {addLoading ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />Creating...</> : 'Create'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => { setAddingNew(false); setNewType(''); setNewTitle(''); setAddError(''); }}>
                    Cancel
                  </Button>
                </div>
              </div>
            </div>
          ) : selectedRulebook && selectedEdit ? (
            <div className="space-y-5">
              {/* Panel header */}
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-base font-semibold flex items-center gap-2">
                    {selectedRulebook.title}
                    {selectedRulebook.is_default ? (
                      <Badge variant="outline" className="text-[10px]">Default</Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-600">Custom</Badge>
                    )}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    component_type: <code className="bg-muted px-1 py-0.5 rounded text-[10px]">{selectedRulebook.component_type}</code>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {savedAt[selectedType] && !dirty[selectedType] && (
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <Check className="h-3 w-3 text-emerald-500" />
                      Saved {formatDate(savedAt[selectedType])}
                    </span>
                  )}
                  <Button size="sm" onClick={() => handleSave(selectedType)} disabled={saving || !dirty[selectedType]}>
                    {saving ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />Saving...</> : <><Save className="h-3.5 w-3.5 mr-1.5" />Save</>}
                  </Button>
                </div>
              </div>

              {/* System Prompt */}
              <div className="space-y-1.5">
                <div>
                  <Label className="text-xs font-medium">System Prompt</Label>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Sets the AI role and high-level instructions for this component type. Prepended to every conversion prompt.
                  </p>
                </div>
                <Textarea
                  className="text-xs resize-none font-mono leading-relaxed"
                  rows={8}
                  value={selectedEdit.system_prompt}
                  onChange={e => updateField(selectedType, 'system_prompt', e.target.value)}
                  placeholder={`e.g. You are an expert Salesforce to Dynamics 365 migration engineer. Convert ${selectedRulebook.title} to...`}
                />
              </div>

              {/* Conversion Rules */}
              <div className="space-y-1.5">
                <div>
                  <Label className="text-xs font-medium">Conversion Rules</Label>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Mandatory rules always injected into prompts. Use numbered or bulleted lines — one rule per line.
                  </p>
                </div>
                <Textarea
                  className="text-xs resize-none font-mono leading-relaxed"
                  rows={16}
                  value={selectedEdit.rules}
                  onChange={e => updateField(selectedType, 'rules', e.target.value)}
                  placeholder={`1. Rule one\n2. Rule two\n3. Rule three`}
                />
              </div>

              {/* Footer save row */}
              <div className="flex items-center justify-between pt-1 border-t border-border/40">
                <span className="text-[11px] text-muted-foreground">
                  {dirty[selectedType] ? <span className="text-amber-500">Unsaved changes</span> : savedAt[selectedType] ? `Last saved: ${formatDate(savedAt[selectedType])}` : 'Not yet saved'}
                </span>
                <Button size="sm" onClick={() => handleSave(selectedType)} disabled={saving || !dirty[selectedType]}>
                  {saving ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />Saving...</> : <><Save className="h-3.5 w-3.5 mr-1.5" />Save Changes</>}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-64 text-center gap-3">
              <BookOpen className="h-10 w-10 text-muted-foreground/30" />
              <p className="text-sm text-muted-foreground">Select a rulebook from the sidebar to edit it.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
