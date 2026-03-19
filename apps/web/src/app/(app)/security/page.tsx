'use client';

import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertTriangle,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Search,
  FileText,
  User,
  Clock,
  Activity,
  Filter,
  Download,
  RefreshCw,
  Eye,
  EyeOff,
  Lock,
  AlertCircle,
  CheckCircle,
  XCircle,
  Info,
} from 'lucide-react';

interface AuditEntry {
  id: string;
  timestamp: string;
  category: string;
  action: string;
  severity: string;
  userId?: string;
  orgId?: string;
  resourceType?: string;
  resourceId?: string;
  details: Record<string, unknown>;
  ipAddress?: string;
  outcome: string;
  riskScore?: number;
}

interface SecuritySummary {
  totalEvents: number;
  byCategory: Record<string, number>;
  bySeverity: Record<string, number>;
  byOutcome: Record<string, number>;
  highRiskEvents: number;
  topActions: Array<{ action: string; count: number }>;
  recentAlerts: AuditEntry[];
}

interface GuardrailPolicy {
  id: string;
  name: string;
  description: string;
  isDefault: boolean;
  enabledChecks: string[];
  strictMode: boolean;
}

interface ScanResult {
  safe?: boolean;
  allowed?: boolean;
  score: number;
  riskLevel?: string;
  summary?: string;
  threats?: Array<{ type: string; severity: string; description: string }>;
  violations?: Array<{ type: string; severity: string; message: string }>;
  hasPII?: boolean;
  entities?: Array<{ type: string; confidence: number; masked: string }>;
  detectedTopics?: string[];
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001';

export default function SecurityPage() {
  const [activeTab, setActiveTab] = useState('overview');
  const [summary, setSummary] = useState<SecuritySummary | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [policies, setPolicies] = useState<GuardrailPolicy[]>([]);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState<'24h' | '7d' | '30d'>('7d');

  const [scanText, setScanText] = useState('');
  const [scanType, setScanType] = useState<'injection' | 'pii' | 'guardrails'>('injection');
  const [selectedPolicy, setSelectedPolicy] = useState('');
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);

  const [auditFilters, setAuditFilters] = useState({
    category: '',
    severity: '',
    outcome: '',
    minRiskScore: '',
  });

