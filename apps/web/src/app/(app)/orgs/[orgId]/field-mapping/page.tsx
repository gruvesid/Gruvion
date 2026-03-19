'use client';

import { useState, useCallback, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft, Database, RefreshCw, Download, ChevronDown, ChevronRight,
  Search, Loader2, AlertCircle, CheckCircle2, Package
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { useApi } from '@/hooks/useApi';
import { OrbitLoader } from '@/components/orbit-loader';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface FieldEntry {
  Salesforce_Field_Label: string;
  Salesforce_API_Name: string;
  Salesforce_Data_Type: string;
  Dynamics_Field_Name: string;
  Dynamics_API_Name: string;
  Dynamics_Data_Type: string;
}

interface ObjectEntry {
  Dynamics_Object: string;
  fields: FieldEntry[];
}

interface FieldMappingData {
  _fetched_at: string;
  _total_objects: number;
  _total_fields: number;
  objects: Record<string, ObjectEntry>;
}

export default function FieldMappingPage() {
  const params = useParams();
  const orgId = params.orgId as string;
  const { apiFetch, isReady } = useApi();

  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [data, setData] = useState<FieldMappingData | null>(null);
  const [expandedObjects, setExpandedObjects] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');

  const loadStored = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/orgs/${orgId}/field-mapping`);
      const mapping = res.mapping;
      if (mapping && typeof mapping === 'object' && (mapping as any).objects) {
        setData(mapping as FieldMappingData);
      }
    } catch (e: any) {
      console.error('Failed to load stored field mapping:', e);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, orgId]);

  useEffect(() => {
    if (!isReady) return;
    loadStored();
  }, [isReady, loadStored]);

  const handleFetch = async () => {
    setFetching(true);
    setFetchError(null);
    try {
      const res = await apiFetch(`/api/orgs/${orgId}/field-mapping/fetch`, { method: 'POST' });
      if (res.objects) {
        setData(res as FieldMappingData);
        setExpandedObjects(new Set());
        setFetchError(null);
        toast.success(`Fetched ${res._total_objects} objects, ${res._total_fields} fields from Fabric SQL`);
      } else if (res.error) {
        setFetchError(res.error);
        toast.error('Fetch failed', { description: res.error });
      } else {
        setFetchError('Unexpected response from Fabric SQL');
        toast.error('Unexpected response from Fabric SQL');
      }
    } catch (e: any) {
      const msg = e.message || 'Unknown error';
      setFetchError(msg);
      toast.error('Fetch failed', { description: msg });
    } finally {
      setFetching(false);
    }
  };

  const handleDownload = () => {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '00_field_mapping.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleObject = (key: string) => {
    setExpandedObjects(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (loading) {
    return <div className="flex justify-center items-center h-64"><OrbitLoader size="md" text="Loading field mapping..." /></div>;
  }

  const objectEntries = data
    ? Object.entries(data.objects).filter(([key]) =>
        !search || key.toLowerCase().includes(search.toLowerCase()) ||
        data.objects[key].Dynamics_Object?.toLowerCase().includes(search.toLowerCase())
      )
    : [];

  const formatDate = (iso: string) => {
    try { return new Date(iso).toLocaleString(); }
    catch { return iso; }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6">
      <Link href={`/orgs/${orgId}`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-5">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Org
      </Link>

      {/* Header */}
      <div className="flex items-start justify-between mb-6 gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
            <Database className="h-6 w-6 text-primary" />
            Field Mapping
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Fetch Salesforce → Dynamics 365 field mappings from Microsoft Fabric SQL and download as JSON.
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <Button
            onClick={handleFetch}
            disabled={fetching}
            size="sm"
          >
            {fetching
              ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />Fetching...</>
              : <><RefreshCw className="h-3.5 w-3.5 mr-1.5" />Fetch from Fabric SQL</>
            }
          </Button>
          {data && (
            <Button variant="outline" size="sm" onClick={handleDownload}>
              <Download className="h-3.5 w-3.5 mr-1.5" />
              Download JSON
            </Button>
          )}
        </div>
      </div>

      {/* Stats bar */}
      {data ? (
        <div className="grid grid-cols-3 gap-3 mb-5">
          <Card className="border-border/60">
            <CardContent className="p-4 flex items-center gap-3">
              <Package className="h-8 w-8 text-primary/60 shrink-0" />
              <div>
                <p className="text-2xl font-bold text-primary">{data._total_objects}</p>
                <p className="text-xs text-muted-foreground">Objects</p>
              </div>
            </CardContent>
          </Card>
          <Card className="border-border/60">
            <CardContent className="p-4 flex items-center gap-3">
              <Database className="h-8 w-8 text-emerald-500/60 shrink-0" />
              <div>
                <p className="text-2xl font-bold text-emerald-500">{data._total_fields}</p>
                <p className="text-xs text-muted-foreground">Field Mappings</p>
              </div>
            </CardContent>
          </Card>
          <Card className="border-border/60">
            <CardContent className="p-4 flex items-center gap-3">
              <CheckCircle2 className="h-8 w-8 text-blue-500/60 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-blue-500">{formatDate(data._fetched_at)}</p>
                <p className="text-xs text-muted-foreground">Last Fetched</p>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : (
        <Card className="border-border/60 border-dashed mb-5">
          <CardContent className="py-12 flex flex-col items-center justify-center text-center gap-3">
            <AlertCircle className={cn("h-10 w-10", fetchError ? "text-destructive/60" : "text-muted-foreground/40")} />
            <div>
              <p className="text-sm font-medium">{fetchError ? 'Fetch failed' : 'No field mapping data yet'}</p>
              {fetchError ? (
                <p className="text-xs text-destructive mt-1 max-w-lg">{fetchError}</p>
              ) : (
                <p className="text-xs text-muted-foreground mt-0.5">
                  Click <strong>Fetch from Fabric SQL</strong> to pull the latest mapping from
                  <code className="mx-1 text-[10px] bg-muted px-1 py-0.5 rounded">raw.sf_to_dv_column_mapping</code>
                </p>
              )}
            </div>
            <Button onClick={handleFetch} disabled={fetching} size="sm" className="mt-1" variant={fetchError ? "outline" : "default"}>
              {fetching ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />Fetching...</> : <><RefreshCw className="h-3.5 w-3.5 mr-1.5" />{fetchError ? 'Retry' : 'Fetch from Fabric SQL'}</>}
            </Button>
          </CardContent>
        </Card>
      )}

      {data && (
        <>
          {/* Search */}
          <div className="relative mb-4">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              className="pl-9 text-sm h-8"
              placeholder="Search objects or Dynamics target..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>

          {/* Object list */}
          <div className="space-y-2">
            {objectEntries.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">No objects match your search.</p>
            ) : (
              objectEntries.map(([objectKey, obj]) => {
                const expanded = expandedObjects.has(objectKey);
                return (
                  <Card key={objectKey} className="border-border/60">
                    {/* Object header */}
                    <button
                      type="button"
                      className="w-full flex items-center justify-between px-4 py-3 hover:bg-muted/30 rounded-t-lg transition-colors"
                      onClick={() => toggleObject(objectKey)}
                    >
                      <div className="flex items-center gap-3">
                        {expanded
                          ? <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                          : <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                        }
                        <div className="text-left">
                          <p className="text-sm font-semibold">{objectKey}</p>
                          {obj.Dynamics_Object && (
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              → <span className="text-blue-500">{obj.Dynamics_Object}</span>
                            </p>
                          )}
                        </div>
                      </div>
                      <Badge variant="outline" className="text-[10px] shrink-0">
                        {obj.fields.length} fields
                      </Badge>
                    </button>

                    {/* Field table */}
                    {expanded && (
                      <CardContent className="pt-0 px-0 pb-0">
                        <div className="overflow-x-auto border-t border-border/60">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-muted/40 text-muted-foreground">
                                <th className="text-left px-4 py-2 font-medium">SF Label</th>
                                <th className="text-left px-4 py-2 font-medium">SF API Name</th>
                                <th className="text-left px-4 py-2 font-medium">SF Type</th>
                                <th className="text-left px-4 py-2 font-medium border-l border-border/40">D365 Field Name</th>
                                <th className="text-left px-4 py-2 font-medium">D365 API Name</th>
                                <th className="text-left px-4 py-2 font-medium">D365 Type</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/40">
                              {obj.fields.map((field, idx) => (
                                <tr key={idx} className={cn('hover:bg-muted/20', idx % 2 === 0 ? '' : 'bg-muted/10')}>
                                  <td className="px-4 py-2">{field.Salesforce_Field_Label || '—'}</td>
                                  <td className="px-4 py-2 font-mono text-[11px] text-blue-600 dark:text-blue-400">{field.Salesforce_API_Name || '—'}</td>
                                  <td className="px-4 py-2 text-muted-foreground">{field.Salesforce_Data_Type || '—'}</td>
                                  <td className="px-4 py-2 border-l border-border/40">{field.Dynamics_Field_Name || '—'}</td>
                                  <td className="px-4 py-2 font-mono text-[11px] text-violet-600 dark:text-violet-400">{field.Dynamics_API_Name || '—'}</td>
                                  <td className="px-4 py-2 text-muted-foreground">{field.Dynamics_Data_Type || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </CardContent>
                    )}
                  </Card>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}
