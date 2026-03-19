'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useApi } from '@/hooks/useApi';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ArrowLeft, Plus, Loader2, LayoutDashboard, Trash2, Activity } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

interface Dashboard {
  id: string;
  name: string;
  status: 'draft' | 'published';
  created_at: string;
  updated_at: string;
}

export default function PulseDashboardsPage() {
  const params = useParams();
  const api = useApi();
  const projectId = params.id as string;
  const [dashboards, setDashboards] = useState<Dashboard[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const fetchDashboards = async () => {
    try {
      const res = await api.get(`/v1/pulse/projects/${projectId}/dashboards`);
      const data = await res.json();
      setDashboards(data.dashboards ?? []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!api.isReady || !projectId) return;
    fetchDashboards();
  }, [api.isReady, projectId]);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      await api.post(`/v1/pulse/projects/${projectId}/dashboards`, { name: newName.trim() });
      setNewName('');
      setShowCreate(false);
      fetchDashboards();
    } catch (e) {
      alert((e as Error).message || 'Failed to create');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this dashboard?')) return;
    setDeleting(id);
    try {
      await api.delete(`/v1/pulse/projects/${projectId}/dashboards/${id}`);
      fetchDashboards();
    } finally {
      setDeleting(null);
    }
  };

  const formatDate = (s: string) => new Date(s).toLocaleDateString();

  return (
    <div className="flex flex-col gap-6 p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href={`/pulse/projects/${projectId}`}>
            <Button variant="ghost" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-semibold flex items-center gap-2">
              <LayoutDashboard className="h-5 w-5 text-emerald-500" />
              Pulse Dashboards
            </h1>
            <p className="text-sm text-muted-foreground">
              AI-powered dashboards built from your email signal data.
            </p>
          </div>
        </div>
        <Button onClick={() => setShowCreate(true)}>
          <Plus className="h-4 w-4 mr-2" />
          New Dashboard
        </Button>
      </div>

      {loading ? (
        <Card>
          <CardContent className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </CardContent>
        </Card>
      ) : dashboards.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Activity className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium">No dashboards yet</h3>
            <p className="text-muted-foreground text-sm mt-1 max-w-sm">
              Create a dashboard and add AI-powered components — KPI tiles, charts, tables, and insights — built from your email signal data.
            </p>
            <Button className="mt-4" onClick={() => setShowCreate(true)}>
              <Plus className="h-4 w-4 mr-2" />
              Create Dashboard
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {dashboards.map((d) => (
            <Card key={d.id} className="hover:border-muted-foreground/30 transition-colors">
              <CardContent className="flex items-center justify-between py-4">
                <div className="flex items-center gap-3">
                  <LayoutDashboard className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="font-medium">{d.name}</p>
                    <p className="text-xs text-muted-foreground">Updated {formatDate(d.updated_at)}</p>
                  </div>
                  <Badge variant={d.status === 'published' ? 'default' : 'outline'} className="text-xs">
                    {d.status}
                  </Badge>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleDelete(d.id)}
                    disabled={deleting === d.id}
                  >
                    {deleting === d.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4 text-muted-foreground" />
                    )}
                  </Button>
                  <Link href={`/pulse/projects/${projectId}/dashboards/${d.id}`}>
                    <Button size="sm">Open</Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Dashboard</DialogTitle>
          </DialogHeader>
          <Input
            placeholder="e.g. Client Health Overview"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={creating || !newName.trim()}>
              {creating ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