  const fetchWithAuth = useCallback(async (url: string, options: RequestInit = {}) => {
    const token = localStorage.getItem('token');
    return fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...options.headers,
      },
    });
  }, []);

  const fetchSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchWithAuth(`${API_URL}/v1/security/audit/summary?range=${range}`);
      if (res.ok) {
        const data = await res.json();
        setSummary(data);
      }
    } catch (err) {
      console.error('Failed to fetch security summary:', err);
    } finally {
      setLoading(false);
    }
  }, [range, fetchWithAuth]);

  const fetchAuditLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (auditFilters.category) params.set('category', auditFilters.category);
      if (auditFilters.severity) params.set('severity', auditFilters.severity);
      if (auditFilters.outcome) params.set('outcome', auditFilters.outcome);
      if (auditFilters.minRiskScore) params.set('minRiskScore', auditFilters.minRiskScore);
      params.set('limit', '50');

      const res = await fetchWithAuth(`${API_URL}/v1/security/audit?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setAuditEntries(data.entries);
      }
    } catch (err) {
      console.error('Failed to fetch audit logs:', err);
    } finally {
      setLoading(false);
    }
  }, [auditFilters, fetchWithAuth]);

  const fetchPolicies = useCallback(async () => {
    try {
      const res = await fetchWithAuth(`${API_URL}/v1/security/guardrails/policies`);
      if (res.ok) {
        const data = await res.json();
        setPolicies(data.policies);
        const defaultPolicy = data.policies.find((p: GuardrailPolicy) => p.isDefault);
        if (defaultPolicy) setSelectedPolicy(defaultPolicy.id);
      }
    } catch (err) {
      console.error('Failed to fetch policies:', err);
    }
  }, [fetchWithAuth]);

  useEffect(() => {
    fetchSummary();
    fetchPolicies();
  }, [fetchSummary, fetchPolicies]);

  useEffect(() => {
    if (activeTab === 'audit') {
      fetchAuditLogs();
    }
  }, [activeTab, fetchAuditLogs]);

  const runScan = async () => {
    if (!scanText.trim()) return;
    setScanning(true);
    setScanResult(null);

    try {
      const endpoint = `${API_URL}/v1/security/scan/${scanType}`;
      const body: Record<string, unknown> = { text: scanText };
      if (scanType === 'guardrails' && selectedPolicy) {
        body.policyId = selectedPolicy;
      }
      if (scanType === 'pii') {
        body.mode = 'mask';
      }

      const res = await fetchWithAuth(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });

      if (res.ok) {
        const data = await res.json();
        setScanResult(data);
      } else {
        const err = await res.json();
        setScanResult({ score: 1, riskLevel: 'error', summary: err.error } as ScanResult);
      }
    } catch (err) {
      console.error('Scan failed:', err);
    } finally {
      setScanning(false);
    }
  };

  const getSeverityIcon = (severity: string) => {
    switch (severity) {
      case 'critical':
        return <AlertCircle className="h-4 w-4 text-red-500" />;
      case 'error':
        return <XCircle className="h-4 w-4 text-red-400" />;
      case 'warning':
        return <AlertTriangle className="h-4 w-4 text-yellow-500" />;
      case 'info':
        return <Info className="h-4 w-4 text-blue-500" />;
      default:
        return <CheckCircle className="h-4 w-4 text-green-500" />;
    }
  };

  const getSeverityBadge = (severity: string) => {
    const variants: Record<string, string> = {
      critical: 'bg-red-100 text-red-800 border-red-200',
      error: 'bg-red-50 text-red-700 border-red-200',
      warning: 'bg-yellow-50 text-yellow-700 border-yellow-200',
      info: 'bg-blue-50 text-blue-700 border-blue-200',
      debug: 'bg-gray-50 text-gray-700 border-gray-200',
    };
    return (
      <Badge variant="outline" className={variants[severity] || variants.debug}>
        {severity}
      </Badge>
    );
  };

  const getRiskBadge = (score: number | undefined) => {
    if (score === undefined) return null;
    let color = 'bg-green-100 text-green-800';
    if (score >= 0.7) color = 'bg-red-100 text-red-800';
    else if (score >= 0.4) color = 'bg-yellow-100 text-yellow-800';
    return (
      <Badge variant="outline" className={color}>
        Risk: {(score * 100).toFixed(0)}%
      </Badge>
    );
  };

  return (
    <div className="container mx-auto py-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-2">
            <Shield className="h-8 w-8 text-blue-600" />
            Security Center
          </h1>
          <p className="text-muted-foreground mt-1">
            Monitor threats, audit logs, and security policies
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={range} onValueChange={(v) => setRange(v as typeof range)}>
            <SelectTrigger className="w-[120px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="24h">Last 24h</SelectItem>
              <SelectItem value="7d">Last 7 days</SelectItem>
              <SelectItem value="30d">Last 30 days</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={fetchSummary} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="overview">
            <Activity className="h-4 w-4 mr-2" />
            Overview
          </TabsTrigger>
          <TabsTrigger value="scanner">
            <Search className="h-4 w-4 mr-2" />
            Scanner
          </TabsTrigger>
          <TabsTrigger value="audit">
            <FileText className="h-4 w-4 mr-2" />
            Audit Logs
          </TabsTrigger>
          <TabsTrigger value="policies">
            <Lock className="h-4 w-4 mr-2" />
            Policies
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          {summary && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">
                      Total Events
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold">{summary.totalEvents.toLocaleString()}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-red-500" />
                      High Risk Events
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold text-red-600">
                      {summary.highRiskEvents.toLocaleString()}
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                      <CheckCircle className="h-4 w-4 text-green-500" />
                      Success Rate
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold text-green-600">
                      {summary.totalEvents > 0
                        ? (
                            ((summary.byOutcome.success || 0) / summary.totalEvents) *
                            100
                          ).toFixed(1)
                        : 0}
                      %
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                      <XCircle className="h-4 w-4 text-yellow-500" />
                      Failures
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold text-yellow-600">
                      {(summary.byOutcome.failure || 0).toLocaleString()}
                    </div>
                  </CardContent>
                </Card>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Events by Category</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      {Object.entries(summary.byCategory).map(([category, count]) => (
                        <div key={category} className="flex items-center justify-between">
                          <span className="capitalize">{category.replace(/_/g, ' ')}</span>
                          <Badge variant="secondary">{count}</Badge>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Events by Severity</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      {Object.entries(summary.bySeverity).map(([severity, count]) => (
                        <div key={severity} className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            {getSeverityIcon(severity)}
                            <span className="capitalize">{severity}</span>
                          </div>
                          <Badge variant="secondary">{count}</Badge>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <AlertTriangle className="h-5 w-5 text-yellow-500" />
                    Recent Alerts
                  </CardTitle>
                  <CardDescription>High severity events requiring attention</CardDescription>
                </CardHeader>
                <CardContent>
                  {summary.recentAlerts.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground">
                      <ShieldCheck className="h-12 w-12 mx-auto mb-2 text-green-500" />
                      <p>No recent alerts - all systems secure</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {summary.recentAlerts.map((alert) => (
                        <div
                          key={alert.id}
                          className="flex items-start justify-between p-3 border rounded-lg"
                        >
                          <div className="flex items-start gap-3">
                            {getSeverityIcon(alert.severity)}
                            <div>
                              <div className="font-medium">{alert.action}</div>
                              <div className="text-sm text-muted-foreground">
                                {new Date(alert.timestamp).toLocaleString()}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {getSeverityBadge(alert.severity)}
                            {getRiskBadge(alert.riskScore)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>

        <TabsContent value="scanner" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Security Scanner</CardTitle>
                <CardDescription>
                  Scan text for prompt injections, PII, or guardrail violations
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label>Scan Type</Label>
                  <Select
                    value={scanType}
                    onValueChange={(v) => setScanType(v as typeof scanType)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="injection">Prompt Injection Detection</SelectItem>
                      <SelectItem value="pii">PII Detection</SelectItem>
                      <SelectItem value="guardrails">Guardrail Check</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {scanType === 'guardrails' && (
                  <div className="space-y-2">
                    <Label>Policy</Label>
                    <Select value={selectedPolicy} onValueChange={setSelectedPolicy}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select policy" />
                      </SelectTrigger>
                      <SelectContent>
                        {policies.map((policy) => (
                          <SelectItem key={policy.id} value={policy.id}>
                            {policy.name}
                            {policy.isDefault && ' (Default)'}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div className="space-y-2">
                  <Label>Text to Scan</Label>
                  <Textarea
                    value={scanText}
                    onChange={(e) => setScanText(e.target.value)}
                    placeholder="Enter text to scan for security issues..."
                    rows={6}
                  />
                </div>

                <Button onClick={runScan} disabled={scanning || !scanText.trim()} className="w-full">
                  {scanning ? (
                    <>
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                      Scanning...
                    </>
                  ) : (
                    <>
                      <Search className="h-4 w-4 mr-2" />
                      Run Scan
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Scan Results</CardTitle>
                <CardDescription>Analysis of the scanned content</CardDescription>
              </CardHeader>
              <CardContent>
                {!scanResult ? (
                  <div className="text-center py-12 text-muted-foreground">
                    <Shield className="h-12 w-12 mx-auto mb-2 opacity-50" />
                    <p>Run a scan to see results</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-4 rounded-lg border">
                      <div className="flex items-center gap-3">
                        {(scanResult.safe ?? scanResult.allowed) ? (
                          <ShieldCheck className="h-8 w-8 text-green-500" />
                        ) : (
                          <ShieldAlert className="h-8 w-8 text-red-500" />
                        )}
                        <div>
                          <div className="font-semibold">
                            {(scanResult.safe ?? scanResult.allowed) ? 'Safe' : 'Issues Detected'}
                          </div>
                          <div className="text-sm text-muted-foreground">
                            Risk Score: {(scanResult.score * 100).toFixed(0)}%
                          </div>
                        </div>
                      </div>
                      {scanResult.riskLevel && (
                        <Badge
                          variant="outline"
                          className={
                            scanResult.riskLevel === 'critical' || scanResult.riskLevel === 'high'
                              ? 'bg-red-100 text-red-800'
                              : scanResult.riskLevel === 'medium'
                                ? 'bg-yellow-100 text-yellow-800'
                                : 'bg-green-100 text-green-800'
                          }
                        >
                          {scanResult.riskLevel}
                        </Badge>
                      )}
                    </div>

                    {scanResult.summary && (
                      <p className="text-sm text-muted-foreground">{scanResult.summary}</p>
                    )}

                    {scanResult.threats && scanResult.threats.length > 0 && (
                      <div className="space-y-2">
                        <Label>Detected Threats</Label>
                        <div className="space-y-2">
                          {scanResult.threats.map((threat, i) => (
                            <div
                              key={i}
                              className="p-3 border rounded-lg bg-red-50 dark:bg-red-900/20"
                            >
                              <div className="flex items-center gap-2">
                                <AlertTriangle className="h-4 w-4 text-red-500" />
                                <span className="font-medium">{threat.type.replace(/_/g, ' ')}</span>
                                {getSeverityBadge(threat.severity)}
                              </div>
                              <p className="text-sm mt-1 text-muted-foreground">
                                {threat.description}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {scanResult.violations && scanResult.violations.length > 0 && (
                      <div className="space-y-2">
                        <Label>Guardrail Violations</Label>
                        <div className="space-y-2">
                          {scanResult.violations.map((violation, i) => (
                            <div
                              key={i}
                              className="p-3 border rounded-lg bg-yellow-50 dark:bg-yellow-900/20"
                            >
                              <div className="flex items-center gap-2">
                                <Lock className="h-4 w-4 text-yellow-600" />
                                <span className="font-medium">
                                  {violation.type.replace(/_/g, ' ')}
                                </span>
                                {getSeverityBadge(violation.severity)}
                              </div>
                              <p className="text-sm mt-1 text-muted-foreground">
                                {violation.message}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {scanResult.entities && scanResult.entities.length > 0 && (
                      <div className="space-y-2">
                        <Label>Detected PII</Label>
                        <div className="space-y-2">
                          {scanResult.entities.map((entity, i) => (
                            <div key={i} className="flex items-center justify-between p-2 border rounded">
                              <div className="flex items-center gap-2">
                                <User className="h-4 w-4 text-blue-500" />
                                <span className="capitalize">{entity.type.replace(/_/g, ' ')}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <code className="text-xs bg-muted px-2 py-1 rounded">
                                  {entity.masked}
                                </code>
                                <Badge variant="secondary">
                                  {(entity.confidence * 100).toFixed(0)}%
                                </Badge>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {scanResult.detectedTopics && scanResult.detectedTopics.length > 0 && (
                      <div className="space-y-2">
                        <Label>Detected Topics</Label>
                        <div className="flex flex-wrap gap-2">
                          {scanResult.detectedTopics.map((topic) => (
                            <Badge key={topic} variant="secondary">
                              {topic}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="audit" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                <span>Audit Logs</span>
                <Button variant="outline" size="sm">
                  <Download className="h-4 w-4 mr-2" />
                  Export
                </Button>
              </CardTitle>
              <CardDescription>Complete security event history</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-3 mb-4">
                <Select
                  value={auditFilters.category}
                  onValueChange={(v) => setAuditFilters({ ...auditFilters, category: v })}
                >
                  <SelectTrigger className="w-[150px]">
                    <SelectValue placeholder="Category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">All Categories</SelectItem>
                    <SelectItem value="authentication">Authentication</SelectItem>
                    <SelectItem value="authorization">Authorization</SelectItem>
                    <SelectItem value="data_access">Data Access</SelectItem>
                    <SelectItem value="ai_interaction">AI Interaction</SelectItem>
                    <SelectItem value="security">Security</SelectItem>
                  </SelectContent>
                </Select>

                <Select
                  value={auditFilters.severity}
                  onValueChange={(v) => setAuditFilters({ ...auditFilters, severity: v })}
                >
                  <SelectTrigger className="w-[130px]">
                    <SelectValue placeholder="Severity" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">All Severities</SelectItem>
                    <SelectItem value="critical">Critical</SelectItem>
                    <SelectItem value="error">Error</SelectItem>
                    <SelectItem value="warning">Warning</SelectItem>
                    <SelectItem value="info">Info</SelectItem>
                  </SelectContent>
                </Select>

                <Select
                  value={auditFilters.outcome}
                  onValueChange={(v) => setAuditFilters({ ...auditFilters, outcome: v })}
                >
                  <SelectTrigger className="w-[120px]">
                    <SelectValue placeholder="Outcome" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">All Outcomes</SelectItem>
                    <SelectItem value="success">Success</SelectItem>
                    <SelectItem value="failure">Failure</SelectItem>
                  </SelectContent>
                </Select>

                <Input
                  className="w-[120px]"
                  placeholder="Min Risk %"
                  type="number"
                  min="0"
                  max="100"
                  value={auditFilters.minRiskScore}
                  onChange={(e) =>
                    setAuditFilters({
                      ...auditFilters,
                      minRiskScore: e.target.value ? String(Number(e.target.value) / 100) : '',
                    })
                  }
                />

                <Button variant="outline" onClick={fetchAuditLogs}>
                  <Filter className="h-4 w-4 mr-2" />
                  Apply
                </Button>
              </div>

              <div className="rounded-md border">
                <div className="max-h-[600px] overflow-auto">
                  <table className="w-full">
                    <thead className="sticky top-0 bg-background border-b">
                      <tr className="text-left text-sm text-muted-foreground">
                        <th className="p-3">Timestamp</th>
                        <th className="p-3">Action</th>
                        <th className="p-3">Category</th>
                        <th className="p-3">Severity</th>
                        <th className="p-3">Outcome</th>
                        <th className="p-3">Risk</th>
                        <th className="p-3">User</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditEntries.map((entry) => (
                        <tr key={entry.id} className="border-b hover:bg-muted/50">
                          <td className="p-3 text-sm">
                            {new Date(entry.timestamp).toLocaleString()}
                          </td>
                          <td className="p-3 font-mono text-sm">{entry.action}</td>
                          <td className="p-3">
                            <Badge variant="outline">{entry.category}</Badge>
                          </td>
                          <td className="p-3">{getSeverityBadge(entry.severity)}</td>
                          <td className="p-3">
                            <Badge
                              variant="outline"
                              className={
                                entry.outcome === 'success'
                                  ? 'bg-green-50 text-green-700'
                                  : 'bg-red-50 text-red-700'
                              }
                            >
                              {entry.outcome}
                            </Badge>
                          </td>
                          <td className="p-3">{getRiskBadge(entry.riskScore)}</td>
                          <td className="p-3 text-sm text-muted-foreground">
                            {entry.userId?.substring(0, 8) || '-'}
                          </td>
                        </tr>
                      ))}
                      {auditEntries.length === 0 && (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-muted-foreground">
                            No audit entries found
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="policies" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {policies.map((policy) => (
              <Card key={policy.id}>
                <CardHeader>
                  <CardTitle className="flex items-center justify-between">
                    <span>{policy.name}</span>
                    {policy.isDefault && (
                      <Badge variant="secondary">Default</Badge>
                    )}
                  </CardTitle>
                  <CardDescription>{policy.description}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <Label>Mode:</Label>
                      <Badge variant={policy.strictMode ? 'destructive' : 'outline'}>
                        {policy.strictMode ? 'Strict' : 'Standard'}
                      </Badge>
                    </div>

                    <div className="space-y-2">
                      <Label>Enabled Checks ({policy.enabledChecks.length})</Label>
                      <div className="flex flex-wrap gap-1">
                        {policy.enabledChecks.map((check) => (
                          <Badge key={check} variant="secondary" className="text-xs">
                            {check.replace(/_/g, ' ')}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
