'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, ArrowLeft, Loader2, Plus, Users } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { useApi } from '@/hooks/useApi';

interface OrgItem {
  id: string;
  name: string;
  slug: string;
  plan: string;
  role: string;
  createdAt: string;
}

export default function OrganizationPage() {
  const { apiFetch, isReady } = useApi();
  const [orgs, setOrgs] = useState<OrgItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    if (!isReady) return;
    let cancelled = false;
    setLoading(true);
    apiFetch('/v1/organizations')
      .then((data: { organizations?: OrgItem[] }) => { if (!cancelled) setOrgs(data.organizations || []); })
      .catch(() => { if (!cancelled) setOrgs([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [isReady, apiFetch]);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setCreateError(null);
    setCreateLoading(true);
    try {
      const data = await apiFetch('/v1/organizations', {
        method: 'POST',
        body: JSON.stringify({ name: newName.trim() }),
      });
      setOrgs((prev) => [data.organization, ...prev]);
      setCreateOpen(false);
      setNewName('');
    } catch (e: any) {
      setCreateError(e?.message || 'Failed to create organization');
    } finally {
      setCreateLoading(false);
    }
  };

  return (
    <div className="min-h-full overflow-y-auto scrollbar-premium p-4 sm:p-6 lg:p-8">
      <div className="max-w-3xl mx-auto">
        <header className="mb-6 flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/settings">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
              <Building2 className="h-5 w-5 text-muted-foreground" />
              Organization
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">Your workspaces and membership</p>
          </div>
        </header>

        <Card className="border border-border/80 shadow-sm rounded-xl overflow-hidden">
          <CardHeader className="py-3 px-4 pb-2 flex flex-row items-center justify-between gap-4">
            <div>
              <CardTitle className="text-sm font-medium">Workspaces</CardTitle>
              <CardDescription className="text-xs">Organizations you belong to</CardDescription>
            </div>
            <Button size="sm" onClick={() => setCreateOpen(true)} className="gap-1.5">
              <Plus className="h-4 w-4" />
              New organization
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin mr-2" />
                Loading…
              </div>
            ) : orgs.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                No organizations yet. Create one to get started.
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {orgs.map((org) => (
                  <li key={org.id} className="flex items-center justify-between px-4 py-3 hover:bg-muted/20">
                    <div>
                      <p className="font-medium">{org.name}</p>
                      <p className="text-xs text-muted-foreground">{org.slug}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className="text-[10px]">{org.role}</Badge>
                      <Badge variant="outline" className="text-[10px]">{org.plan}</Badge>
                      <Button variant="ghost" size="sm" asChild className="h-8">
                        <Link href={`/settings/organization/${org.id}`}>
                          <Users className="h-3.5 w-3.5 mr-1" />
                          Members
                        </Link>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Create organization</DialogTitle>
            <CardDescription className="text-xs">You will be the admin.</CardDescription>
          </DialogHeader>
          <div className="py-2">
            <label className="text-sm font-medium">Name</label>
            <Input
              className="mt-1"
              placeholder="e.g. Acme Corp"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            {createError && <p className="text-sm text-destructive mt-2">{createError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={createLoading || !newName.trim()}>
              {createLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
