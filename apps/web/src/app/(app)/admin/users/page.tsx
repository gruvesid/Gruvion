'use client';

import { useEffect, useState } from 'react';
import { Search, Settings2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  FEATURE_KEYS,
  FEATURE_LABELS,
  DEFAULT_FREE_FEATURES,
  DEFAULT_PAID_FEATURES,
  trialDaysRemaining,
} from '@/lib/features';
import { toast } from 'sonner';
import { useApi } from '@/hooks/useApi';

type FeatureKey = (typeof FEATURE_KEYS)[number];

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: string;
  approvalStatus: string;
  plan: string;
  trialEndsAt: string | null;
  features: Record<string, boolean>;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export default function UsersPage() {
  const { apiFetch } = useApi();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');
  const [editUser, setEditUser] = useState<UserRow | null>(null);
  const [editPlan, setEditPlan] = useState('free');
  const [editTrialEndsAt, setEditTrialEndsAt] = useState('');
  const [editFeatures, setEditFeatures] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    async function fetchUsers() {
      try {
        const data = await apiFetch('/api/admin/users');
        setUsers(data.users || []);
      } catch (error) {
        console.error('Failed to fetch users:', error);
      }
    }
    fetchUsers();
  }, [apiFetch]);

  const filteredUsers = users.filter((u) => {
    const matchesSearch =
      u.email.toLowerCase().includes(search.toLowerCase()) ||
      u.name?.toLowerCase().includes(search.toLowerCase());
    const matchesRole = roleFilter === 'all' || u.role === roleFilter;
    const matchesPlan = planFilter === 'all' || u.plan === planFilter;
    return matchesSearch && matchesRole && matchesPlan;
  });

  const handleRoleChange = async (userId: string, newRole: string) => {
    try {
      await apiFetch(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: newRole }),
      });
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, role: newRole } : u)));
      toast.success('Role updated');
    } catch (error) {
      toast.error('Failed to update role');
    }
  };

  const openEditModal = (user: UserRow) => {
    setEditUser(user);
    setEditPlan(user.plan || 'free');
    setEditTrialEndsAt(user.trialEndsAt ? user.trialEndsAt.slice(0, 10) : '');
    // Merge plan defaults with user overrides for display
    const plan = (user.plan || 'free').toLowerCase();
    const defaults = plan === 'free' ? DEFAULT_FREE_FEATURES : DEFAULT_PAID_FEATURES;
    const merged: Record<string, boolean> = {};
    FEATURE_KEYS.forEach((k) => {
      merged[k] = user.features?.[k] ?? defaults[k];
    });
    setEditFeatures(merged);
  };

  const handleFeatureToggle = (key: FeatureKey, checked: boolean) => {
    setEditFeatures((prev) => ({ ...prev, [key]: checked }));
  };

  const handlePlanChange = (plan: string) => {
    setEditPlan(plan);
    const defaults = plan === 'free' ? DEFAULT_FREE_FEATURES : DEFAULT_PAID_FEATURES;
    setEditFeatures({ ...defaults });
  };

  const handleSavePlan = async () => {
    if (!editUser) return;
    setSaving(true);
    try {
      const body: { plan?: string; trialEndsAt?: string | null; features?: Record<string, boolean> } = {
        plan: editPlan,
        features: editFeatures,
      };
      if (editTrialEndsAt) {
        body.trialEndsAt = new Date(editTrialEndsAt).toISOString();
      } else if (editPlan !== 'trial') {
        body.trialEndsAt = null;
      }
      await apiFetch(`/api/admin/users/${editUser.id}/plan`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setUsers((prev) =>
          prev.map((u) =>
            u.id === editUser.id
              ? {
                  ...u,
                  plan: editPlan,
                  trialEndsAt: editTrialEndsAt ? new Date(editTrialEndsAt).toISOString() : null,
                  features: editFeatures,
                }
              : u
          )
        );
      setEditUser(null);
      toast.success('User plan and features updated');
    } catch (error: any) {
      toast.error(error?.message || 'Failed to update');
    } finally {
      setSaving(false);
    }
  };

  const planBadgeVariant = (plan: string) => {
    switch (plan) {
      case 'premium':
        return 'default';
      case 'pro':
        return 'secondary';
      case 'trial':
        return 'outline';
      default:
        return 'outline';
    }
  };

  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold mb-6">User Management</h1>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <CardTitle>Users ({filteredUsers.length})</CardTitle>
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search users..."
                  className="pl-9 w-64"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger className="w-32">
                  <SelectValue placeholder="Role" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Roles</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="user">User</SelectItem>
                </SelectContent>
              </Select>
              <Select value={planFilter} onValueChange={setPlanFilter}>
                <SelectTrigger className="w-32">
                  <SelectValue placeholder="Plan" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Plans</SelectItem>
                  <SelectItem value="free">Free</SelectItem>
                  <SelectItem value="trial">Trial</SelectItem>
                  <SelectItem value="pro">Pro</SelectItem>
                  <SelectItem value="premium">Premium</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Trial</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredUsers.map((user) => {
                const days = trialDaysRemaining(user.trialEndsAt);
                return (
                  <TableRow key={user.id}>
                    <TableCell className="font-medium">{user.name || 'N/A'}</TableCell>
                    <TableCell>{user.email}</TableCell>
                    <TableCell>
                      <Badge variant={planBadgeVariant(user.plan)}>
                        {user.plan || 'free'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {user.plan === 'trial' && user.trialEndsAt ? (
                        days !== null && days >= 0 ? (
                          <span className="text-amber-600 font-medium">Trial {days} days</span>
                        ) : (
                          <span className="text-muted-foreground">Expired</span>
                        )
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={user.role === 'admin' ? 'default' : 'secondary'}>
                        {user.role}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          user.approvalStatus === 'approved'
                            ? 'default'
                            : user.approvalStatus === 'pending'
                            ? 'outline'
                            : 'destructive'
                        }
                      >
                        {user.approvalStatus}
                      </Badge>
                    </TableCell>
                    <TableCell>{new Date(user.createdAt).toLocaleDateString()}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditModal(user)}
                          title="Edit plan & features"
                        >
                          <Settings2 className="h-4 w-4" />
                        </Button>
                        <Select
                          value={user.role}
                          onValueChange={(val) => handleRoleChange(user.id, val)}
                        >
                          <SelectTrigger className="w-24 h-8">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="user">User</SelectItem>
                            <SelectItem value="admin">Admin</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={!!editUser} onOpenChange={(open) => !open && setEditUser(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Plan & Features</DialogTitle>
            <DialogDescription>
              Change subscription plan and feature access for {editUser?.name || editUser?.email}.
            </DialogDescription>
          </DialogHeader>
          {editUser && (
            <div className="grid gap-4 py-4">
              <div className="rounded-lg border p-3 bg-muted/30">
                <p className="font-medium">{editUser.name || '—'}</p>
                <p className="text-sm text-muted-foreground">{editUser.email}</p>
              </div>
              <div className="grid gap-2">
                <Label>Plan</Label>
                <Select value={editPlan} onValueChange={handlePlanChange}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="free">Free</SelectItem>
                    <SelectItem value="trial">Trial</SelectItem>
                    <SelectItem value="pro">Pro</SelectItem>
                    <SelectItem value="premium">Premium</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {editPlan === 'trial' && (
                <div className="grid gap-2">
                  <Label>Trial ends (date)</Label>
                  <Input
                    type="date"
                    value={editTrialEndsAt}
                    onChange={(e) => setEditTrialEndsAt(e.target.value)}
                  />
                </div>
              )}
              <div className="grid gap-2">
                <Label>Feature access</Label>
                <p className="text-xs text-muted-foreground">
                  Override which features this user can access. Empty uses plan defaults.
                </p>
                <div className="grid grid-cols-2 gap-2 mt-2">
                  {FEATURE_KEYS.map((key) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 rounded border p-2 hover:bg-muted/50 cursor-pointer"
                    >
                      <Checkbox
                        checked={editFeatures[key] ?? false}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleFeatureToggle(key, e.target.checked)}
                      />
                      <span className="text-sm">{FEATURE_LABELS[key]}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditUser(null)}>
              Cancel
            </Button>
            <Button onClick={handleSavePlan} disabled={saving}>
              {saving ? 'Saving...' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
