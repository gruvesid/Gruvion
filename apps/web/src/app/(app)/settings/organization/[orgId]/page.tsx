'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Users, ArrowLeft, Loader2, MailPlus, Trash2, UsersRound } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { useApi } from '@/hooks/useApi';
import { toast } from 'sonner';

interface Member {
  id: string;
  userId: string;
  role: string;
  joinedAt: string;
}

interface InviteItem {
  id: string;
  email: string;
  role: string;
  token?: string;
  invitedByName?: string;
  expiresAt: string;
  createdAt: string;
}

interface TeamItem {
  id: string;
  orgId: string;
  name: string;
  createdAt: string;
}

interface Org {
  id: string;
  name: string;
  slug: string;
  plan: string;
  role: string;
}

const ROLES = ['admin', 'editor', 'viewer'] as const;

export default function OrgMembersPage() {
  const params = useParams();
  const orgId = params.orgId as string;
  const { apiFetch, isReady, userData } = useApi();
  const [org, setOrg] = useState<Org | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<InviteItem[]>([]);
  const [teams, setTeams] = useState<TeamItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [teamName, setTeamName] = useState('');
  const [teamCreateLoading, setTeamCreateLoading] = useState(false);
  const [teamCreateError, setTeamCreateError] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<string>('editor');
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const currentUserId = userData?.id ?? null;
  const isAdmin = org?.role === 'admin';

  const loadInvites = () => {
    if (!orgId || !isReady) return;
    apiFetch(`/v1/organizations/${orgId}/invites`)
      .then((data: { invites?: InviteItem[] }) => setInvites(data.invites || []))
      .catch(() => setInvites([]));
  };

  const loadTeams = () => {
    if (!orgId || !isReady) return;
    apiFetch(`/v1/organizations/${orgId}/teams`)
      .then((data: { teams?: TeamItem[] }) => setTeams(data.teams || []))
      .catch(() => setTeams([]));
  };

  useEffect(() => {
    if (!isReady || !orgId) return;
    let cancelled = false;
    setLoading(true);
    Promise.all([
      apiFetch(`/v1/organizations/${orgId}`),
      apiFetch(`/v1/organizations/${orgId}/members`),
    ])
      .then(([orgData, membersData]) => {
        if (!cancelled) {
          setOrg(orgData as Org);
          setMembers((membersData as { members?: Member[] }).members || []);
        }
      })
      .catch(() => {
        if (!cancelled) setOrg(null);
        setMembers([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [isReady, apiFetch, orgId]);

  useEffect(() => {
    if (!isReady || !orgId || !isAdmin) return;
    loadInvites();
  }, [isReady, orgId, isAdmin]);

  useEffect(() => {
    if (!isReady || !orgId) return;
    loadTeams();
  }, [isReady, orgId]);

  const handleInvite = async () => {
    if (!inviteEmail.trim()) return;
    setInviteError(null);
    setInviteLoading(true);
    try {
      await apiFetch(`/v1/organizations/${orgId}/invites`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      loadInvites();
      setInviteOpen(false);
      setInviteEmail('');
      setInviteRole('editor');
    } catch (e: unknown) {
      setInviteError(e instanceof Error ? e.message : 'Failed to send invite');
    } finally {
      setInviteLoading(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    setActionLoading(`revoke-${inviteId}`);
    try {
      await apiFetch(`/v1/organizations/${orgId}/invites/${inviteId}`, { method: 'DELETE' });
      setInvites((prev) => prev.filter((i) => i.id !== inviteId));
    } finally {
      setActionLoading(null);
    }
  };

  const handleRoleChange = async (userId: string, role: string) => {
    setActionLoading(`role-${userId}`);
    try {
      await apiFetch(`/v1/organizations/${orgId}/members/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      setMembers((prev) => prev.map((m) => (m.userId === userId ? { ...m, role } : m)));
    } finally {
      setActionLoading(null);
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!confirm('Remove this member from the organization?')) return;
    setActionLoading(`remove-${userId}`);
    try {
      await apiFetch(`/v1/organizations/${orgId}/members/${userId}`, { method: 'DELETE' });
      setMembers((prev) => prev.filter((m) => m.userId !== userId));
    } finally {
      setActionLoading(null);
    }
  };

  const handleCreateTeam = async () => {
    if (!teamName.trim()) return;
    setTeamCreateError(null);
    setTeamCreateLoading(true);
    try {
      await apiFetch(`/v1/organizations/${orgId}/teams`, {
        method: 'POST',
        body: JSON.stringify({ name: teamName.trim() }),
      });
      loadTeams();
      setTeamOpen(false);
      setTeamName('');
    } catch (e: unknown) {
      setTeamCreateError(e instanceof Error ? e.message : 'Failed to create team');
    } finally {
      setTeamCreateLoading(false);
    }
  };

  const handleDeleteTeam = async (teamId: string) => {
    if (!confirm('Delete this team? Members will be removed from the team.')) return;
    setActionLoading(`team-${teamId}`);
    try {
      await apiFetch(`/v1/organizations/${orgId}/teams/${teamId}`, { method: 'DELETE' });
      setTeams((prev) => prev.filter((t) => t.id !== teamId));
    } finally {
      setActionLoading(null);
    }
  };

  if (!orgId) return null;

  return (
    <div className="min-h-full overflow-y-auto scrollbar-premium p-4 sm:p-6 lg:p-8">
      <div className="max-w-3xl mx-auto">
        <header className="mb-6 flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/settings/organization">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
              <Users className="h-5 w-5 text-muted-foreground" />
              {org ? org.name : 'Members'}
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">Organization members and invites</p>
          </div>
        </header>

        {/* Pending invites (admin only) */}
        {isAdmin && (
          <Card className="border border-border/80 shadow-sm rounded-xl overflow-hidden mb-6">
            <CardHeader className="py-3 px-4 pb-2 flex flex-row items-center justify-between gap-4">
              <div>
                <CardTitle className="text-sm font-medium">Pending invites</CardTitle>
                <CardDescription className="text-xs">Invite people by email</CardDescription>
              </div>
              <Button size="sm" onClick={() => setInviteOpen(true)} className="gap-1.5">
                <MailPlus className="h-4 w-4" />
                Invite
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {invites.length === 0 ? (
                <div className="py-6 text-center text-sm text-muted-foreground">
                  No pending invites.
                </div>
              ) : (
                <ul className="divide-y divide-border/60">
                  {invites.map((i) => (
                    <li key={i.id} className="flex items-center justify-between px-4 py-3">
                      <div>
                        <p className="font-medium text-sm">{i.email}</p>
                        <p className="text-xs text-muted-foreground">
                          {i.role} · expires {new Date(i.expiresAt).toLocaleDateString()}
                          {i.invitedByName ? ` · by ${i.invitedByName}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        {typeof window !== 'undefined' && i.token && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8"
                            onClick={() => {
                              const url = `${window.location.origin}/invite/${i.token}`;
                              void navigator.clipboard.writeText(url).then(() => toast.success('Invite link copied'));
                            }}
                          >
                            Copy link
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => handleRevokeInvite(i.id)}
                          disabled={actionLoading === `revoke-${i.id}`}
                        >
                          {actionLoading === `revoke-${i.id}` ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        )}

        <Card className="border border-border/80 shadow-sm rounded-xl overflow-hidden">
          <CardHeader className="py-3 px-4 pb-2">
            <CardTitle className="text-sm font-medium">Members</CardTitle>
            <CardDescription className="text-xs">Users in this organization</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin mr-2" />
                Loading…
              </div>
            ) : members.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                No members yet.
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {members.map((m) => (
                  <li key={m.id} className="flex items-center justify-between px-4 py-3 gap-2">
                    <span className="font-mono text-sm text-muted-foreground truncate">{m.userId}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      {isAdmin && m.userId !== currentUserId ? (
                        <>
                          <Select
                            value={m.role}
                            onValueChange={(val) => handleRoleChange(m.userId, val)}
                            disabled={!!actionLoading}
                          >
                            <SelectTrigger className="w-[100px] h-8 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ROLES.map((r) => (
                                <SelectItem key={r} value={r}>
                                  {r}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive h-8"
                            onClick={() => handleRemoveMember(m.userId)}
                            disabled={actionLoading === `remove-${m.userId}`}
                          >
                            {actionLoading === `remove-${m.userId}` ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Trash2 className="h-4 w-4" />
                            )}
                          </Button>
                        </>
                      ) : (
                        <Badge variant="secondary" className="text-[10px]">
                          {m.role}
                          {m.userId === currentUserId ? ' (you)' : ''}
                        </Badge>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Teams */}
        <Card className="border border-border/80 shadow-sm rounded-xl overflow-hidden mt-6">
          <CardHeader className="py-3 px-4 pb-2 flex flex-row items-center justify-between gap-4">
            <div>
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <UsersRound className="h-4 w-4 text-muted-foreground" />
                Teams
              </CardTitle>
              <CardDescription className="text-xs">Teams in this organization</CardDescription>
            </div>
            {isAdmin && (
              <Button size="sm" onClick={() => setTeamOpen(true)} className="gap-1.5">
                <UsersRound className="h-4 w-4" />
                New team
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {teams.length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                No teams yet. {isAdmin ? 'Create one to group members.' : ''}
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {teams.map((t) => (
                  <li key={t.id} className="flex items-center justify-between px-4 py-3">
                    <span className="font-medium text-sm">{t.name}</span>
                    {isAdmin && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive h-8"
                        onClick={() => handleDeleteTeam(t.id)}
                        disabled={actionLoading === `team-${t.id}`}
                      >
                        {actionLoading === `team-${t.id}` ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Invite by email</DialogTitle>
            <CardDescription className="text-xs">
              They will receive a link to join this organization.
            </CardDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label className="text-sm font-medium">Email</label>
              <Input
                className="mt-1"
                type="email"
                placeholder="colleague@example.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="text-sm font-medium">Role</label>
              <Select value={inviteRole} onValueChange={setInviteRole}>
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {inviteError && <p className="text-sm text-destructive">{inviteError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleInvite} disabled={inviteLoading || !inviteEmail.trim()}>
              {inviteLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Send invite
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={teamOpen} onOpenChange={setTeamOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>New team</DialogTitle>
            <CardDescription className="text-xs">Create a team to group members.</CardDescription>
          </DialogHeader>
          <div className="py-2">
            <label className="text-sm font-medium">Name</label>
            <Input
              className="mt-1"
              placeholder="e.g. Engineering"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
            />
            {teamCreateError && <p className="text-sm text-destructive mt-2">{teamCreateError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTeamOpen(false)}>Cancel</Button>
            <Button onClick={handleCreateTeam} disabled={teamCreateLoading || !teamName.trim()}>
              {teamCreateLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
