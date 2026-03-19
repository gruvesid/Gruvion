'use client';

import { signIn, useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { OrbitLoader } from '@/components/orbit-loader';

export default function LoginPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const authError = searchParams.get('error');
  const verified = searchParams.get('verified');
  const reset = searchParams.get('reset');

  useEffect(() => {
    if (session) {
      router.push('/dashboard');
    }
  }, [session, router]);

  useEffect(() => {
    if (authError === 'CredentialsSignin') {
      setError('Invalid email or password');
    }
    if (verified) {
      setSuccessMsg('Email verified successfully! Please sign in.');
    }
    if (reset) {
      setSuccessMsg('Password reset successful! Please sign in with your new password.');
    }
  }, [authError, verified, reset]);

  if (status === 'loading') {
    return (
      <div className="flex items-center justify-center w-full min-h-[400px]">
        <OrbitLoader size="md" />
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001';
      const checkRes = await fetch(`${apiUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const checkData = await checkRes.json();

      if (checkData.requiresVerification) {
        const params = new URLSearchParams({ email });
        if (checkData.devOTP) params.set('devOTP', checkData.devOTP);
        params.set('_p', btoa(password));
        router.push(`/verify-email?${params.toString()}`);
        return;
      }

      if (!checkRes.ok) {
        if (checkData.trialExpired) {
          setError('Your trial period has ended. Please contact us to extend or upgrade your access.');
        } else {
          setError(checkData.error || 'Invalid email or password');
        }
        setIsLoading(false);
        return;
      }

      const result = await signIn('credentials', {
        email,
        password,
        redirect: false,
      });

      if (result?.error) {
        setError(
          result.error === 'CredentialsSignin'
            ? 'Invalid email or password'
            : result.error
        );
      } else if (result?.ok) {
        router.push('/dashboard');
      }
    } catch {
      setError('An unexpected error occurred');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="w-full mx-auto">
      {/* Mobile logo — default: white logo (same as dark theme) */}
      <div className="lg:hidden flex flex-col items-center mb-10">
        <img
          src="/gruve-logo.svg"
          alt="Gruve"
          className="h-10 mb-3 invert"
        />
        <h1 className="text-2xl font-bold tracking-tighter text-foreground">Gruveon</h1>
        <p className="text-sm text-muted-foreground mt-1">A system that moves intelligently and endures at massive scale.</p>
      </div>

      {/* Form header */}
      <div className="mb-8">
        <h2 className="text-2xl xl:text-3xl font-semibold tracking-tight text-foreground">
          Welcome back
        </h2>
        <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
          Enter your credentials to access your account
        </p>
      </div>

      {/* Alerts */}
      {error && (
        <Alert variant="destructive" className="mb-6 rounded-lg">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {successMsg && (
        <Alert className="mb-6 rounded-lg border-emerald-200 bg-emerald-50 text-emerald-800">
          <AlertDescription>{successMsg}</AlertDescription>
        </Alert>
      )}

      {/* Form */}
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="email" className="text-sm font-medium text-foreground">
            Email address
          </Label>
          <Input
            id="email"
            type="email"
            placeholder="name@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            disabled={isLoading}
            className="h-11 rounded-lg border-border/80 bg-background transition-shadow focus:shadow-md focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password" className="text-sm font-medium text-foreground">
              Password
            </Label>
            <Link
              href="/forgot-password"
              className="text-xs text-muted-foreground hover:text-primary transition-colors"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={isLoading}
              minLength={8}
              className="h-11 pr-10 rounded-lg border-border/80 bg-background transition-shadow focus:shadow-md focus:ring-2 focus:ring-primary/20"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
              tabIndex={-1}
            >
              {showPassword ? (
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                  <line x1="1" y1="1" x2="23" y2="23" />
                </svg>
              ) : (
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              )}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          className="w-full h-12 rounded-lg font-semibold transition-all duration-200 hover:shadow-lg hover:brightness-105"
          disabled={isLoading}
        >
          {isLoading ? (
            <span className="flex items-center gap-2">
              <svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              Signing in...
            </span>
          ) : (
            'Sign In'
          )}
        </Button>
      </form>

      {/* Divider */}
      <div className="relative my-8">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border/80" />
        </div>
        <div className="relative flex justify-center text-xs">
          <span className="bg-gradient-to-br from-[#faf9f7] to-[#f5f3ef] dark:from-background dark:to-background px-3 text-muted-foreground">
            New to Gruveon?
          </span>
        </div>
      </div>

      {/* Request trial link */}
      <Link href="/ask-trial" className="block">
        <Button
          variant="outline"
          className="w-full h-12 rounded-lg font-semibold border-border/80 bg-background/80 transition-all duration-200 hover:bg-muted/60 hover:shadow-sm"
        >
          Request a trial
        </Button>
      </Link>
    </div>
  );
}
