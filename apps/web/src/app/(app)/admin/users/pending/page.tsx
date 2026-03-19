'use client';

import { useEffect, useState } from 'react';
import { Check, X, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { OrbitLoader } from '@/components/orbit-loader';
import { useApi } from '@/hooks/useApi';
import { toast } from 'sonner';

interface PendingUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  createdAt: string;
}

export default function PendingApprovalsPage() {
  const { apiFetch, isReady } = useApi();
  const [users, setUsers] = useState<PendingUser[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isReady) return;
    async function fetchPending() {
      setLoading(true);
      try {
        const data = await apiFetch('/api/admin/users/pending');
        setUsers(data.users || []);
      } catch (error) {
        console.error('Failed to fetch pending users:', error);
        toast.error('Failed to load pending approvals');
      } finally {
        setLoading(false);
      }
    }
    fetchPending();
  }, [apiFetch, isReady]);

  const handleApprove = async (userId: string) => {
    try {
      await apiFetch(`/api/admin/users/${userId}/approve`, { method: 'POST' });
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      toast.success('User approved');
    } catch (error) {
      toast.error('Failed to approve user');
    }
  };

  const handleReject = async (userId: string) => {
    try {
      await apiFetch(`/api/admin/users/${userId}/reject`, { method: 'POST' });
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      toast.success('User rejected');
    } catch (error) {
      toast.error('Failed to reject user');
    }
  };

  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold mb-6 flex items-center gap-2">
        <Clock className="h-6 w-6" />
        Pending Approvals
      </h1>

      <Card>
        <CardHeader>
          <CardTitle>Awaiting Approval ({loading ? '...' : users.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center py-8">
              <OrbitLoader size="sm" />
            </div>
          ) : users.length === 0 ? (
            <p className="text-center text-muted-foreground py-8">
              No pending approvals
            </p>
          ) : (
            <div className="space-y-3">
              {users.map((user) => (
                <div
                  key={user.id}
                  className="flex items-center justify-between p-4 rounded-lg border"
                >
                  <div className="flex items-center gap-3">
                    <Avatar>
                      <AvatarImage src={user.avatarUrl || ''} />
                      <AvatarFallback>{user.name?.charAt(0) || 'U'}</AvatarFallback>
                    </Avatar>
                    <div>
                      <p className="font-medium">{user.name}</p>
                      <p className="text-sm text-muted-foreground">{user.email}</p>
                      <p className="text-xs text-muted-foreground">
                        Signed up {new Date(user.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => handleApprove(user.id)}>
                      <Check className="mr-1 h-4 w-4" />
                      Approve
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => handleReject(user.id)}>
                      <X className="mr-1 h-4 w-4" />
                      Reject
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
