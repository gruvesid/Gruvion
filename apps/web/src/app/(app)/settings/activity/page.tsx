'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Activity, ArrowLeft, Loader2, Filter } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useApi } from '@/hooks/useApi';

interface AuditEntry {
  id: string;
  userId: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  sourceApp: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  severity: string;
  createdAt: string;
}

export default function ActivityPage() {
  const { apiFetch, isReady } = useApi();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [sourceApp, setSourceApp] = useState<string>('all');
  const [severity, setSeverity] = useState<string>('all');

  useEffect(() => {
    if (!isReady) return;
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (sourceApp && sourceApp !== 'all') params.set('source_app', sourceApp);
    if (severity && severity !== 'all') params.set('severity', severity);
    const q = params.toString();
    apiFetch(`/v1/audit${q ? `?${q}` : ''}`)
      .then((data: { entries: AuditEntry[] }) => { if (!cancelled) setEntries(data.entries || []); })
      .catch(() => { if (!cancelled) setEntries([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [isReady, apiFetch, sourceApp, severity]);

  return (
    <div className="min-h-full overflow-y-auto scrollbar-premium p-4 sm:p-6 lg:p-8">
      <div className="max-w-5xl mx-auto">
        <header className="mb-6 flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/settings">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
              <Activity className="h-5 w-5 text-muted-foreground" />
              Activity
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">Recent actions and audit log</p>
          </div>
        </header>

        <Card className="border border-border/80 shadow-sm rounded-xl overflow-hidden">
          <CardHeader className="py-3 px-4 pb-2 flex flex-row items-center justify-between gap-4">
            <div>
              <CardTitle className="text-sm font-medium">Audit log</CardTitle>
              <CardDescription className="text-xs">Filter by source or severity</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Select value={sourceApp} onValueChange={setSourceApp}>
                <SelectTrigger className="w-[140px] h-9">
                  <Filter className="h-3.5 w-3.5 mr-1 text-muted-foreground" />
                  <SelectValue placeholder="Source" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All sources</SelectItem>
                  <SelectItem value="connectors">Connectors</SelectItem>
                  <SelectItem value="auth">Auth</SelectItem>
                  <SelectItem value="orbit">Orbit</SelectItem>
                </SelectContent>
              </Select>
              <Select value={severity} onValueChange={setSeverity}>
                <SelectTrigger className="w-[120px] h-9">
                  <SelectValue placeholder="Severity" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="info">Info</SelectItem>
                  <SelectItem value="warning">Warning</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin mr-2" />
                Loading…
              </div>
            ) : entries.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                No activity yet. Actions like connector changes and logins will appear here.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border/60 bg-muted/40">
                      <th className="text-left font-medium py-2.5 px-4">Time</th>
                      <th className="text-left font-medium py-2.5 px-4">Action</th>
                      <th className="text-left font-medium py-2.5 px-4">Resource</th>
                      <th className="text-left font-medium py-2.5 px-4">Source</th>
                      <th className="text-left font-medium py-2.5 px-4">Severity</th>
                      <th className="text-left font-medium py-2.5 px-4">IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((e) => (
                      <tr key={e.id} className="border-b border-border/40 hover:bg-muted/20">
                        <td className="py-2 px-4 text-muted-foreground whitespace-nowrap">
                          {new Date(e.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2 px-4 font-medium">{e.action}</td>
                        <td className="py-2 px-4">
                          {e.resourceType}
                          {e.resourceId ? ` · ${e.resourceId}` : ''}
                        </td>
                        <td className="py-2 px-4 text-muted-foreground">{e.sourceApp ?? '—'}</td>
                        <td className="py-2 px-4">
                          <span
                            className={
                              e.severity === 'critical'
                                ? 'text-red-600'
                                : e.severity === 'warning'
                                  ? 'text-amber-600'
                                  : 'text-muted-foreground'
                            }
                          >
                            {e.severity}
                          </span>
                        </td>
                        <td className="py-2 px-4 text-muted-foreground font-mono text-xs">{e.ipAddress || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
