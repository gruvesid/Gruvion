'use client';

import { useEffect, useState } from 'react';
import { Check, X, Calendar, Building2, Mail, User } from 'lucide-react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { useApi } from '@/hooks/useApi';

interface TrialRequest {
  id: string;
  email: string;
  name: string;
  company: string | null;
  status: string;
  createdAt: string;
  approvedAt: string | null;
}

export default function TrialRequestsPage() {
  const [requests, setRequests] = useState<TrialRequest[]>([]);
  const [status, setStatus] = useState<string>('pending');
  const [loading, setLoading] = useState(true);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [approveDialog, setApproveDialog] = useState<{ open: boolean; req: TrialRequest | null }>({
    open: false,
    req: null,
  });
  const [trialDays, setTrialDays] = useState(30);
  const { apiFetch, isReady } = useApi();

  async function fetchRequests() {
    setLoading(true);
    try {
      const data = await apiFetch(`/api/admin/trial-requests?status=${status}`);
      setRequests(data.requests || []);
    } catch (error) {
      console.error('Failed to fetch trial requests:', error);
      toast.error('Failed to load trial requests');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!isReady) return;
    fetchRequests();
  }, [status, apiFetch, isReady]);

  const handleApprove = async () => {
    const req = approveDialog.req;
    if (!req) return;
    setApprovingId(req.id);
    try {
      await apiFetch(`/api/admin/trial-requests/${req.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ trialDays }),
      });
      toast.success('Activation email sent to the user.');
      setApproveDialog({ open: false, req: null });
      fetchRequests();
    } catch (error) {
      toast.error('Failed to approve');
    } finally {
      setApprovingId(null);
    }
  };

  const handleReject = async (id: string) => {
    setRejectingId(id);
    try {
      await apiFetch(`/api/admin/trial-requests/${id}/reject`, { method: 'POST' });
      toast.success('Trial request has been rejected.');
      fetchRequests();
    } catch (error) {
      toast.error('Failed to reject');
    } finally {
      setRejectingId(null);
    }
  };

  return (
    <div className="p-8">
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="text-2xl font-bold">Trial Requests</h1>
          <p className="text-muted-foreground mt-1">
            Review and approve trial requests. Approved users receive an activation email.
          </p>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Trial Requests</CardTitle>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="approved">Approved</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="py-12 text-center text-muted-foreground">Loading...</div>
            ) : requests.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground">
                No {status} trial requests.
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Requested</TableHead>
                    {status !== 'pending' && <TableHead>Processed</TableHead>}
                    {status === 'pending' && <TableHead className="text-right">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {requests.map((req) => (
                    <TableRow key={req.id}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4 text-muted-foreground" />
                          <span className="font-medium">{req.name}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Mail className="h-4 w-4 text-muted-foreground" />
                          {req.email}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Building2 className="h-4 w-4 text-muted-foreground" />
                          {req.company || '—'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Calendar className="h-4 w-4 text-muted-foreground" />
                          {new Date(req.createdAt).toLocaleDateString()} {new Date(req.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </TableCell>
                      {status !== 'pending' && (
                        <TableCell>
                          {req.approvedAt
                            ? new Date(req.approvedAt).toLocaleDateString()
                            : '—'}
                        </TableCell>
                      )}
                      {status === 'pending' && (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-destructive hover:text-destructive"
                              disabled={rejectingId === req.id}
                              onClick={() => handleReject(req.id)}
                            >
                              <X className="h-4 w-4 mr-1" />
                              Reject
                            </Button>
                            <Button
                              size="sm"
                              disabled={approvingId === req.id}
                              onClick={() => setApproveDialog({ open: true, req })}
                            >
                              <Check className="h-4 w-4 mr-1" />
                              Approve
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={approveDialog.open} onOpenChange={(open) => !approvingId && setApproveDialog((p) => ({ ...p, open }))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve Trial</DialogTitle>
            <DialogDescription>
              Set the trial length and approve. The user will receive an activation email to set
              their password and activate their account.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            {approveDialog.req && (
              <div className="rounded-lg border p-4 space-y-2">
                <p className="font-medium">{approveDialog.req.name}</p>
                <p className="text-sm text-muted-foreground">{approveDialog.req.email}</p>
                {approveDialog.req.company && (
                  <p className="text-sm text-muted-foreground">{approveDialog.req.company}</p>
                )}
              </div>
            )}
            <div className="grid gap-2">
              <Label>Trial duration (days)</Label>
              <Input
                type="number"
                min={1}
                max={365}
                value={trialDays}
                onChange={(e) => setTrialDays(parseInt(e.target.value, 10) || 30)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setApproveDialog({ open: false, req: null })}>
              Cancel
            </Button>
            <Button onClick={handleApprove} disabled={approvingId !== null}>
              {approvingId ? 'Approving...' : 'Approve & send email'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
