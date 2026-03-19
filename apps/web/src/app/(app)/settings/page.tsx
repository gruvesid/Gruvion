'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useEffect, useState } from 'react';
import { Settings, Globe, Compass, BookOpen, Palette, User, Database, ExternalLink, Loader2, AlertCircle, Activity, Key, Building2, Cpu, Shield, Users, Server, BarChart3, Link2, Network, Sparkles } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useTimezone } from '@/hooks/useTimezone';
import { useTheme, type Theme } from '@/providers/theme-provider';
import { startGuidedTour } from '@/components/guided-tour';
import { useApi } from '@/hooks/useApi';

function openOrbitGuide() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('orbit-open-guide'));
  }
}

const THEME_OPTIONS: { value: Theme; label: string }[] = [
  { value: 'standard', label: 'Gruveon (cream + lime)' },
  { value: 'light', label: 'Daylight (white)' },
  { value: 'dark', label: 'Batman Dark' },
  { value: 'anime', label: 'Harley Quinn (purple + pink)' },
  { value: 'spiderverse', label: 'Spider-Verse (navy + cyan)' },
  { value: 'lionking', label: 'Lion King (crimson + gold)' },
  { value: 'deadpool', label: 'Deadpool & Wolverine (red + gold)' },
  { value: 'chupachups', label: 'Chupa Chups Bites (yellow + orange + pink)' },
];

interface VectorDbStatus {
  backend: 'qdrant' | 'faiss';
  reachable: boolean;
  collections: string[];
  qdrantUrl: string | null;
  dashboardUrl: string | null;
  aiServiceReachable: boolean;
  error?: string;
  hint?: string;
}

