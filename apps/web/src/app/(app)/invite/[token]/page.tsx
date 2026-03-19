'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { Loader2, Mail, Building2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useApi } from '@/hooks/useApi';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001';

interface InviteInfo {
  id: string;
  orgId: string;
  orgName?: string;
  email: string;
  role: string;
  expiresAt: string;
}

export default function InviteAcceptPage() {
  const params = useParams();
  const router = useRouter();
  const token = params.token as string;
  const { data: session, status } = useSession();
  const { apiFetch, isReady } = useApi();
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      setError('Invalid invite link');
      return;
    }
    fetch(`${API_URL}/v1/invites/${token}`)
      .then((res) => {
        if (!res.ok) return res.json().then((b) => { throw new Error(b.error || 'Invite not found'); });
        return res.json();
      })
      .then((data: { invite?: InviteInfo }) => setInvite(data.invite || null))
      .catch((e) => setError(e.message || 'Invite not found or expired'))
      .finally(() => setLoading(false));
  }, [token]);

  const handleAccept = async () => {
    if (!token || !isReady) return;
    setAccepting(true);
    setError(null);
    try {
      const data = await apiFetch('/v1/invites/accept', {
        method: 'POST',
        body: JSON.stringify({ token }),
      }) as { organizationId?: string };
      router.push(`/settings/organization${data.organizationId ? `?joined=${data.organizationId}` : ''}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to accept invite');
    } finally {
      setAccepting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-full flex items-center justify-center p-8">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !invite) {
    return (
      <div className="min-h-full flex items-center justify-center p-8">
        <Card className="max-w-md w-full border border-border/80">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Mail className="h-5 w-5 text-muted-foreground" />
              Invalid or expired invite
            </CardTitle>
            <CardDescription>{error}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline" className="w-full">
              <Link href="/dashboard">Go to dashboard</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const notSignedIn = status !== 'authenticated' || !session;

  return (
    <div className="min-h-full flex items-center justify-center p-8">
      <Card className="max-w-md w-full border border-border/80 shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-muted-foreground" />
            You&apos;re invited
          </CardTitle>
          <CardDescription>
            Join <strong>{invite.orgName || 'an organization'}</strong> as <strong>{invite.role}</strong>.
            {invite.email && (
              <span className="block mt-1 text-muted-foreground">Invitation was sent to {invite.email}</span>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {notSignedIn ? (
            <>
              <p className="text-sm text-muted-foreground">Sign in to accept this invite.</p>
              <Button asChild className="w-full">
                <Link href={`/login?callbackUrl=${encodeURIComponent(`/invite/${token}`)}`}>
                  Sign in to accept
                </Link>
              </Button>
              <Button asChild variant="outline" className="w-full">
                <Link href="/">Cancel</Link>
              </Button>
            </>
          ) : (
            <>
              {error && <p className="text-sm text-destructive">{error}</p>}
              <Button
                className="w-full"
                onClick={handleAccept}
                disabled={accepting || !isReady}
              >
                {accepting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Accept invite
              </Button>
              <Button asChild variant="outline" className="w-full">
                <Link href="/settings/organization">Decline</Link>
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
