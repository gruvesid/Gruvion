'use client';

import { useState, useEffect } from 'react';
import { useApi } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Plus,
  MoreHorizontal,
  Trash2,
  Settings,
  Play,
  CheckCircle,
  XCircle,
  Globe,
  MessageCircle,
  Mail,
  Cloud,
  Key,
  RefreshCw,
  Plug,
  ExternalLink,
  LayoutGrid,
  Loader2,
} from 'lucide-react';

interface ConnectorDefinition {
  id: string;
  name: string;
  description: string;
  version: string;
  icon: string;
  category: string;
  authType: string;
  triggersCount: number;
  actionsCount: number;
}

interface ConnectorInstance {
  id: string;
  connectorId: string;
  connectorName?: string;
  name: string;
  credentialId: string;
  config: Record<string, unknown>;
  isActive: boolean;
  lastTestedAt?: string;
  lastUsedAt?: string;
  createdAt: string;
  instanceUrl?: string;
  orgId?: string;
}

interface Credential {
  id: string;
  connectorId: string;
  connectorName?: string;
  name: string;
  authType: string;
  createdAt: string;
}

interface Category {
  id: string;
  name: string;
  icon: string;
}

const iconMap: Record<string, React.ReactNode> = {
  globe: <Globe className="h-5 w-5" />,
  slack: <MessageCircle className="h-5 w-5" />,
  mail: <Mail className="h-5 w-5" />,
  cloud: <Cloud className="h-5 w-5" />,
  table: <LayoutGrid className="h-5 w-5" />,
  'message-circle': <MessageCircle className="h-5 w-5" />,
  users: <Plug className="h-5 w-5" />,
  'hard-drive': <Plug className="h-5 w-5" />,
  database: <Plug className="h-5 w-5" />,
  brain: <Plug className="h-5 w-5" />,
  puzzle: <Plug className="h-5 w-5" />,
};