export default function SettingsPage() {
  const { data: session } = useSession();
  const [timezone, setTimezone, timezoneOptions] = useTimezone();
  const { theme, setTheme } = useTheme();
  const { apiFetch, isReady } = useApi();
  const [vectorStatus, setVectorStatus] = useState<VectorDbStatus | null>(null);
  const [vectorLoading, setVectorLoading] = useState(true);

  useEffect(() => {
    if (!isReady) return;
    let cancelled = false;
    setVectorLoading(true);
    apiFetch('/api/vector-db/status')
      .then((data) => { if (!cancelled) setVectorStatus(data); })
      .catch(() => { if (!cancelled) setVectorStatus(null); })
      .finally(() => { if (!cancelled) setVectorLoading(false); });
    return () => { cancelled = true; };
  }, [isReady, apiFetch]);

  return (
    <div className="min-h-full overflow-y-auto scrollbar-premium p-4 sm:p-6 lg:p-8">
      <div className="max-w-4xl mx-auto">
        {/* Compact header */}
        <header className="mb-6">
          <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Settings className="h-5 w-5 text-muted-foreground" />
            Settings
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">Manage your account and preferences</p>
        </header>

        {/* Two-column grid: compact cards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Profile — compact */}
          <Card className="border border-border/80 shadow-sm rounded-xl overflow-hidden">
            <CardHeader className="py-3 px-4 pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <User className="h-4 w-4 text-muted-foreground" />
                Profile
              </CardTitle>
            </CardHeader>
            <CardContent className="py-2 px-4 pb-4">
              <div className="flex items-center gap-3">
                <Avatar className="h-10 w-10 rounded-lg">
                  <AvatarImage src={session?.user?.image || ''} />
                  <AvatarFallback className="rounded-lg text-sm">
                    {session?.user?.name?.charAt(0) || 'U'}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{session?.user?.name}</p>
                  <p className="text-xs text-muted-foreground truncate">{session?.user?.email}</p>
                  <Badge variant="secondary" className="mt-1 text-[10px] px-1.5 py-0">
                    {session?.user?.role || 'user'}
                  </Badge>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Theme — compact */}
          <Card className="border border-border/80 shadow-sm rounded-xl overflow-hidden">
            <CardHeader className="py-3 px-4 pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Palette className="h-4 w-4 text-muted-foreground" />
                Theme
              </CardTitle>
              <CardDescription className="text-xs">Appearance</CardDescription>
            </CardHeader>
            <CardContent className="py-2 px-4 pb-4">
              <Select
                value={theme}
                onValueChange={(v) => {
                  const next = v as Theme;
                  setTheme(next);
                  apiFetch('/api/auth/me/preferences', {
                    method: 'PATCH',
                    body: JSON.stringify({ theme: next }),
                  }).catch(() => {});
                }}
              >
                <SelectTrigger className="h-9 w-full">
                  <SelectValue placeholder="Select theme" />
                </SelectTrigger>
                <SelectContent>
                  {THEME_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </CardContent>
          </Card>

          {/* Vector Database — status and link to dashboard */}
          <Card className="border border-border/80 shadow-sm rounded-xl overflow-hidden">
            <CardHeader className="py-3 px-4 pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Database className="h-4 w-4 text-muted-foreground" />
                Vector Database
              </CardTitle>
              <CardDescription className="text-xs">
                Used for Agent Chat RAG and Sense. Run &quot;Index to Qdrant&quot; from each org to populate.
              </CardDescription>
            </CardHeader>
            <CardContent className="py-2 px-4 pb-4">
              {vectorLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Checking status…
                </div>
              ) : vectorStatus ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {vectorStatus.backend === 'qdrant' ? 'Qdrant' : 'FAISS'}
                    </Badge>
                    {vectorStatus.aiServiceReachable ? (
                      vectorStatus.reachable ? (
                        <Badge className="text-[10px] px-1.5 py-0 bg-emerald-600 hover:bg-emerald-600">Reachable</Badge>
                      ) : (
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 text-amber-600">
                          Vector store not reachable
                        </Badge>
                      )
                    ) : (
                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0 flex items-center gap-1">
                        <AlertCircle className="h-3 w-3" />
                        AI service offline
                      </Badge>
                    )}
                  </div>
                  {vectorStatus.backend === 'qdrant' && (
                    <p className="text-xs text-muted-foreground">
                      Collections: {vectorStatus.collections?.length ?? 0}
                      {vectorStatus.dashboardUrl && (
                        <>
                          {' · '}
                          <a
                            href={vectorStatus.dashboardUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary hover:underline inline-flex items-center gap-0.5"
                          >
                            Open dashboard
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </>
                      )}
                    </p>
                  )}
                  {vectorStatus.error && (
                    <p className="text-xs text-muted-foreground" title={vectorStatus.error}>
                      {vectorStatus.error}
                    </p>
                  )}
                  {vectorStatus.hint && (
                    <p className="text-xs text-muted-foreground mt-1 border-l-2 border-primary/50 pl-2">
                      {vectorStatus.hint}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Unable to load vector DB status.</p>
              )}
            </CardContent>
          </Card>

          {/* Help: Guide + Tour — one card, two actions */}
          <Card className="border border-border/80 shadow-sm rounded-xl overflow-hidden lg:col-span-2">
            <CardHeader className="py-3 px-4 pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-muted-foreground" />
                Help & onboarding
              </CardTitle>
              <CardDescription className="text-xs">Guides and quick tour</CardDescription>
            </CardHeader>
            <CardContent className="py-2 px-4 pb-4 flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={openOrbitGuide} className="h-9">
                <BookOpen className="h-3.5 w-3.5 mr-1.5" />
                Gruveon Guide
              </Button>
              <Button variant="outline" size="sm" onClick={() => startGuidedTour()} className="h-9">
                <Compass className="h-3.5 w-3.5 mr-1.5" />
                Show tour again
              </Button>
            </CardContent>
          </Card>

          {/* Preferences — compact */}
          <Card className="border border-border/80 shadow-sm rounded-xl overflow-hidden">
            <CardHeader className="py-3 px-4 pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Globe className="h-4 w-4 text-muted-foreground" />
                Time zone
              </CardTitle>
              <CardDescription className="text-xs">Dates and times across the app</CardDescription>
            </CardHeader>
            <CardContent className="py-2 px-4 pb-4">
              <Select value={timezone === '' ? '__browser__' : timezone} onValueChange={(v) => setTimezone(v === '__browser__' ? '' : v)}>
                <SelectTrigger className="h-9 w-full">
                  <SelectValue placeholder="Select time zone" />
                </SelectTrigger>
                <SelectContent>
                  {timezoneOptions.map((opt) => (
                    <SelectItem key={opt.value || '__browser__'} value={opt.value === '' ? '__browser__' : opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </CardContent>
          </Card>

          {/* Account — compact */}
          <Card className="border border-border/80 shadow-sm rounded-xl overflow-hidden">
            <CardHeader className="py-3 px-4 pb-2">
              <CardTitle className="text-sm font-medium">Account</CardTitle>
              <CardDescription className="text-xs">Auth, plan, role</CardDescription>
            </CardHeader>
            <CardContent className="py-2 px-4 pb-4 space-y-0">
              <div className="flex justify-between items-center py-2 border-b border-border/60">
                <div>
                  <p className="text-sm font-medium">Organization</p>
                  <p className="text-xs text-muted-foreground">Workspaces &amp; members</p>
                </div>
                <Button variant="outline" size="sm" asChild className="h-9">
                  <Link href="/settings/organization">
                    <Building2 className="h-3.5 w-3.5 mr-1.5" />
                    Manage
                  </Link>
                </Button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/60">
                <div>
                  <p className="text-sm font-medium">Activity</p>
                  <p className="text-xs text-muted-foreground">Audit log</p>
                </div>
                <Button variant="outline" size="sm" asChild className="h-9">
                  <Link href="/settings/activity">
                    <Activity className="h-3.5 w-3.5 mr-1.5" />
                    View
                  </Link>
                </Button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/60">
                <div>
                  <p className="text-sm font-medium">API Keys</p>
                  <p className="text-xs text-muted-foreground">Create & revoke keys</p>
                </div>
                <Button variant="outline" size="sm" asChild className="h-9">
                  <Link href="/settings/api-keys">
                    <Key className="h-3.5 w-3.5 mr-1.5" />
                    Manage
                  </Link>
                </Button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/60">
                <div>
                  <p className="text-sm font-medium">Model Hub</p>
                  <p className="text-xs text-muted-foreground">LLM routing & costs</p>
                </div>
                <Button variant="outline" size="sm" asChild className="h-9">
                  <Link href="/settings/model-hub">
                    <Cpu className="h-3.5 w-3.5 mr-1.5" />
                    View
                  </Link>
                </Button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/60">
                <div>
                  <p className="text-sm font-medium">Security</p>
                  <p className="text-xs text-muted-foreground">Guardrails & PII detection</p>
                </div>
                <Button variant="outline" size="sm" asChild className="h-9">
                  <Link href="/settings/security">
                    <Shield className="h-3.5 w-3.5 mr-1.5" />
                    View
                  </Link>
                </Button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/60">
                <div>
                  <p className="text-sm font-medium">Permissions</p>
                  <p className="text-xs text-muted-foreground">Document access control</p>
                </div>
                <Button variant="outline" size="sm" asChild className="h-9">
                  <Link href="/settings/permissions">
                    <Users className="h-3.5 w-3.5 mr-1.5" />
                    Manage
                  </Link>
                </Button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/60">
                <div>
                  <p className="text-sm font-medium">Scaling</p>
                  <p className="text-xs text-muted-foreground">Cache & rate limits</p>
                </div>
                <Button variant="outline" size="sm" asChild className="h-9">
                  <Link href="/settings/scaling">
                    <Server className="h-3.5 w-3.5 mr-1.5" />
                    View
                  </Link>
                </Button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/60">
                <div>
                  <p className="text-sm font-medium">Analytics</p>
                  <p className="text-xs text-muted-foreground">Usage & insights</p>
                </div>
                <Button variant="outline" size="sm" asChild className="h-9">
                  <Link href="/analytics">
                    <BarChart3 className="h-3.5 w-3.5 mr-1.5" />
                    View
                  </Link>
                </Button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/60">
                <div>
                  <p className="text-sm font-medium">Go Links</p>
                  <p className="text-xs text-muted-foreground">Short URL redirects</p>
                </div>
                <Button variant="outline" size="sm" asChild className="h-9">
                  <Link href="/settings/go-links">
                    <Link2 className="h-3.5 w-3.5 mr-1.5" />
                    Manage
                  </Link>
                </Button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/60">
                <div>
                  <p className="text-sm font-medium">Enterprise Graph</p>
                  <p className="text-xs text-muted-foreground">People & document relationships</p>
                </div>
                <Button variant="outline" size="sm" asChild className="h-9">
                  <Link href="/settings/enterprise-graph">
                    <Network className="h-3.5 w-3.5 mr-1.5" />
                    Explore
                  </Link>
                </Button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/60">
                <div>
                  <p className="text-sm font-medium">Personalization</p>
                  <p className="text-xs text-muted-foreground">Search preferences & signals</p>
                </div>
                <Button variant="outline" size="sm" asChild className="h-9">
                  <Link href="/settings/personalization">
                    <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                    Configure
                  </Link>
                </Button>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/60">
                <div>
                  <p className="text-sm font-medium">Authentication</p>
                  <p className="text-xs text-muted-foreground">Google OAuth</p>
                </div>
                <Badge className="text-[10px] px-1.5 py-0">Connected</Badge>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/60">
                <div>
                  <p className="text-sm font-medium">Plan</p>
                  <p className="text-xs text-muted-foreground">Subscription</p>
                </div>
                <Badge variant="outline" className="text-[10px] px-1.5 py-0">Free</Badge>
              </div>
              <div className="flex justify-between items-center py-2">
                <div>
                  <p className="text-sm font-medium">Role</p>
                  <p className="text-xs text-muted-foreground">Access level</p>
                </div>
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                  {session?.user?.role || 'user'}
                </Badge>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
