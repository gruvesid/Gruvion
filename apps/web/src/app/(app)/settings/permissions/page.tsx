'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  ChevronLeft,
  Shield,
  Users,
  Plus,
  Trash2,
  Loader2,
  UserPlus,
  Building2,
  Globe,
  Lock,
  Unlock,
  Info,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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

interface PermissionGroup {
  id: string;
  name: string;
  description?: string;
  memberCount: number;
}

interface GroupMember {
  userId: string;
  role: string;
  addedAt: string;
}

const PERMISSION_LEVELS = [
  { value: 'read', label: 'Read', description: 'View documents' },
  { value: 'write', label: 'Write', description: 'Edit documents' },
  { value: 'admin', label: 'Admin', description: 'Manage permissions' },
];

const PRINCIPAL_TYPES = [
  { value: 'user', label: 'User', icon: Users },
  { value: 'group', label: 'Group', icon: Users },
  { value: 'org', label: 'Organization', icon: Building2 },
  { value: 'role', label: 'Role', icon: Shield },
  { value: 'public', label: 'Public', icon: Globe },
];

export default function PermissionsPage() {
  const api = useApi();
  const [loading, setLoading] = useState(true);
  const [groups, setGroups] = useState<PermissionGroup[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);

  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDescription, setNewGroupDescription] = useState('');
  const [creating, setCreating] = useState(false);

  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [newMemberUserId, setNewMemberUserId] = useState('');
  const [newMemberRole, setNewMemberRole] = useState('member');
  const [addingMember, setAddingMember] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<{ type: 'group' | 'member'; id: string; name?: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchGroups = useCallback(async () => {
    try {
      const res = await api.get('/v1/permissions/groups');
      if (res.ok) {
        const data = await res.json();
        setGroups(data.groups || []);
      }
    } catch {
      toast.error('Failed to load permission groups');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    fetchGroups();
  }, [fetchGroups]);

  const fetchGroupMembers = async (groupId: string) => {
    setMembersLoading(true);
    try {
      const res = await api.get(`/v1/permissions/groups/${groupId}`);
      if (res.ok) {
        const data = await res.json();
        setGroupMembers(data.members || []);
      }
    } catch {
      toast.error('Failed to load group members');
    } finally {
      setMembersLoading(false);
    }
  };

  const handleSelectGroup = (groupId: string) => {
    setSelectedGroup(groupId);
    fetchGroupMembers(groupId);
  };

  const handleCreateGroup = async () => {
    if (!newGroupName.trim()) {
      toast.error('Group name is required');
      return;
    }
    setCreating(true);
    try {
      const res = await api.post('/v1/permissions/groups', {
        name: newGroupName.trim(),
        description: newGroupDescription.trim() || undefined,
      });
      if (res.ok) {
        toast.success('Group created');
        setCreateGroupOpen(false);
        setNewGroupName('');
        setNewGroupDescription('');
        fetchGroups();
      } else {
        toast.error('Failed to create group');
      }
    } catch {
      toast.error('Failed to create group');
    } finally {
      setCreating(false);
    }
  };

  const handleAddMember = async () => {
    if (!selectedGroup || !newMemberUserId.trim()) {
      toast.error('User ID is required');
      return;
    }
    setAddingMember(true);
    try {
      const res = await api.post(`/v1/permissions/groups/${selectedGroup}/members`, {
        userId: newMemberUserId.trim(),
        role: newMemberRole,
      });
      if (res.ok) {
        toast.success('Member added');
        setAddMemberOpen(false);
        setNewMemberUserId('');
        setNewMemberRole('member');
        fetchGroupMembers(selectedGroup);
        fetchGroups();
      } else {
        toast.error('Failed to add member');
      }
    } catch {
      toast.error('Failed to add member');
    } finally {
      setAddingMember(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === 'group') {
        const res = await api.delete(`/v1/permissions/groups/${deleteTarget.id}`);
        if (res.ok) {
          toast.success('Group deleted');
          if (selectedGroup === deleteTarget.id) {
            setSelectedGroup(null);
            setGroupMembers([]);
          }
          fetchGroups();
        }
      } else if (deleteTarget.type === 'member' && selectedGroup) {
        const res = await api.delete(`/v1/permissions/groups/${selectedGroup}/members/${deleteTarget.id}`);
        if (res.ok) {
          toast.success('Member removed');
          fetchGroupMembers(selectedGroup);
          fetchGroups();
        }
      }
    } catch {
      toast.error('Delete failed');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  if (loading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <OrbitLoader size="lg" />
      </div>
    );
  }

  const selectedGroupData = groups.find((g) => g.id === selectedGroup);

  return (
    <div className="container max-w-6xl py-8 space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/settings">
            <ChevronLeft className="h-5 w-5" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Shield className="h-6 w-6 text-primary" />
            Permission Groups
          </h1>
          <p className="text-muted-foreground">
            Manage user groups for document access control
          </p>
        </div>
      </div>

      <Tabs defaultValue="groups">
        <TabsList>
          <TabsTrigger value="groups">Permission Groups</TabsTrigger>
          <TabsTrigger value="overview">ACL Overview</TabsTrigger>
        </TabsList>

        <TabsContent value="groups" className="mt-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-medium">Groups ({groups.length})</h3>
                <Button size="sm" onClick={() => setCreateGroupOpen(true)}>
                  <Plus className="h-4 w-4 mr-1" />
                  New
                </Button>
              </div>
              <Card>
                <CardContent className="p-2 space-y-1">
                  {groups.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-4">
                      No permission groups. Create one to get started.
                    </p>
                  ) : (
                    groups.map((group) => (
                      <div
                        key={group.id}
                        className={`p-3 rounded-lg cursor-pointer transition-colors ${
                          selectedGroup === group.id
                            ? 'bg-primary/10 border border-primary'
                            : 'hover:bg-muted/50'
                        }`}
                        onClick={() => handleSelectGroup(group.id)}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-medium">{group.name}</span>
                          <Badge variant="secondary" className="text-xs">
                            {group.memberCount} members
                          </Badge>
                        </div>
                        {group.description && (
                          <p className="text-xs text-muted-foreground mt-1 truncate">
                            {group.description}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="lg:col-span-2">
              {selectedGroup && selectedGroupData ? (
                <Card>
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <div>
                        <CardTitle className="flex items-center gap-2">
                          <Users className="h-5 w-5" />
                          {selectedGroupData.name}
                        </CardTitle>
                        {selectedGroupData.description && (
                          <CardDescription>{selectedGroupData.description}</CardDescription>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setAddMemberOpen(true)}
                        >
                          <UserPlus className="h-4 w-4 mr-1" />
                          Add Member
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() =>
                            setDeleteTarget({ type: 'group', id: selectedGroup, name: selectedGroupData.name })
                          }
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {membersLoading ? (
                      <div className="flex justify-center py-8">
                        <Loader2 className="h-6 w-6 animate-spin" />
                      </div>
                    ) : groupMembers.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-8">
                        No members in this group. Add members to grant them permissions.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {groupMembers.map((member) => (
                          <div
                            key={member.userId}
                            className="flex items-center justify-between p-3 rounded-lg bg-muted/50"
                          >
                            <div>
                              <p className="font-medium font-mono text-sm">{member.userId}</p>
                              <p className="text-xs text-muted-foreground">
                                Role: {member.role} · Added: {new Date(member.addedAt).toLocaleDateString()}
                              </p>
                            </div>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                setDeleteTarget({ type: 'member', id: member.userId })
                              }
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center h-64">
                    <Users className="h-12 w-12 text-muted-foreground/50 mb-4" />
                    <p className="text-muted-foreground">Select a group to view members</p>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="overview" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Access Control Model</CardTitle>
              <CardDescription>
                How document permissions work in Gruveon
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {PRINCIPAL_TYPES.map((type) => (
                  <div key={type.value} className="p-4 rounded-lg border">
                    <div className="flex items-center gap-2 mb-2">
                      <type.icon className="h-5 w-5 text-primary" />
                      <span className="font-medium">{type.label}</span>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {type.value === 'user' && 'Grant access to specific users by their user ID'}
                      {type.value === 'group' && 'Grant access to all members of a permission group'}
                      {type.value === 'org' && 'Grant access to all members of an organization'}
                      {type.value === 'role' && 'Grant access based on user roles (admin, editor, viewer)'}
                      {type.value === 'public' && 'Make document accessible to all authenticated users'}
                    </p>
                  </div>
                ))}
              </div>

              <Alert>
                <Info className="h-4 w-4" />
                <AlertDescription>
                  Permissions are evaluated in order: public &gt; user &gt; group &gt; org &gt; role.
                  The highest permission level from any matching rule is applied.
                </AlertDescription>
              </Alert>

              <div className="space-y-2">
                <h4 className="font-medium">Permission Levels</h4>
                <div className="grid grid-cols-3 gap-4">
                  {PERMISSION_LEVELS.map((level) => (
                    <div key={level.value} className="p-3 rounded-lg bg-muted/50">
                      <div className="flex items-center gap-2">
                        {level.value === 'read' && <Unlock className="h-4 w-4 text-blue-500" />}
                        {level.value === 'write' && <Lock className="h-4 w-4 text-yellow-500" />}
                        {level.value === 'admin' && <Shield className="h-4 w-4 text-red-500" />}
                        <span className="font-medium">{level.label}</span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">{level.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={createGroupOpen} onOpenChange={setCreateGroupOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Permission Group</DialogTitle>
            <DialogDescription>
              Create a group to manage document access for multiple users
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Group Name</Label>
              <Input
                placeholder="e.g., Engineering Team"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Description (optional)</Label>
              <Input
                placeholder="What is this group for?"
                value={newGroupDescription}
                onChange={(e) => setNewGroupDescription(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateGroupOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreateGroup} disabled={creating}>
              {creating ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Create Group
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={addMemberOpen} onOpenChange={setAddMemberOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Member</DialogTitle>
            <DialogDescription>Add a user to this permission group</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>User ID</Label>
              <Input
                placeholder="Enter user ID"
                value={newMemberUserId}
                onChange={(e) => setNewMemberUserId(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Role in Group</Label>
              <Select value={newMemberRole} onValueChange={setNewMemberRole}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="member">Member</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddMemberOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleAddMember} disabled={addingMember}>
              {addingMember ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Add Member
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={() => setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteTarget?.type === 'group' ? 'Delete Group' : 'Remove Member'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.type === 'group'
                ? `Are you sure you want to delete "${deleteTarget.name}"? This will remove all member associations.`
                : 'Are you sure you want to remove this member from the group?'}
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
