'use client';

import { useSession } from 'next-auth/react';
import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Brain, Database, Cloud, Zap, Sparkles, Search, AlertCircle, ArrowRight, CheckCircle2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useApi } from '@/hooks/useApi';
import { useConnections } from '@/hooks/useConnections';
import { OrbitLoader } from '@/components/orbit-loader';

/**
 * Dashboard = Overview / Control center.
 * Shows environment status (LLM, Vector, Orgs) and quick access to agentic apps (Shift, Sense, Orbit).
 * Detailed org list and CRM transformation live in Shift.
 */
export default function DashboardPage() {
  const { data: session } = useSession();
  const { apiFetch, isReady, connectionError } = useApi();
  const { hasLLM, hasVector, loading: connectionsLoading } = useConnections();
  const [orgCount, setOrgCount] = useState<number | null>(null);
  const [loadingOrgs, setLoadingOrgs] = useState(true);

  useEffect(() => {
    if (connectionError) setLoadingOrgs(false);
  }, [connectionError]);

  const fetchOrgCount = useCallback(async () => {
    try {
      const data = await apiFetch('/api/orgs');
      const orgs = data.orgs || [];
      setOrgCount(Array.isArray(orgs) ? orgs.length : 0);
    } catch {
      setOrgCount(0);
    } finally {
      setLoadingOrgs(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (!isReady) return;
    fetchOrgCount();
  }, [isReady, fetchOrgCount]);

  return (
    <div data-tour="tour-dashboard-content">
      <div className="orbit-page-header px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-4 sm:pb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground">Dashboard</h1>
          <p className="text-muted-foreground mt-1 text-sm sm:text-base">
            Your control center — environment status and quick access to agentic apps
          </p>
        </div>
      </div>

      <div className="p-4 sm:p-6 lg:p-8">
        {connectionError && (
          <Alert variant="destructive" className="mb-6">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              Cannot connect to the API. Make sure the API server is running (e.g. <code className="text-xs bg-black/10 dark:bg-white/10 px-1 rounded">pnpm run dev</code> in <code className="text-xs bg-black/10 dark:bg-white/10 px-1 rounded">apps/api</code>). Data will load once connected.
            </AlertDescription>
          </Alert>
        )}

        {/* Environment status */}
        <section className="mb-8">
          <h2 className="text-lg font-semibold text-foreground mb-4">Environment status</h2>
          <p className="text-sm text-muted-foreground mb-4">
            These connections are shared by Shift, Sense, and Orbit. Set them up once in the sidebar.
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="border border-border/80 shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium">LLM</CardTitle>
                {connectionsLoading ? (
                  <OrbitLoader size="sm" />
                ) : hasLLM ? (
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                ) : (
                  <span className="text-xs text-amber-600">Not connected</span>
                )}
              </CardHeader>
              <CardContent>
                <p className="text-xs text-muted-foreground mb-3">
                  Used for agents, chat, and AI features across all apps.
                </p>
                {!hasLLM && (
                  <Button variant="outline" size="sm" asChild>
                    <Link href="/llm">Connect LLM</Link>
                  </Button>
                )}
              </CardContent>
            </Card>

            <Card className="border border-border/80 shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium">Vector store</CardTitle>
                {connectionsLoading ? (
                  <OrbitLoader size="sm" />
                ) : hasVector ? (
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                ) : (
                  <span className="text-xs text-amber-600">Not connected</span>
                )}
              </CardHeader>
              <CardContent>
                <p className="text-xs text-muted-foreground mb-3">
                  Used for RAG, search, and knowledge in Orbit and Sense.
                </p>
                {!hasVector && (
                  <Button variant="outline" size="sm" asChild>
                    <Link href="/vector">Connect Vector</Link>
                  </Button>
                )}
              </CardContent>
            </Card>

            <Card className="border border-border/80 shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium">Salesforce orgs</CardTitle>
                {loadingOrgs ? (
                  <OrbitLoader size="sm" />
                ) : (
                  <span className="text-lg font-semibold">{orgCount ?? 0}</span>
                )}
              </CardHeader>
              <CardContent>
                <p className="text-xs text-muted-foreground mb-3">
                  Manage orgs and run CRM transformation in Shift.
                </p>
                <Button variant="outline" size="sm" asChild>
                  <Link href="/shift">
                    Open Shift <ArrowRight className="ml-1 h-3.5 w-3.5" />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          </div>
        </section>

        {/* Quick access to agentic apps */}
        <section>
          <h2 className="text-lg font-semibold text-foreground mb-4">Agentic apps</h2>
          <p className="text-sm text-muted-foreground mb-4">
            Jump to the app you need. Each uses the LLM and Vector connections above.
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="border border-border/80 shadow-sm hover:border-primary/30 transition-colors">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                    <Zap className="h-5 w-5 text-primary" />
                  </div>
                  <CardTitle className="text-base">Shift</CardTitle>
                </div>
                <CardDescription>
                  Intelligent CRM transformation and deployment powered by agents. Connect and manage Salesforce orgs, run agent chat.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild className="w-full sm:w-auto">
                  <Link href="/shift">
                    Open Shift <ArrowRight className="ml-2 h-4 w-4" />
                  </Link>
                </Button>
              </CardContent>
            </Card>

            <Card className="border border-border/80 shadow-sm hover:border-primary/30 transition-colors">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                    <Sparkles className="h-5 w-5 text-primary" />
                  </div>
                  <CardTitle className="text-base">Sense</CardTitle>
                </div>
                <CardDescription>
                  Making sense of your business data. Ask questions, get charts and reports.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild className="w-full sm:w-auto">
                  <Link href="/wisdom">
                    Open Sense <ArrowRight className="ml-2 h-4 w-4" />
                  </Link>
                </Button>
              </CardContent>
            </Card>

            <Card className="border border-border/80 shadow-sm hover:border-primary/30 transition-colors">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                    <Search className="h-5 w-5 text-primary" />
                  </div>
                  <CardTitle className="text-base">Orbit</CardTitle>
                </div>
                <CardDescription>
                  Where agents, data, workflows, and knowledge move in rhythm. Data sources, agents, and workflows.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild className="w-full sm:w-auto">
                  <Link href="/orbit">
                    Open Orbit <ArrowRight className="ml-2 h-4 w-4" />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          </div>
        </section>
      </div>
    </div>
  );
}
