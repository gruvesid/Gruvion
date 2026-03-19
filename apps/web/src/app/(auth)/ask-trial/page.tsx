'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { OrbitLoader } from '@/components/orbit-loader';

export default function AskTrialPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [responseStatus, setResponseStatus] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setResponseStatus('');

    if (!name.trim() || !email.trim()) {
      setError('Name and email are required.');
      return;
    }

    setIsLoading(true);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001';
      const res = await fetch(`${apiUrl}/api/auth/request-trial`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), email: email.trim().toLowerCase(), company: company.trim() || undefined }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.error || 'Request failed');
        return;
      }

      // Show status-aware message
      setResponseStatus(data.status || 'pending');
      setSuccess(data.message || 'Trial request submitted. We will review and email you within 1–2 business days.');

      // Clear form only for brand-new successful submissions
      if (!data.id) {
        setName('');
        setEmail('');
        setCompany('');
      }
    } catch (err) {
      const msg =
        err instanceof TypeError && (err as TypeError).message?.includes?.('fetch')
          ? 'Cannot reach the server. Please ensure the API is running.'
          : err instanceof Error
            ? err.message
            : 'An unexpected error occurred';
      setError(msg);
      console.error('Trial request error:', err);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="w-full max-w-[400px] mx-auto">
      <div className="lg:hidden flex flex-col items-center mb-8">
        <img src="/gruve-logo.svg" alt="Gruve" className="h-10 mb-3 invert" />
        <h1 className="text-xl font-bold tracking-tight text-foreground">Gruveon</h1>
        <p className="text-sm text-muted-foreground">A system that moves intelligently and endures at massive scale.</p>
      </div>

      <div className="mb-8">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">Request a trial</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Get access to Gruveon. We will review your request and email you an activation link.
        </p>
      </div>

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {success && (
        <Alert
          className={`mb-6 ${
            responseStatus === 'rejected'
              ? 'border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800 dark:bg-orange-950/50 dark:text-orange-200'
              : responseStatus === 'exists' || responseStatus === 'approved'
              ? 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
          }`}
        >
          <AlertDescription>{success}</AlertDescription>
        </Alert>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="name" className="text-sm font-medium">Full name</Label>
          <Input
            id="name"
            type="text"
            placeholder="John Doe"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            disabled={isLoading}
            className="h-11"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="email" className="text-sm font-medium">Work email</Label>
          <Input
            id="email"
            type="email"
            placeholder="name@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            disabled={isLoading}
            className="h-11"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="company" className="text-sm font-medium">Company (optional)</Label>
          <Input
            id="company"
            type="text"
            placeholder="Acme Inc."
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            disabled={isLoading}
            className="h-11"
          />
        </div>

        <Button type="submit" className="w-full h-11 font-medium" disabled={isLoading}>
          {isLoading ? (
            <span className="flex items-center justify-center gap-2">
              <OrbitLoader size="sm" />
              Submitting...
            </span>
          ) : (
            'Request trial'
          )}
        </Button>
      </form>

      <div className="relative my-8">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center text-xs">
          <span className="bg-background px-3 text-muted-foreground">Already have an account?</span>
        </div>
      </div>

      <Link href="/login" className="block">
        <Button variant="outline" className="w-full h-11 font-medium">
          Sign in
        </Button>
      </Link>
    </div>
  );
}