export default function ConnectorsPage() {
  const api = useApi();
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [definitions, setDefinitions] = useState<ConnectorDefinition[]>([]);
  const [instances, setInstances] = useState<ConnectorInstance[]>([]);
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showCredentialDialog, setShowCredentialDialog] = useState(false);
  const [selectedConnector, setSelectedConnector] = useState<ConnectorDefinition | null>(null);
  const [testingInstance, setTestingInstance] = useState<string | null>(null);

  const [newInstanceName, setNewInstanceName] = useState('');
  const [selectedCredential, setSelectedCredential] = useState('');

  const [newCredName, setNewCredName] = useState('');
  const [newCredConnector, setNewCredConnector] = useState('');
  const [credFields, setCredFields] = useState<Record<string, string>>({});
  const [oauthConnecting, setOauthConnecting] = useState(false);
  /** For unified Salesforce flow: use existing credential or create new inline */
  const [sfCredentialMode, setSfCredentialMode] = useState<'existing' | 'new'>('new');

  useEffect(() => {
    if (!api.isReady) {
      setLoading(true);
      setFetchError(null);
      return;
    }
    fetchData();
  }, [api.isReady]);

  useEffect(() => {
    if (selectedConnector?.id === 'salesforce') {
      const sfCreds = credentials.filter((c) => c.connectorId === 'salesforce');
      setSfCredentialMode(sfCreds.length > 0 ? 'existing' : 'new');
      if (sfCreds.length > 0 && !selectedCredential) {
        setSelectedCredential(sfCreds[0].id);
      }
    }
  }, [selectedConnector?.id, credentials]);

  async function fetchData() {
    setLoading(true);
    setFetchError(null);
    try {
      const [defsRes, instancesRes, credsRes, catsRes] = await Promise.all([
        api.get('/v1/connectors/definitions'),
        api.get('/v1/connectors/instances'),
        api.get('/v1/connectors/credentials'),
        api.get('/v1/connectors/categories'),
      ]);

      if (defsRes.ok) {
        const d = (await defsRes.json()) as { connectors?: ConnectorDefinition[] };
        setDefinitions(d.connectors || []);
      } else {
        const err = (await defsRes.json()) as { error?: string };
        setFetchError(err?.error || 'Failed to load connectors. Sign in and try again.');
      }
      if (instancesRes.ok) {
        const d = (await instancesRes.json()) as { instances?: ConnectorInstance[] };
        setInstances(d.instances || []);
      }
      if (credsRes.ok) {
        const d = (await credsRes.json()) as { credentials?: Credential[] };
        setCredentials(d.credentials || []);
      }
      if (catsRes.ok) {
        const d = (await catsRes.json()) as { categories?: Category[] };
        setCategories(d.categories || []);
      }
    } catch (error) {
      console.error('Failed to fetch connectors:', error);
      setFetchError('Cannot connect to the API. Ensure you are signed in and the API server is running.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateInstance() {
    if (!selectedConnector || !newInstanceName || !selectedCredential) return;

    try {
      const res = await api.post('/v1/connectors/instances', {
        connectorId: selectedConnector.id,
        name: newInstanceName,
        credentialId: selectedCredential,
        config: {},
      });

      if (res.ok) {
        const data = (await res.json()) as { instance?: ConnectorInstance };
        if (data.instance) setInstances([data.instance, ...instances]);
        setShowAddDialog(false);
        setNewInstanceName('');
        setSelectedCredential('');
        setSelectedConnector(null);
      }
    } catch (error) {
      console.error('Failed to create instance:', error);
    }
  }

  async function handleCreateCredential() {
    if (!newCredConnector || !newCredName) return;

    const connector = definitions.find((d) => d.id === newCredConnector);
    if (!connector) return;

    try {
      const res = await api.post('/v1/connectors/credentials', {
        connectorId: newCredConnector,
        name: newCredName,
        authType: connector.authType,
        data: credFields,
      });

      if (res.ok) {
        const data = (await res.json()) as { credential?: Credential };
        if (data.credential) setCredentials([data.credential, ...credentials]);
        setShowCredentialDialog(false);
        setNewCredName('');
        setNewCredConnector('');
        setCredFields({});
      }
    } catch (error) {
      console.error('Failed to create credential:', error);
    }
  }

  async function handleDeleteInstance(id: string) {
    try {
      const res = await api.delete(`/v1/connectors/instances/${id}`);
      if (res.ok) {
        setInstances(instances.filter((i) => i.id !== id));
      }
    } catch (error) {
      console.error('Failed to delete instance:', error);
    }
  }

  async function handleDeleteCredential(id: string) {
    try {
      const res = await api.delete(`/v1/connectors/credentials/${id}`);
      if (res.ok) {
        setCredentials(credentials.filter((c) => c.id !== id));
      }
    } catch (error) {
      console.error('Failed to delete credential:', error);
    }
  }

  async function handleTestInstance(id: string) {
    setTestingInstance(id);
    try {
      const res = await api.post(`/v1/connectors/instances/${id}/test`);
      if (res.ok) {
        await fetchData();
      }
    } catch (error) {
      console.error('Failed to test instance:', error);
    } finally {
      setTestingInstance(null);
    }
  }

  async function handleToggleActive(id: string, isActive: boolean) {
    try {
      await api.put(`/v1/connectors/instances/${id}`, { isActive: !isActive });
      setInstances(instances.map((i) => (i.id === id ? { ...i, isActive: !isActive } : i)));
    } catch (error) {
      console.error('Failed to toggle instance:', error);
    }
  }

  async function handleReconnectInstance(instance: { id: string; connectorId: string; credentialId: string }) {
    setOauthConnecting(true);
    try {
      const qs = `?credential_id=${encodeURIComponent(instance.credentialId)}`;
      const res = await api.get(`/v1/connectors/oauth2/authorize/${instance.connectorId}${qs}`);
      const data = (await res.json()) as { authUrl?: string; error?: string };
      if (!res.ok || !data.authUrl) {
        alert(data?.error || 'Could not start reconnect OAuth flow.');
        setOauthConnecting(false);
        return;
      }
      const w = window.open(data.authUrl, 'oauth2', 'width=600,height=700');
      const listener = (ev: MessageEvent) => {
        if (ev.data?.type === 'oauth2_success' || ev.data?.type === 'oauth2_error') {
          window.removeEventListener('message', listener);
          setOauthConnecting(false);
          fetchData();
          if (ev.data?.type === 'oauth2_error') alert(ev.data?.error || 'Reconnect failed');
        }
      };
      window.addEventListener('message', listener);
      const checkClosed = setInterval(() => {
        if (w?.closed) { clearInterval(checkClosed); window.removeEventListener('message', listener); setOauthConnecting(false); }
      }, 500);
    } catch (error) {
      console.error('Reconnect failed:', error);
      setOauthConnecting(false);
    }
  }

  async function handleOAuth2Connect(connectorId: string, credName: string, environment?: string) {
    setOauthConnecting(true);
    try {
      const qs = environment ? `?environment=${encodeURIComponent(environment)}` : '';
      const res = await api.get(`/v1/connectors/oauth2/authorize/${connectorId}${qs}`);
      const data = (await res.json()) as { authUrl?: string; error?: string };
      if (!res.ok || !data.authUrl) {
        alert(
        data?.error ||
          `Could not start OAuth. Ensure OAUTH_${connectorId.toUpperCase()}_CLIENT_ID and OAUTH_${connectorId.toUpperCase()}_CLIENT_SECRET are set.`
      );
        return;
      }
      const w = window.open(data.authUrl, 'oauth2', 'width=600,height=700');
      const listener = (ev: MessageEvent) => {
        if (ev.data?.type === 'oauth2_success') {
          window.removeEventListener('message', listener);
          setOauthConnecting(false);
          fetchData();
          setShowCredentialDialog(false);
          setNewCredName('');
          setNewCredConnector('');
        } else if (ev.data?.type === 'oauth2_error') {
          window.removeEventListener('message', listener);
          setOauthConnecting(false);
          alert(ev.data?.error || 'OAuth authorization failed');
        }
      };
      window.addEventListener('message', listener);
      const checkClosed = setInterval(() => {
        if (w?.closed) {
          clearInterval(checkClosed);
          window.removeEventListener('message', listener);
          setOauthConnecting(false);
        }
      }, 500);
    } catch (err) {
      setOauthConnecting(false);
      alert('Failed to start OAuth. Check the API is running and you are signed in.');
    }
  }

  async function handleSalesforceOAuth2Connect(
    credName: string,
    clientId: string,
    clientSecret: string,
    instanceUrl: string
  ) {
    if (!clientId.trim() || !clientSecret.trim() || !instanceUrl.trim()) {
      alert('Please enter Client ID, Client Secret, and Instance URL');
      return;
    }
    setOauthConnecting(true);
    try {
      const res = await api.post('/v1/connectors/oauth2/authorize/salesforce', {
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        instanceUrl: instanceUrl.trim(),
        credentialName: credName.trim() || 'My Salesforce',
      });
      const data = (await res.json()) as { authUrl?: string; error?: string };
      if (!res.ok || !data.authUrl) {
        alert(data?.error || 'Could not start Salesforce OAuth.');
        setOauthConnecting(false);
        return;
      }
      const w = window.open(data.authUrl, 'salesforce-oauth', 'width=600,height=700');
      const listener = (ev: MessageEvent) => {
        if (ev.data?.type === 'oauth2_success') {
          window.removeEventListener('message', listener);
          setOauthConnecting(false);
          fetchData();
          setShowCredentialDialog(false);
          setNewCredName('');
          setNewCredConnector('');
          setCredFields({});
        } else if (ev.data?.type === 'oauth2_error') {
          window.removeEventListener('message', listener);
          setOauthConnecting(false);
          alert(ev.data?.error || 'Salesforce authorization failed');
        }
      };
      window.addEventListener('message', listener);
      const checkClosed = setInterval(() => {
        if (w?.closed) {
          clearInterval(checkClosed);
          window.removeEventListener('message', listener);
          setOauthConnecting(false);
        }
      }, 500);
    } catch (err) {
      setOauthConnecting(false);
      alert('Failed to start Salesforce OAuth. Check the API is running.');
    }
  }

  async function handleSalesforceConnectFromModal(
    connectionName: string,
    credentialMode: 'existing' | 'new',
    existingCredentialId?: string,
    sfFields?: { clientId: string; clientSecret: string; instanceUrl?: string }
  ) {
    if (credentialMode === 'existing') {
      if (!existingCredentialId) {
        alert('Please select a credential');
        return;
      }
      try {
        const res = await api.post('/v1/connectors/instances', {
          connectorId: 'salesforce',
          name: connectionName.trim() || 'My Salesforce',
          credentialId: existingCredentialId,
          config: {},
        });
        if (res.ok) {
          const data = (await res.json()) as { instance?: ConnectorInstance };
          if (data.instance) setInstances([data.instance, ...instances]);
          setShowAddDialog(false);
          setNewInstanceName('');
          setSelectedCredential('');
          setSelectedConnector(null);
        }
      } catch {
        alert('Failed to create connection');
      }
      return;
    }

    if (!sfFields?.clientId?.trim() || !sfFields?.clientSecret?.trim() || !sfFields?.instanceUrl?.trim()) {
      alert('Please enter Client ID, Client Secret, and Instance URL');
      return;
    }
    const pendingConnectionName = connectionName.trim() || 'My Salesforce';
    setOauthConnecting(true);
    try {
      const res = await api.post('/v1/connectors/oauth2/authorize/salesforce', {
        clientId: sfFields.clientId.trim(),
        clientSecret: sfFields.clientSecret.trim(),
        instanceUrl: sfFields.instanceUrl!.trim(),
        credentialName: pendingConnectionName,
      });
      const data = (await res.json()) as { authUrl?: string; state?: string; error?: string };
      if (!res.ok || !data.authUrl) {
        alert(data?.error || 'Could not start Salesforce OAuth.');
        setOauthConnecting(false);
        return;
      }
      const w = window.open(data.authUrl, 'salesforce-oauth', 'width=600,height=700');
      const listener = async (ev: MessageEvent) => {
        if (ev.data?.type === 'oauth2_success') {
          window.removeEventListener('message', listener);
          setOauthConnecting(false);
          const credId = ev.data?.credentialId;
          await fetchData();
          if (credId && pendingConnectionName) {
            try {
              const instRes = await api.post('/v1/connectors/instances', {
                connectorId: 'salesforce',
                name: pendingConnectionName,
                credentialId: credId,
                config: {},
              });
              if (instRes.ok) {
                const instData = (await instRes.json()) as { instance?: ConnectorInstance };
                if (instData.instance) setInstances((prev) => [instData.instance!, ...prev]);
              }
            } catch {
              console.error('Created credential but failed to create connection');
            }
          }
          setShowAddDialog(false);
          setNewInstanceName('');
          setSelectedCredential('');
          setSelectedConnector(null);
          setCredFields({});
        } else if (ev.data?.type === 'oauth2_error') {
          window.removeEventListener('message', listener);
          setOauthConnecting(false);
          alert(ev.data?.error || 'Salesforce authorization failed');
        }
      };
      window.addEventListener('message', listener);
      const checkClosed = setInterval(() => {
        if (w?.closed) {
          clearInterval(checkClosed);
          window.removeEventListener('message', listener);
          setOauthConnecting(false);
        }
      }, 500);
    } catch (err) {
      setOauthConnecting(false);
      alert('Failed to start Salesforce OAuth. Check the API is running and you are signed in.');
    }
  }

  const filteredDefinitions =
    selectedCategory === 'all'
      ? definitions
      : definitions.filter((d) => d.category === selectedCategory);

  const connectorCredentials = selectedConnector
    ? credentials.filter((c) => c.connectorId === selectedConnector.id)
    : [];

  if (!api.isReady) {
    return (
      <div className="container max-w-6xl py-8">
        <Card>
          <CardContent className="py-12 text-center">
            <Plug className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <h3 className="font-medium mb-2">Sign in to manage connectors</h3>
            <p className="text-sm text-muted-foreground">
              Connector management requires an active session. Please sign in and try again.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="container max-w-6xl py-8">
        <div className="animate-pulse space-y-4">
          <div className="h-8 w-48 bg-muted rounded" />
          <div className="h-64 bg-muted rounded" />
        </div>
      </div>
    );
  }

  if (fetchError) {
    return (
      <div className="container max-w-6xl py-8">
        <Card>
          <CardContent className="py-12 text-center">
            <XCircle className="h-12 w-12 mx-auto text-destructive mb-4" />
            <h3 className="font-medium mb-2">Could not load connectors</h3>
            <p className="text-sm text-muted-foreground mb-4">{fetchError}</p>
            <Button onClick={() => fetchData()} variant="outline">
              <RefreshCw className="h-4 w-4 mr-2" />
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container max-w-6xl py-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Connectors</h1>
          <p className="text-sm text-muted-foreground">
            Manage integrations with external services
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setShowCredentialDialog(true)}>
            <Key className="h-4 w-4 mr-2" />
            Add Credential
          </Button>
          <Button onClick={() => setShowAddDialog(true)}>
            <Plus className="h-4 w-4 mr-2" />
            New Connection
          </Button>
        </div>
      </div>

      <Tabs defaultValue="connections" className="space-y-4">
        <TabsList>
          <TabsTrigger value="connections">My Connections</TabsTrigger>
          <TabsTrigger value="available">Available Connectors</TabsTrigger>
          <TabsTrigger value="credentials">Credentials</TabsTrigger>
        </TabsList>

        <TabsContent value="connections" className="space-y-4">
          {instances.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center">
                <Plug className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                <h3 className="font-medium mb-2">No connections yet</h3>
                <p className="text-sm text-muted-foreground mb-4">
                  Create your first connection to integrate with external services
                </p>
                <Button onClick={() => setShowAddDialog(true)}>
                  <Plus className="h-4 w-4 mr-2" />
                  New Connection
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {instances.map((instance) => (
                <Card key={instance.id}>
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-lg bg-muted">
                          {iconMap[
                            definitions.find((d) => d.id === instance.connectorId)?.icon || 'plug'
                          ] || <Plug className="h-5 w-5" />}
                        </div>
                        <div>
                          <CardTitle className="text-base">{instance.name}</CardTitle>
                          <CardDescription className="text-xs">
                            {instance.connectorName}
                          </CardDescription>
                        </div>
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => handleTestInstance(instance.id)}>
                            <Play className="h-4 w-4 mr-2" />
                            Test Connection
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => handleToggleActive(instance.id, instance.isActive)}
                          >
                            {instance.isActive ? 'Deactivate' : 'Activate'}
                          </DropdownMenuItem>
                          {['gmail', 'outlook', 'google-sheets'].includes(instance.connectorId) && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => handleReconnectInstance(instance)}>
                                <RefreshCw className="h-4 w-4 mr-2" />
                                Reconnect (re-authorize)
                              </DropdownMenuItem>
                            </>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-destructive"
                            onClick={() => handleDeleteInstance(instance.id)}
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {(instance.orgId || instance.instanceUrl) && (
                      <div className="space-y-1.5 mb-3">
                        {instance.orgId && (
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Key className="h-3.5 w-3.5 shrink-0" />
                            <span className="font-medium text-foreground/80">Org ID:</span>
                            <span className="truncate font-mono">{instance.orgId}</span>
                          </div>
                        )}
                        {instance.instanceUrl && (
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Globe className="h-3.5 w-3.5 shrink-0" />
                            <a
                              href={instance.instanceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="truncate hover:underline text-foreground/80"
                            >
                              {instance.instanceUrl.replace(/^https?:\/\//, '')}
                            </a>
                            <ExternalLink className="h-3 w-3 shrink-0 opacity-50" />
                          </div>
                        )}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <Badge variant={instance.isActive ? 'default' : 'secondary'}>
                        {instance.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                      {testingInstance === instance.id && (
                        <RefreshCw className="h-4 w-4 animate-spin text-muted-foreground" />
                      )}
                      {instance.lastTestedAt && !testingInstance && (
                        <CheckCircle className="h-4 w-4 text-green-500" />
                      )}
                    </div>
                    {instance.lastUsedAt && (
                      <p className="text-xs text-muted-foreground mt-2">
                        Last used: {new Date(instance.lastUsedAt).toLocaleDateString()}
                      </p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="available" className="space-y-4">
          <div className="flex gap-2 flex-wrap">
            <Button
              variant={selectedCategory === 'all' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setSelectedCategory('all')}
            >
              All
            </Button>
            {categories.map((cat) => (
              <Button
                key={cat.id}
                variant={selectedCategory === cat.id ? 'default' : 'outline'}
                size="sm"
                onClick={() => setSelectedCategory(cat.id)}
              >
                {cat.name}
              </Button>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredDefinitions.map((def) => (
              <Card key={def.id} className="hover:border-primary/50 transition-colors">
                <CardHeader className="pb-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-muted">
                      {iconMap[def.icon] || <Plug className="h-5 w-5" />}
                    </div>
                    <div>
                      <CardTitle className="text-base">{def.name}</CardTitle>
                      <CardDescription className="text-xs">v{def.version}</CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground mb-3">{def.description}</p>
                  <div className="flex items-center justify-between">
                    <div className="flex gap-2">
                      <Badge variant="outline" className="text-xs">
                        {def.triggersCount} triggers
                      </Badge>
                      <Badge variant="outline" className="text-xs">
                        {def.actionsCount} actions
                      </Badge>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => {
                        setSelectedConnector(def);
                        setShowAddDialog(true);
                      }}
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      Add
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="credentials" className="space-y-4">
          {credentials.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center">
                <Key className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                <h3 className="font-medium mb-2">No credentials yet</h3>
                <p className="text-sm text-muted-foreground mb-4">
                  Add credentials to connect to external services
                </p>
                <Button onClick={() => setShowCredentialDialog(true)}>
                  <Plus className="h-4 w-4 mr-2" />
                  Add Credential
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {credentials.map((cred) => (
                <Card key={cred.id}>
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <div>
                        <CardTitle className="text-base">{cred.name}</CardTitle>
                        <CardDescription className="text-xs">
                          {cred.connectorName || cred.connectorId}
                        </CardDescription>
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            className="text-destructive"
                            onClick={() => handleDeleteCredential(cred.id)}
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">{cred.authType}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-2">
                      Created: {new Date(cred.createdAt).toLocaleDateString()}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {selectedConnector ? `Connect to ${selectedConnector.name}` : 'New Connection'}
            </DialogTitle>
            <DialogDescription>
              {selectedConnector
                ? 'Configure your connection settings'
                : 'Select a connector to create a new connection'}
            </DialogDescription>
          </DialogHeader>

          {!selectedConnector ? (
            <div className="grid gap-2 max-h-[300px] overflow-y-auto">
              {definitions.map((def) => (
                <button
                  key={def.id}
                  className="flex items-center gap-3 p-3 rounded-lg border hover:bg-muted text-left"
                  onClick={() => setSelectedConnector(def)}
                >
                  <div className="p-2 rounded bg-muted">
                    {iconMap[def.icon] || <Plug className="h-4 w-4" />}
                  </div>
                  <div>
                    <p className="font-medium text-sm">{def.name}</p>
                    <p className="text-xs text-muted-foreground">{def.description}</p>
                  </div>
                </button>
              ))}
            </div>
          ) : selectedConnector.id === 'salesforce' ? (
            /* Unified Salesforce flow: connection name + credential (existing or create new inline) */
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Connection Name</Label>
                <Input
                  placeholder="e.g. My Salesforce Production"
                  value={newInstanceName}
                  onChange={(e) => setNewInstanceName(e.target.value)}
                />
              </div>

              <div className="space-y-3">
                <Label>Authentication</Label>
                <div className="flex gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="sfCredMode"
                      checked={sfCredentialMode === 'existing'}
                      onChange={() => setSfCredentialMode('existing')}
                      className="rounded"
                    />
                    <span className="text-sm">Use existing credential</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="sfCredMode"
                      checked={sfCredentialMode === 'new'}
                      onChange={() => setSfCredentialMode('new')}
                      className="rounded"
                    />
                    <span className="text-sm">Create new credential</span>
                  </label>
                </div>

                {sfCredentialMode === 'existing' && connectorCredentials.length > 0 && (
                  <Select value={selectedCredential} onValueChange={setSelectedCredential}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select credential" />
                    </SelectTrigger>
                    <SelectContent>
                      {connectorCredentials.map((cred) => (
                        <SelectItem key={cred.id} value={cred.id}>
                          {cred.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {sfCredentialMode === 'new' && (
                  <div className="p-4 border rounded-lg space-y-3">
                    <p className="text-sm text-muted-foreground">
                      Enter your Salesforce Connected App credentials. OAuth will open in a new window.
                    </p>
                    <div className="space-y-2">
                      <Label>Connected App Client ID *</Label>
                      <Input
                        placeholder="3MVG9..."
                        value={credFields.salesforceClientId ?? ''}
                        onChange={(e) =>
                          setCredFields({ ...credFields, salesforceClientId: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Client Secret *</Label>
                      <Input
                        type="password"
                        placeholder="Enter client secret"
                        value={credFields.salesforceClientSecret ?? ''}
                        onChange={(e) =>
                          setCredFields({ ...credFields, salesforceClientSecret: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Instance URL *</Label>
                      <Input
                        placeholder="https://yourorg.my.salesforce.com"
                        value={credFields.salesforceInstanceUrl ?? ''}
                        onChange={(e) =>
                          setCredFields({ ...credFields, salesforceInstanceUrl: e.target.value })
                        }
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Your org URL (e.g. https://yourorg.my.salesforce.com or https://gruve--poc.sandbox.my.salesforce.com)
                      </p>
                    </div>
                  </div>
                )}

                {sfCredentialMode === 'existing' && connectorCredentials.length === 0 && (
                  <div className="p-4 border rounded-lg bg-muted/50">
                    <p className="text-sm text-muted-foreground">
                      No Salesforce credentials yet. Switch to &quot;Create new credential&quot; to connect.
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Connection Name</Label>
                <Input
                  placeholder={`My ${selectedConnector.name}`}
                  value={newInstanceName}
                  onChange={(e) => setNewInstanceName(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label>Credential</Label>
                {connectorCredentials.length === 0 ? (
                  <div className="p-4 border rounded-lg text-center">
                    <p className="text-sm text-muted-foreground mb-2">
                      No credentials for {selectedConnector.name}
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setNewCredConnector(selectedConnector.id);
                        setShowAddDialog(false);
                        setShowCredentialDialog(true);
                      }}
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      Add Credential
                    </Button>
                  </div>
                ) : (
                  <Select value={selectedCredential} onValueChange={setSelectedCredential}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select credential" />
                    </SelectTrigger>
                    <SelectContent>
                      {connectorCredentials.map((cred) => (
                        <SelectItem key={cred.id} value={cred.id}>
                          {cred.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>

              {selectedConnector.authType === 'oauth2' && (
                <div className="p-3 bg-muted rounded-lg flex items-center gap-2">
                  <ExternalLink className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">
                    OAuth2 authentication will open in a new window
                  </span>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            {selectedConnector && (
              <>
                <Button variant="outline" onClick={() => setSelectedConnector(null)}>
                  Back
                </Button>
                {selectedConnector.id === 'salesforce' ? (
                  <Button
                    onClick={() =>
                      handleSalesforceConnectFromModal(
                        newInstanceName.trim() || 'My Salesforce',
                        sfCredentialMode,
                        sfCredentialMode === 'existing' ? selectedCredential : undefined,
                        sfCredentialMode === 'new'
                          ? {
                              clientId: credFields.salesforceClientId ?? '',
                              clientSecret: credFields.salesforceClientSecret ?? '',
                              instanceUrl: credFields.salesforceInstanceUrl ?? '',
                            }
                          : undefined
                      )
                    }
                    disabled={
                      oauthConnecting ||
                      (sfCredentialMode === 'existing' && !selectedCredential) ||
                      (sfCredentialMode === 'new' &&
                        (!(credFields.salesforceClientId ?? '').trim() ||
                          !(credFields.salesforceClientSecret ?? '').trim() ||
                          !(credFields.salesforceInstanceUrl ?? '').trim()))
                    }
                  >
                    {oauthConnecting ? (
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    ) : null}
                    {oauthConnecting
                      ? 'Connecting…'
                      : sfCredentialMode === 'existing'
                        ? 'Create Connection'
                        : 'Connect to Salesforce'}
                  </Button>
                ) : (
                  <Button
                    onClick={handleCreateInstance}
                    disabled={!newInstanceName || !selectedCredential}
                  >
                    Create Connection
                  </Button>
                )}
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showCredentialDialog} onOpenChange={setShowCredentialDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Credential</DialogTitle>
            <DialogDescription>
              Store authentication details securely for connector access
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Connector</Label>
              <Select value={newCredConnector} onValueChange={setNewCredConnector}>
                <SelectTrigger>
                  <SelectValue placeholder="Select connector" />
                </SelectTrigger>
                <SelectContent>
                  {definitions.map((def) => (
                    <SelectItem key={def.id} value={def.id}>
                      {def.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Credential Name</Label>
              <Input
                placeholder={
                  newCredConnector === 'salesforce'
                    ? 'My Salesforce'
                    : ['gmail', 'google-sheets'].includes(newCredConnector)
                      ? 'My Google'
                      : newCredConnector === 'slack'
                        ? 'My Slack'
                        : 'e.g. My API Key'
                }
                value={newCredName}
                onChange={(e) => setNewCredName(e.target.value)}
              />
            </div>

            {newCredConnector && (
              <>
                {newCredConnector === 'http' && (
                  <>
                    <div className="space-y-2">
                      <Label>Authentication Type</Label>
                      <Select
                        value={credFields.authType || 'none'}
                        onValueChange={(v) => setCredFields({ ...credFields, authType: v })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">No Authentication</SelectItem>
                          <SelectItem value="bearer">Bearer Token</SelectItem>
                          <SelectItem value="basic">Basic Auth</SelectItem>
                          <SelectItem value="api_key">API Key</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {credFields.authType === 'bearer' && (
                      <div className="space-y-2">
                        <Label>Bearer Token</Label>
                        <Input
                          type="password"
                          value={credFields.bearerToken || ''}
                          onChange={(e) =>
                            setCredFields({ ...credFields, bearerToken: e.target.value })
                          }
                        />
                      </div>
                    )}
                    {credFields.authType === 'basic' && (
                      <>
                        <div className="space-y-2">
                          <Label>Username</Label>
                          <Input
                            value={credFields.username || ''}
                            onChange={(e) =>
                              setCredFields({ ...credFields, username: e.target.value })
                            }
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Password</Label>
                          <Input
                            type="password"
                            value={credFields.password || ''}
                            onChange={(e) =>
                              setCredFields({ ...credFields, password: e.target.value })
                            }
                          />
                        </div>
                      </>
                    )}
                    {credFields.authType === 'api_key' && (
                      <>
                        <div className="space-y-2">
                          <Label>API Key Header Name</Label>
                          <Input
                            placeholder="X-API-Key"
                            value={credFields.apiKeyHeader || ''}
                            onChange={(e) =>
                              setCredFields({ ...credFields, apiKeyHeader: e.target.value })
                            }
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>API Key</Label>
                          <Input
                            type="password"
                            value={credFields.apiKey || ''}
                            onChange={(e) =>
                              setCredFields({ ...credFields, apiKey: e.target.value })
                            }
                          />
                        </div>
                      </>
                    )}
                  </>
                )}
                {newCredConnector === 'email' && (
                  <>
                    <div className="space-y-2">
                      <Label>SMTP Host</Label>
                      <Input
                        placeholder="smtp.gmail.com"
                        value={credFields.host || ''}
                        onChange={(e) => setCredFields({ ...credFields, host: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>SMTP Port</Label>
                      <Input
                        type="number"
                        placeholder="587"
                        value={credFields.port || ''}
                        onChange={(e) => setCredFields({ ...credFields, port: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Username (Email)</Label>
                      <Input
                        value={credFields.username || ''}
                        onChange={(e) => setCredFields({ ...credFields, username: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Password / App Password</Label>
                      <Input
                        type="password"
                        value={credFields.password || ''}
                        onChange={(e) => setCredFields({ ...credFields, password: e.target.value })}
                      />
                    </div>
                  </>
                )}
                {newCredConnector === 'slack' && (
                  <div className="p-4 bg-muted rounded-lg text-center">
                    <ExternalLink className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                    <p className="text-sm text-muted-foreground">
                      This connector uses OAuth2. Configure via the Slack app and add the OAuth flow.
                    </p>
                  </div>
                )}
                {newCredConnector === 'salesforce' && (
                  <div className="p-4 bg-muted rounded-lg space-y-3">
                    <p className="text-sm text-muted-foreground">
                      Connect with Salesforce OAuth2 using your Connected App credentials (same as Connect org).
                      You will be redirected to Salesforce to sign in and authorize.
                    </p>
                    <div className="space-y-2">
                      <Label htmlFor="sfClientId">Connected App Client ID *</Label>
                      <Input
                        id="sfClientId"
                        placeholder="3MVG9..."
                        value={credFields.salesforceClientId ?? ''}
                        onChange={(e) =>
                          setCredFields({ ...credFields, salesforceClientId: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="sfClientSecret">Client Secret *</Label>
                      <Input
                        id="sfClientSecret"
                        type="password"
                        placeholder="Enter client secret"
                        value={credFields.salesforceClientSecret ?? ''}
                        onChange={(e) =>
                          setCredFields({ ...credFields, salesforceClientSecret: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="sfInstanceUrl">Instance URL *</Label>
                      <Input
                        id="sfInstanceUrl"
                        placeholder="https://yourorg.my.salesforce.com"
                        value={credFields.salesforceInstanceUrl ?? ''}
                        onChange={(e) =>
                          setCredFields({ ...credFields, salesforceInstanceUrl: e.target.value })
                        }
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Your org URL (e.g. https://yourorg.my.salesforce.com or https://gruve--poc.sandbox.my.salesforce.com)
                      </p>
                    </div>
                    <Button
                      className="w-full gap-2"
                      onClick={() =>
                        handleSalesforceOAuth2Connect(
                          newCredName.trim() || 'My Salesforce',
                          credFields.salesforceClientId ?? '',
                          credFields.salesforceClientSecret ?? '',
                          credFields.salesforceInstanceUrl ?? ''
                        )
                      }
                      disabled={
                        oauthConnecting ||
                        !(credFields.salesforceClientId ?? '').trim() ||
                        !(credFields.salesforceClientSecret ?? '').trim() ||
                        !(credFields.salesforceInstanceUrl ?? '').trim()
                      }
                    >
                      {oauthConnecting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Cloud className="h-4 w-4" />
                      )}
                      {oauthConnecting ? 'Connecting…' : 'Authorize Salesforce'}
                    </Button>
                  </div>
                )}
                {(newCredConnector === 'gmail' || newCredConnector === 'google-sheets') && (
                  <div className="p-4 bg-muted rounded-lg space-y-3">
                    <p className="text-sm text-muted-foreground">
                      Connect with Google OAuth2. Click below to sign in and authorize access.
                    </p>
                    <Button
                      className="w-full gap-2"
                      onClick={() => handleOAuth2Connect(newCredConnector, newCredName.trim() || `My ${definitions.find((d) => d.id === newCredConnector)?.name || newCredConnector}`)}
                      disabled={oauthConnecting}
                    >
                      {oauthConnecting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Cloud className="h-4 w-4" />
                      )}
                      {oauthConnecting ? 'Connecting…' : 'Connect with Google'}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCredentialDialog(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreateCredential} disabled={!newCredConnector || !newCredName}>
              Save Credential
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
