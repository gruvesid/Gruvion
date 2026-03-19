'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  ChevronLeft,
  Database,
  Plus,
  Trash2,
  RefreshCw,
  Loader2,
  Settings2,
  Zap,
  HardDrive,
  Layers,
  CheckCircle,
  XCircle,
  Info,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useApi } from '@/hooks/useApi';
import { OrbitLoader } from '@/components/orbit-loader';
import { toast } from 'sonner';

interface Collection {
  name: string;
  vectorsCount: number;
  pointsCount: number;
  status: string;
  config?: {
    vectorSize?: number;
    distance?: string;
    onDisk?: boolean;
  };
}

interface CollectionDetails {
  name: string;
  status: string;
  vectorsCount: number;
  pointsCount: number;
  indexedVectorsCount: number;
  config: {
    vectorSize?: number;
    distance?: string;
    onDiskPayload?: boolean;
    replicationFactor?: number;
    quantization?: unknown;
    sparseVectors?: unknown;
  };
  payloadSchema: Record<string, unknown>;
  segmentsCount: number;
}

export default function CollectionsPage() {
  const api = useApi();
  const [loading, setLoading] = useState(true);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [selectedCollection, setSelectedCollection] = useState<CollectionDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [vectorSize, setVectorSize] = useState('1536');
  const [distance, setDistance] = useState<'Cosine' | 'Euclid' | 'Dot'>('Cosine');
  const [enableHybrid, setEnableHybrid] = useState(false);
  const [quantization, setQuantization] = useState<string>('none');

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [setupIndexes, setSetupIndexes] = useState(false);

  const fetchCollections = useCallback(async () => {
    try {
      const res = await api.get('/v1/collections');
      if (res.ok) {
        const data = (await res.json()) as { collections?: Collection[] };
        setCollections(data.collections || []);
      } else {
        toast.error('Failed to load collections');
      }
    } catch {
      toast.error('Failed to load collections');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    fetchCollections();
  }, [fetchCollections]);

  const fetchDetails = async (name: string) => {
    setDetailsLoading(true);
    try {
      const res = await api.get(`/v1/collections/${encodeURIComponent(name)}`);
      if (res.ok) {
        const data = (await res.json()) as CollectionDetails;
        setSelectedCollection(data);
      } else {
        toast.error('Failed to load collection details');
      }
    } catch {
      toast.error('Failed to load collection details');
    } finally {
      setDetailsLoading(false);
    }
  };

  const handleCreate = async () => {
    if (!newName.trim()) {
      toast.error('Collection name is required');
      return;
    }
    setCreating(true);
    try {
      const res = await api.put(`/v1/collections/${encodeURIComponent(newName.trim())}`, {
        vectorSize: parseInt(vectorSize) || 1536,
        distance,
        enableHybrid,
        quantization: quantization === 'none' ? null : quantization,
      });
      if (res.ok) {
        toast.success('Collection created');
        setCreateOpen(false);
        setNewName('');
        fetchCollections();
      } else {
        const data = (await res.json()) as { error?: string };
        toast.error(data.error || 'Failed to create collection');
      }
    } catch {
      toast.error('Failed to create collection');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await api.delete(`/v1/collections/${encodeURIComponent(deleteTarget)}`);
      if (res.ok) {
        toast.success('Collection deleted');
        setDeleteTarget(null);
        if (selectedCollection?.name === deleteTarget) {
          setSelectedCollection(null);
        }
        fetchCollections();
      } else {
        toast.error('Failed to delete collection');
      }
    } catch {
      toast.error('Failed to delete collection');
    } finally {
      setDeleting(false);
    }
  };

  const handleSetupIndexes = async (name: string) => {
    setSetupIndexes(true);
    try {
      const res = await api.post(`/v1/collections/${encodeURIComponent(name)}/setup-indexes`, {});
      if (res.ok) {
        const data = (await res.json()) as { indexesCreated?: number; indexesTotal?: number };
        toast.success(`Created ${data.indexesCreated ?? 0}/${data.indexesTotal ?? 0} indexes`);
        fetchDetails(name);
      } else {
        toast.error('Failed to setup indexes');
      }
    } catch {
      toast.error('Failed to setup indexes');
    } finally {
      setSetupIndexes(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <OrbitLoader size="lg" />
      </div>
    );
  }

  return (
    <div className="container max-w-6xl py-8 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/connectors">
              <ChevronLeft className="h-5 w-5" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Database className="h-6 w-6 text-primary" />
              Vector Collections
            </h1>
            <p className="text-muted-foreground">Manage Qdrant collections for RAG and search</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => fetchCollections()}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            New Collection
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1 space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Collections ({collections.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {collections.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  No collections found. Create one to get started.
                </p>
              ) : (
                collections.map((col) => (
                  <div
                    key={col.name}
                    className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                      selectedCollection?.name === col.name
                        ? 'border-primary bg-primary/5'
                        : 'hover:bg-muted/50'
                    }`}
                    onClick={() => fetchDetails(col.name)}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-sm truncate">{col.name}</span>
                      <Badge
                        variant={col.status === 'green' ? 'default' : 'secondary'}
                        className="text-xs"
                      >
                        {col.status}
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      {col.pointsCount.toLocaleString()} points
                      {col.config?.vectorSize && ` · ${col.config.vectorSize}d`}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-2">
          {detailsLoading ? (
            <div className="flex items-center justify-center h-64">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : selectedCollection ? (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Database className="h-5 w-5" />
                      {selectedCollection.name}
                    </CardTitle>
                    <CardDescription>Collection details and configuration</CardDescription>
                  </div>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setDeleteTarget(selectedCollection.name)}
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Delete
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Status</p>
                    <div className="flex items-center gap-1">
                      {selectedCollection.status === 'green' ? (
                        <CheckCircle className="h-4 w-4 text-green-500" />
                      ) : (
                        <XCircle className="h-4 w-4 text-yellow-500" />
                      )}
                      <span className="font-medium">{selectedCollection.status}</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Points</p>
                    <p className="font-medium">{selectedCollection.pointsCount.toLocaleString()}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Vectors</p>
                    <p className="font-medium">{selectedCollection.vectorsCount.toLocaleString()}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Segments</p>
                    <p className="font-medium">{selectedCollection.segmentsCount}</p>
                  </div>
                </div>

                <div className="space-y-3">
                  <h4 className="font-medium flex items-center gap-2">
                    <Settings2 className="h-4 w-4" />
                    Configuration
                  </h4>
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <div className="flex justify-between p-2 bg-muted/50 rounded">
                      <span className="text-muted-foreground">Vector Size</span>
                      <span className="font-mono">{selectedCollection.config.vectorSize || 'N/A'}</span>
                    </div>
                    <div className="flex justify-between p-2 bg-muted/50 rounded">
                      <span className="text-muted-foreground">Distance</span>
                      <span className="font-mono">{selectedCollection.config.distance || 'N/A'}</span>
                    </div>
                    <div className="flex justify-between p-2 bg-muted/50 rounded">
                      <span className="text-muted-foreground">On-Disk Payload</span>
                      <span>{selectedCollection.config.onDiskPayload ? 'Yes' : 'No'}</span>
                    </div>
                    <div className="flex justify-between p-2 bg-muted/50 rounded">
                      <span className="text-muted-foreground">Hybrid Search</span>
                      <span>{selectedCollection.config.sparseVectors ? 'Enabled' : 'Disabled'}</span>
                    </div>
                    {selectedCollection.config.quantization ? (
                      <div className="flex justify-between p-2 bg-muted/50 rounded col-span-2">
                        <span className="text-muted-foreground">Quantization</span>
                        <span className="font-mono text-xs">
                          {JSON.stringify(selectedCollection.config.quantization)}
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-medium flex items-center gap-2">
                      <Layers className="h-4 w-4" />
                      Payload Indexes
                    </h4>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleSetupIndexes(selectedCollection.name)}
                      disabled={setupIndexes}
                    >
                      {setupIndexes ? (
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      ) : (
                        <Zap className="h-4 w-4 mr-2" />
                      )}
                      Setup Standard Indexes
                    </Button>
                  </div>
                  {Object.keys(selectedCollection.payloadSchema).length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {Object.entries(selectedCollection.payloadSchema).map(([field, schema]) => (
                        <Badge key={field} variant="outline" className="font-mono text-xs">
                          {field}: {typeof schema === 'object' && schema !== null && 'data_type' in schema 
                            ? String((schema as { data_type: string }).data_type) 
                            : 'unknown'}
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      No payload indexes configured. Click &quot;Setup Standard Indexes&quot; to create common indexes.
                    </p>
                  )}
                </div>

                <Alert>
                  <Info className="h-4 w-4" />
                  <AlertDescription>
                    Standard indexes include: tenant_id, org_id, user_id, source_type, source_id, created_at, updated_at
                  </AlertDescription>
                </Alert>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="flex flex-col items-center justify-center h-64 text-center">
                <Database className="h-12 w-12 text-muted-foreground/50 mb-4" />
                <p className="text-muted-foreground">Select a collection to view details</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Collection</DialogTitle>
            <DialogDescription>Create a new Qdrant collection with optional hybrid search support</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Collection Name</Label>
              <Input
                placeholder="my-collection"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Vector Size</Label>
                <Input
                  type="number"
                  value={vectorSize}
                  onChange={(e) => setVectorSize(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Distance Metric</Label>
                <Select value={distance} onValueChange={(v) => setDistance(v as typeof distance)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Cosine">Cosine</SelectItem>
                    <SelectItem value="Euclid">Euclidean</SelectItem>
                    <SelectItem value="Dot">Dot Product</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Quantization</Label>
              <Select value={quantization} onValueChange={setQuantization}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  <SelectItem value="scalar">Scalar (int8, fastest)</SelectItem>
                  <SelectItem value="product">Product (best compression)</SelectItem>
                  <SelectItem value="binary">Binary (smallest)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Enable Hybrid Search</Label>
                <p className="text-xs text-muted-foreground">Add sparse vectors for keyword+semantic search</p>
              </div>
              <Switch checked={enableHybrid} onCheckedChange={setEnableHybrid} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreate} disabled={creating}>
              {creating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  Creating...
                </>
              ) : (
                'Create Collection'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={() => setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Collection</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete &quot;{deleteTarget}&quot;? This action cannot be undone and all data will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleting}
            >
              {deleting ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
