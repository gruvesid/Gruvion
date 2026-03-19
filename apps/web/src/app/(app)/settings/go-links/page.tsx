'use client';

import { useEffect, useState, useCallback } from 'react';
import { Link2, Plus, Pencil, Trash2, Loader2, Copy, ExternalLink, BarChart, ArrowLeft } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useApi } from '@/hooks/useApi';
import Link from 'next/link';

interface GoLink {
  id: string;
  slug: string;
  articleId: string | null;
  targetUrl: string;
  clickCount: number;
  createdAt: string;
  updatedAt: string;
}

export default function GoLinksPage() {
  const { apiFetch, isReady } = useApi();
  const [goLinks, setGoLinks] = useState<GoLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<GoLink | null>(null);
  const [formData, setFormData] = useState({ slug: '', targetUrl: '', articleId: '' });
  const [saving, setSaving] = useState(false);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingLink, setDeletingLink] = useState<GoLink | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);

  const baseUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const fetchGoLinks = useCallback(async () => {
    if (!isReady) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch('/v1/knowledge/go-links');
      setGoLinks(data.goLinks || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, isReady]);

  useEffect(() => {
    fetchGoLinks();
  }, [fetchGoLinks]);

  const openCreateDialog = () => {
    setEditingLink(null);
    setFormData({ slug: '', targetUrl: '', articleId: '' });
    setDialogOpen(true);
  };

  const openEditDialog = (link: GoLink) => {
    setEditingLink(link);
    setFormData({
      slug: link.slug,
      targetUrl: link.targetUrl,
      articleId: link.articleId || '',
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!formData.slug || !formData.targetUrl) return;
    setSaving(true);
    try {
      if (editingLink) {
        await apiFetch(`/v1/knowledge/go-links/${editingLink.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            slug: formData.slug,
            targetUrl: formData.targetUrl,
            articleId: formData.articleId || null,
          }),
        });
      } else {
        await apiFetch('/v1/knowledge/go-links', {
          method: 'POST',
          body: JSON.stringify({
            slug: formData.slug,
            targetUrl: formData.targetUrl,
            articleId: formData.articleId || null,
          }),
        });
      }
      setDialogOpen(false);
      fetchGoLinks();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const openDeleteDialog = (link: GoLink) => {
    setDeletingLink(link);
    setDeleteDialogOpen(true);
  };

  const handleDelete = async () => {
    if (!deletingLink) return;
    setDeleting(true);
    try {
      await apiFetch(`/v1/knowledge/go-links/${deletingLink.id}`, { method: 'DELETE' });
      setDeleteDialogOpen(false);
      setDeletingLink(null);
      fetchGoLinks();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  const copyToClipboard = async (link: GoLink) => {
    const url = `${baseUrl}/go/${link.slug}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(link.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="min-h-full overflow-y-auto scrollbar-premium p-4 sm:p-6 lg:p-8">
      <div className="max-w-5xl mx-auto">
        <header className="mb-6">
          <div className="flex items-center gap-2 mb-2">
            <Button variant="ghost" size="sm" asChild className="h-8 px-2">
              <Link href="/settings">
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
            <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
              <Link2 className="h-5 w-5 text-muted-foreground" />
              Go Links
            </h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Create short memorable URLs that redirect to knowledge articles or external resources.
            Access via <code className="bg-muted px-1 py-0.5 rounded text-xs">/go/your-slug</code>
          </p>
        </header>

        <Card className="border border-border/80 shadow-sm rounded-xl overflow-hidden">
          <CardHeader className="py-4 px-5 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base font-medium">All Go Links</CardTitle>
              <CardDescription className="text-xs mt-1">
                {goLinks.length} link{goLinks.length !== 1 ? 's' : ''} configured
              </CardDescription>
            </div>
            <Button size="sm" onClick={openCreateDialog} className="h-9">
              <Plus className="h-4 w-4 mr-1.5" />
              Create Link
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin mr-2" />
                Loading go links...
              </div>
            ) : error ? (
              <div className="flex items-center justify-center py-12 text-destructive">
                {error}
              </div>
            ) : goLinks.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <Link2 className="h-10 w-10 mb-3 opacity-40" />
                <p className="text-sm">No go links yet</p>
                <p className="text-xs mt-1">Create your first short URL</p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[180px]">Slug</TableHead>
                    <TableHead>Target URL</TableHead>
                    <TableHead className="w-[100px] text-center">Clicks</TableHead>
                    <TableHead className="w-[140px]">Created</TableHead>
                    <TableHead className="w-[100px] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {goLinks.map((link) => (
                    <TableRow key={link.id}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          <code className="bg-muted px-2 py-0.5 rounded text-xs">
                            /go/{link.slug}
                          </code>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0"
                            onClick={() => copyToClipboard(link)}
                          >
                            {copiedId === link.id ? (
                              <Badge className="text-[9px] px-1 py-0 bg-emerald-600">Copied!</Badge>
                            ) : (
                              <Copy className="h-3 w-3 text-muted-foreground" />
                            )}
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2 max-w-[300px]">
                          <span className="truncate text-sm text-muted-foreground">
                            {link.targetUrl}
                          </span>
                          <a
                            href={link.targetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:text-primary/80"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                        {link.articleId && (
                          <Badge variant="secondary" className="text-[9px] px-1 py-0 mt-1">
                            Article: {link.articleId.slice(0, 8)}...
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="flex items-center justify-center gap-1">
                          <BarChart className="h-3 w-3 text-muted-foreground" />
                          <span className="text-sm font-medium">{link.clickCount}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {new Date(link.createdAt).toLocaleDateString()}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0"
                            onClick={() => openEditDialog(link)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                            onClick={() => openDeleteDialog(link)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {/* Create/Edit Dialog */}
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle>{editingLink ? 'Edit Go Link' : 'Create Go Link'}</DialogTitle>
              <DialogDescription>
                {editingLink
                  ? 'Update the slug or target URL for this go link.'
                  : 'Create a short memorable URL that redirects to your target.'}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="slug">Slug</Label>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted-foreground">/go/</span>
                  <Input
                    id="slug"
                    placeholder="benefits"
                    value={formData.slug}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                      }))
                    }
                    className="flex-1"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Only lowercase letters, numbers, and hyphens allowed
                </p>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="targetUrl">Target URL</Label>
                <Input
                  id="targetUrl"
                  placeholder="https://example.com/article"
                  value={formData.targetUrl}
                  onChange={(e) => setFormData((prev) => ({ ...prev, targetUrl: e.target.value }))}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="articleId">Article ID (optional)</Label>
                <Input
                  id="articleId"
                  placeholder="article-uuid"
                  value={formData.articleId}
                  onChange={(e) => setFormData((prev) => ({ ...prev, articleId: e.target.value }))}
                />
                <p className="text-xs text-muted-foreground">
                  Link to a knowledge base article for tracking
                </p>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleSave} disabled={saving || !formData.slug || !formData.targetUrl}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
                {editingLink ? 'Save Changes' : 'Create Link'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <DialogContent className="sm:max-w-[400px]">
            <DialogHeader>
              <DialogTitle>Delete Go Link</DialogTitle>
              <DialogDescription>
                Are you sure you want to delete <code className="bg-muted px-1 py-0.5 rounded">/go/{deletingLink?.slug}</code>?
                This action cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
                {deleting ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
