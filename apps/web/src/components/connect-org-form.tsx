'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Cloud, ArrowLeft, ArrowRight, Building2, Lock, Info, CheckCircle2, XCircle, RefreshCw, Database } from 'lucide-react';
import Link from 'next/link';
import { useApi } from '@/hooks/useApi';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { OrbitLoader } from '@/components/orbit-loader';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

const TARGET_CRMS = [
  { id: 'dynamics365', name: 'Microsoft Dynamics 365', icon: '🔷', hasConfig: true },
  { id: 'hubspot', name: 'HubSpot CRM', icon: '🟠', hasConfig: false },
  { id: 'zoho', name: 'Zoho CRM', icon: '🔴', hasConfig: true },
];

export function ConnectOrgForm({
  embed = false,
  inlineModal = false,
  onClose,
  reconnectOrgId: reconnectOrgIdProp,
}: {
  embed?: boolean;
  inlineModal?: boolean;
  onClose?: () => void;
  reconnectOrgId?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const reconnectOrgId = reconnectOrgIdProp ?? searchParams.get('reconnect');
  const { apiFetch, isReady } = useApi();
  const [sfLoading, setSfLoading] = useState(false);
  const [d365Loading, setD365Loading] = useState(false);
  const [error, setError] = useState('');
  const [targetCrm, setTargetCrm] = useState('dynamics365');
  const [createdOrgId, setCreatedOrgId] = useState<string | null>(null);
  const [sfStatus, setSfStatus] = useState<'idle' | 'connected' | 'error'>('idle');
  const [d365Status, setD365Status] = useState<'idle' | 'connected' | 'error'>('idle');
  const [d365Info, setD365Info] = useState<string>('');
  const [form, setForm] = useState({
    orgName: '',
    clientId: '',
    clientSecret: '',
    instanceUrl: '',
  });
  const [d365Config, setD365Config] = useState({
    tenantId: '',
    clientId: '',
    clientSecret: '',
    environmentUrl: '',
  });
  const [zohoStatus, setZohoStatus] = useState<'idle' | 'connected' | 'error'>('idle');
  const [zohoLoading, setZohoLoading] = useState(false);
  const [zohoInfo, setZohoInfo] = useState('');
  const [zohoConfig, setZohoConfig] = useState({
    clientId: process.env.NEXT_PUBLIC_ZOHO_CLIENT_ID || '',
    clientSecret: '',
  });
  // Stores the actual (unmasked) clientId fetched from DB for reconnect
  const [storedClientId, setStoredClientId] = useState<string | null>(null);
  // Tracks whether D365 fields were pre-filled from stored config (so we can use reconnect endpoint)
  const [d365FromStorage, setD365FromStorage] = useState(false);

  // Fabric Data Lake state
  const [fabricEnabled, setFabricEnabled] = useState(false);
  const [fabricLoading, setFabricLoading] = useState(false);
  const [fabricStatus, setFabricStatus] = useState<'idle' | 'connected' | 'error'>('idle');
  const [fabricConfig, setFabricConfig] = useState({
    tenantId: '',
    servicePrincipalId: '',
    servicePrincipalSecret: '',
    sqlEndpoint: '',
    databaseName: '',
  });

  const handleOAuthMessage = useCallback(
    (event: MessageEvent) => {
      if (event.data?.type === 'sf-oauth-result') {
        if (event.data.success) {
          setSfStatus('connected');
          setSfLoading(false);
        } else {
          setError(event.data.error || 'Salesforce connection failed');
          setSfStatus('error');
          setSfLoading(false);
        }
        return;
      }
      if (event.data?.type === 'zoho-oauth-result') {
        if (event.data.success) {
          setZohoStatus('connected');
          setZohoInfo('Zoho CRM connected successfully');
          setZohoLoading(false);
        } else {
          setError(event.data.error || 'Zoho connection failed');
          setZohoStatus('error');
          setZohoLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, [handleOAuthMessage]);

  useEffect(() => {
    if (!reconnectOrgId || !isReady) return;
    apiFetch(`/api/orgs/${reconnectOrgId}/config`)
      .then((data: any) => {
        setStoredClientId(data.clientId || null);
        setForm((prev) => ({
          ...prev,
          orgName: data.orgName || '',
          instanceUrl: data.instanceUrl || '',
          clientId: data.clientIdMasked || '',
        }));
        // Show current connection statuses so user sees what's already connected
        if (data.sfConnected) setSfStatus('connected');
        if (data.targetCrmId) setTargetCrm(data.targetCrmId);
        if (data.targetConnected) {
          if (data.targetCrmId === 'dynamics365') setD365Status('connected');
          if (data.targetCrmId === 'zoho') setZohoStatus('connected');
        }
        // Pre-populate D365 fields with masked values
        if (data.d365) {
          setD365Config({
            tenantId: data.d365.tenantId || '',
            clientId: data.d365.clientId || '',
            clientSecret: data.d365.clientSecret || '',
            environmentUrl: data.d365.environmentUrl || '',
          });
          setD365FromStorage(true);
          // If decryption failed on server, credentials exist but must be re-entered
          if (data.d365.decryptError) {
            setError('D365 credentials exist but could not be decrypted — please re-enter them to reconnect.');
          }
        }
        // Pre-populate Zoho fields with masked values
        if (data.zoho) {
          setZohoConfig((prev) => ({
            ...prev,
            clientId: data.zoho.clientId || '',
            clientSecret: data.zoho.clientSecret || '',
          }));
          if (data.zoho.decryptError) {
            setError('Zoho credentials exist but could not be decrypted — please re-enter them to reconnect.');
          }
        }
        // Pre-populate Fabric config with masked values
        if (data.fabric?.enabled) {
          setFabricEnabled(true);
          setFabricConfig({
            tenantId: data.fabric.tenantId || '',
            servicePrincipalId: data.fabric.servicePrincipalId || '',
            servicePrincipalSecret: data.fabric.servicePrincipalSecret || '',
            sqlEndpoint: data.fabric.sqlEndpoint || '',
            databaseName: data.fabric.databaseName || '',
          });
          setFabricStatus('connected');
        }
      })
      .catch(() => setError('Failed to load org details for reconnect'));
  }, [reconnectOrgId, isReady, apiFetch]);

  const selectedCrm = TARGET_CRMS.find((c) => c.id === targetCrm);

  const ensureOrg = async (): Promise<string> => {
    if (createdOrgId) return createdOrgId;
    const connectData = await apiFetch('/api/orgs/connect', {
      method: 'POST',
      body: JSON.stringify({
        clientId: form.clientId,
        clientSecret: form.clientSecret,
        instanceUrl: form.instanceUrl,
        targetCrm,
        orgName: form.orgName || undefined,
      }),
    });
    if (!connectData.org?.id) throw new Error('Failed to create org');
    setCreatedOrgId(connectData.org.id);
    return connectData.org.id;
  };

  const handleAuthorizeSalesforce = async () => {
    if (!reconnectOrgId && !form.orgName.trim()) {
      setError('Please enter a Connection Name');
      return;
    }
    if (!form.clientId || !form.instanceUrl) {
      setError('Please fill in Client ID and Instance URL');
      return;
    }
    if (!reconnectOrgId && !form.clientSecret) {
      setError('Please fill in all Salesforce fields');
      return;
    }
    setSfLoading(true);
    setError('');
    try {
      let orgId: string;
      // Resolve the actual clientId: if user typed a new one use it; otherwise fall back to stored (unmasked) value
      const isMasked = (val: string) => val.includes('****');
      const effectiveClientId = isMasked(form.clientId) ? (storedClientId || '') : form.clientId;
      if (reconnectOrgId) {
        await apiFetch(`/api/orgs/${reconnectOrgId}/credentials`, {
          method: 'PATCH',
          body: JSON.stringify({
            // Only send clientId if user entered a new one (not the masked placeholder)
            ...(!isMasked(form.clientId) && form.clientId && { clientId: form.clientId }),
            ...(form.clientSecret && { clientSecret: form.clientSecret }),
            instanceUrl: form.instanceUrl,
            ...(form.orgName && { orgName: form.orgName }),
          }),
        });
        orgId = reconnectOrgId;
      } else {
        orgId = await ensureOrg();
      }
      const authorizeData = await apiFetch('/api/salesforce/authorize', {
        method: 'POST',
        body: JSON.stringify({ orgId, clientId: effectiveClientId, instanceUrl: form.instanceUrl }),
      });
      if (!authorizeData.authUrl) throw new Error('Failed to generate authorization URL');
      const width = 600, height = 700;
      const left = window.screenX + (window.outerWidth - width) / 2;
      const top = window.screenY + (window.outerHeight - height) / 2;
      const popup = window.open(authorizeData.authUrl, 'salesforce-oauth', `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`);
      if (popup) {
        const pollTimer = setInterval(() => {
          if (popup.closed) {
            clearInterval(pollTimer);
            setTimeout(() => setSfLoading(false), 500);
          }
        }, 1000);
      } else {
        window.location.href = authorizeData.authUrl;
      }
    } catch (err: any) {
      setError(err.message);
      setSfStatus('error');
      setSfLoading(false);
    }
  };

  const handleReconnectSalesforce = () => {
    setSfStatus('idle');
    setError('');
  };

  const handleAuthorizeD365 = async () => {
    const isMasked = (val: string) => val.includes('****');
    // In reconnect/edit mode: use stored backend values for any masked field
    const usingStoredD365 = reconnectOrgId && d365FromStorage &&
      (isMasked(d365Config.tenantId) || isMasked(d365Config.clientId) || isMasked(d365Config.clientSecret));

    if (!usingStoredD365) {
      if (!d365Config.tenantId || !d365Config.clientId || !d365Config.clientSecret || !d365Config.environmentUrl) {
        setError('Please fill in all Dynamics 365 fields');
        return;
      }
    }
    if (!reconnectOrgId) {
      if (!form.clientId || !form.clientSecret || !form.instanceUrl) {
        setError('Please fill in Salesforce fields first (required to create the org)');
        return;
      }
      if (!form.orgName.trim()) {
        setError('Please enter a Connection Name');
        return;
      }
    }
    setD365Loading(true);
    setError('');
    setD365Info('');
    try {
      const orgId = reconnectOrgId || await ensureOrg();

      let result: any;
      if (usingStoredD365) {
        // Use reconnect endpoint — clientSecret stays on the server
        result = await apiFetch('/api/dynamics/reconnect', {
          method: 'POST',
          body: JSON.stringify({
            orgId,
            // Only send overrides if user typed new values (not masked)
            ...(!isMasked(d365Config.tenantId) && d365Config.tenantId && { tenantId: d365Config.tenantId }),
            ...(!isMasked(d365Config.clientId) && d365Config.clientId && { clientId: d365Config.clientId }),
            ...(!isMasked(d365Config.clientSecret) && d365Config.clientSecret && { clientSecret: d365Config.clientSecret }),
            ...(d365Config.environmentUrl && { environmentUrl: d365Config.environmentUrl }),
          }),
        });
      } else {
        result = await apiFetch('/api/dynamics/authorize', {
          method: 'POST',
          body: JSON.stringify({
            orgId,
            tenantId: d365Config.tenantId,
            clientId: d365Config.clientId,
            clientSecret: d365Config.clientSecret,
            environmentUrl: d365Config.environmentUrl,
          }),
        });
      }
      if (result.success) {
        setD365Status('connected');
        setD365Info(`Connected to ${result.environmentUrl}`);
      } else {
        throw new Error(result.error || 'D365 authorization failed');
      }
    } catch (err: any) {
      setError(err.message);
      setD365Status('error');
    } finally {
      setD365Loading(false);
    }
  };

  const handleReconnectD365 = () => {
    setD365Status('idle');
    setD365Info('');
    setError('');
  };

  const handleAuthorizeZoho = async () => {
    const isMasked = (val: string) => val.includes('****');
    const usingStoredZoho = !!reconnectOrgId && isMasked(zohoConfig.clientId) && isMasked(zohoConfig.clientSecret);
    if (!usingStoredZoho && (!zohoConfig.clientId || !zohoConfig.clientSecret)) {
      setError('Please fill in Zoho Client ID and Client Secret');
      return;
    }
    if (!reconnectOrgId) {
      if (!form.clientId || !form.clientSecret || !form.instanceUrl) {
        setError('Please fill in Salesforce fields first (required to create the org)');
        return;
      }
      if (!form.orgName.trim()) {
        setError('Please enter a Connection Name');
        return;
      }
    }
    setZohoLoading(true);
    setError('');
    try {
      const orgId = reconnectOrgId || await ensureOrg();
      const authorizeData = await apiFetch('/api/zoho/authorize', {
        method: 'POST',
        body: JSON.stringify({
          orgId,
          // Only send if user typed a new (unmasked) value
          ...(!isMasked(zohoConfig.clientId) && { clientId: zohoConfig.clientId }),
          ...(!isMasked(zohoConfig.clientSecret) && { clientSecret: zohoConfig.clientSecret }),
        }),
      });
      if (!authorizeData.authUrl) throw new Error('Failed to generate Zoho authorization URL');
      const width = 600, height = 700;
      const left = window.screenX + (window.outerWidth - width) / 2;
      const top = window.screenY + (window.outerHeight - height) / 2;
      const popup = window.open(authorizeData.authUrl, 'zoho-oauth', `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`);
      if (popup) {
        const pollTimer = setInterval(() => {
          if (popup.closed) {
            clearInterval(pollTimer);
            setTimeout(() => setZohoLoading(false), 500);
          }
        }, 1000);
      } else {
        window.location.href = authorizeData.authUrl;
      }
    } catch (err: any) {
      setError(err.message);
      setZohoStatus('error');
      setZohoLoading(false);
    }
  };

  const handleReconnectZoho = () => {
    setZohoStatus('idle');
    setZohoInfo('');
    setError('');
  };

  const handleTestFabric = async () => {
    const isMasked = (val: string) => val.includes('****');
    const orgId = reconnectOrgId || createdOrgId;
    if (!orgId) {
      setError('Please authorize Salesforce first to create the org, then test Fabric.');
      return;
    }
    // If all sensitive fields are masked (edit mode, no changes), re-save using stored values
    const allMasked = isMasked(fabricConfig.tenantId) && isMasked(fabricConfig.servicePrincipalId) && isMasked(fabricConfig.servicePrincipalSecret);
    if (!allMasked && (!fabricConfig.tenantId || !fabricConfig.servicePrincipalId || !fabricConfig.servicePrincipalSecret || !fabricConfig.sqlEndpoint || !fabricConfig.databaseName)) {
      setError('Please fill in all Fabric Data Lake fields');
      return;
    }
    setFabricLoading(true);
    setError('');
    try {
      // Only send non-masked values; masked means "keep server-stored value"
      const payload: Record<string, string> = { orgId };
      if (!isMasked(fabricConfig.tenantId)) payload.tenantId = fabricConfig.tenantId;
      if (!isMasked(fabricConfig.servicePrincipalId)) payload.servicePrincipalId = fabricConfig.servicePrincipalId;
      if (!isMasked(fabricConfig.servicePrincipalSecret)) payload.servicePrincipalSecret = fabricConfig.servicePrincipalSecret;
      if (fabricConfig.sqlEndpoint) payload.sqlEndpoint = fabricConfig.sqlEndpoint;
      if (fabricConfig.databaseName) payload.databaseName = fabricConfig.databaseName;
      const result = await apiFetch('/api/fabric/test', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (result.success) {
        setFabricStatus('connected');
      } else {
        throw new Error(result.message || 'Fabric test failed');
      }
    } catch (err: any) {
      setError(err.message);
      setFabricStatus('error');
    } finally {
      setFabricLoading(false);
    }
  };

  const bothConnected = sfStatus === 'connected' && (d365Status === 'connected' || zohoStatus === 'connected' || (targetCrm !== 'dynamics365' && targetCrm !== 'zoho'));
  const isEmbed = embed;

  return (
    <div
      data-tour="tour-connect-org-content"
      className={cn(
        'max-w-6xl mx-auto',
        inlineModal && 'max-w-none p-0',
        isEmbed && !inlineModal && 'p-3 max-h-[72vh] overflow-auto flex flex-col',
        !isEmbed && 'p-4 sm:p-5'
      )}
    >
      {!isEmbed && (
        <Button variant="ghost" size="sm" className="mb-4" asChild>
          <Link href="/dashboard">
            <ArrowLeft className="mr-2 h-3.5 w-3.5" />
            Back to Dashboard
          </Link>
        </Button>
      )}

      {!inlineModal && (
      <div className={isEmbed ? 'mb-2' : 'mb-5'}>
        <h1 className={isEmbed ? 'text-lg font-bold' : 'text-xl font-bold'}>
          {reconnectOrgId ? 'Reconnect Salesforce Org' : 'Connect Organization'}
        </h1>
        <p className="text-muted-foreground text-xs mt-0.5">
          {reconnectOrgId ? 'Re-enter your Salesforce credentials and authorize the connection' : 'Configure your source Salesforce org and migration target'}
        </p>
      </div>
      )}

      {error && (
        <Alert variant="destructive" className={isEmbed ? 'mb-2 py-2' : 'mb-4'}>
          <AlertDescription className="text-sm">{error}</AlertDescription>
        </Alert>
      )}

      <div className={isEmbed ? 'mb-2' : 'mb-4'}>
        <Card>
          <CardContent className={isEmbed ? 'py-2 px-3' : 'pt-4 pb-4'}>
            <div className={cn('flex items-center gap-2', isEmbed ? 'mb-2' : 'mb-3')}>
              <div className="p-1.5 bg-primary/10 rounded-lg shrink-0">
                <Building2 className="h-4 w-4 text-primary" />
              </div>
              <div className="min-w-0">
                <Label htmlFor="orgName" className="text-sm font-semibold">
                  Connection Name{!reconnectOrgId && <span className="text-destructive"> *</span>}
                </Label>
                {!isEmbed && <p className="text-xs text-muted-foreground">A friendly name to identify this migration project</p>}
              </div>
            </div>
            <Input
              id="orgName"
              placeholder="e.g., Production Org Migration, Sandbox Testing"
              value={form.orgName}
              onChange={(e) => setForm({ ...form, orgName: e.target.value })}
              className={cn('text-sm', isEmbed ? 'max-w-full' : 'max-w-md')}
            />
          </CardContent>
        </Card>
      </div>

      <div className={cn('grid grid-cols-1 md:grid-cols-2 gap-4', isEmbed ? 'mb-2 flex-1 min-h-0 grid content-start' : 'mb-5')}>
        <Card className={isEmbed ? 'overflow-hidden' : ''}>
          <CardHeader className={cn('pb-2 pt-4 px-4', isEmbed && 'py-2 px-3')}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-blue-50 dark:bg-blue-950/40 rounded-lg">
                  <Cloud className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                </div>
                <div>
                  <CardTitle className="text-base">Source System</CardTitle>
                  <p className="text-xs text-muted-foreground">Salesforce</p>
                </div>
              </div>
              {sfStatus === 'connected' && <Badge className="bg-green-100 text-green-700 border-green-200 text-xs"><CheckCircle2 className="h-3 w-3 mr-1" /> Connected</Badge>}
              {sfStatus === 'error' && <Badge variant="destructive" className="text-xs"><XCircle className="h-3 w-3 mr-1" /> Failed</Badge>}
            </div>
          </CardHeader>
          <CardContent className={cn('space-y-3 pt-0 px-4 pb-4', isEmbed && 'space-y-2 pt-0 px-3 pb-3')}>
            <div className="space-y-1.5">
              <Label htmlFor="clientId" className="text-xs">
                Connected App Client ID
                {reconnectOrgId && storedClientId && form.clientId.includes('****') && (
                  <span className="ml-1.5 text-emerald-600 dark:text-emerald-400 font-normal">✓ stored</span>
                )}
              </Label>
              <Input
                id="clientId"
                placeholder="3MVG9..."
                value={form.clientId}
                onChange={(e) => setForm({ ...form, clientId: e.target.value })}
                className="text-sm font-mono"
              />
              {reconnectOrgId && storedClientId && form.clientId.includes('****') && (
                <p className="text-[11px] text-muted-foreground">Using stored value — enter a new ID only if you want to change it</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="clientSecret" className="text-xs">Client Secret</Label>
              <Input id="clientSecret" type="password" placeholder={reconnectOrgId ? 'Leave blank to keep existing secret' : 'Enter client secret'} value={form.clientSecret} onChange={(e) => setForm({ ...form, clientSecret: e.target.value })} className="text-sm" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="instanceUrl" className="text-xs">Instance URL</Label>
              <Input id="instanceUrl" placeholder="https://yourorg.my.salesforce.com" value={form.instanceUrl} onChange={(e) => setForm({ ...form, instanceUrl: e.target.value })} className="text-sm" />
              <p className="text-[11px] text-muted-foreground">Login URL (e.g. https://login.salesforce.com or sandbox URL)</p>
            </div>
            {sfStatus === 'connected' ? (
              <div className="flex gap-2 pt-1">
                <Button type="button" size="sm" className="flex-1 bg-blue-600 hover:bg-blue-700" disabled><CheckCircle2 className="mr-1.5 h-3.5 w-3.5" /> Salesforce Connected</Button>
                <Button type="button" variant="outline" size="sm" onClick={handleReconnectSalesforce} title="Reconnect"><RefreshCw className="h-3.5 w-3.5" /></Button>
              </div>
            ) : (
              <Button type="button" size="sm" className="w-full bg-blue-600 hover:bg-blue-700 mt-1" disabled={sfLoading || !isReady} onClick={handleAuthorizeSalesforce}>
                {sfLoading ? <OrbitLoader size="sm" /> : <><Cloud className="mr-1.5 h-3.5 w-3.5" /> Authorize Salesforce</>}
              </Button>
            )}
          </CardContent>
        </Card>

        <Card className={isEmbed ? 'overflow-hidden' : ''}>
          <CardHeader className={cn('pb-2 pt-4 px-4', isEmbed && 'py-2 px-3')}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-emerald-50 dark:bg-emerald-950/40 rounded-lg">
                  <ArrowRight className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <CardTitle className="text-base">Target System</CardTitle>
                  <p className="text-xs text-muted-foreground">Migration destination</p>
                </div>
              </div>
              {(d365Status === 'connected' || zohoStatus === 'connected') && <Badge className="bg-green-100 text-green-700 border-green-200 text-xs"><CheckCircle2 className="h-3 w-3 mr-1" /> Connected</Badge>}
              {(d365Status === 'error' || zohoStatus === 'error') && (d365Status !== 'connected' && zohoStatus !== 'connected') && <Badge variant="destructive" className="text-xs"><XCircle className="h-3 w-3 mr-1" /> Failed</Badge>}
            </div>
          </CardHeader>
          <CardContent className={cn('space-y-3 pt-0 px-4 pb-4', isEmbed && 'space-y-2 pt-0 px-3 pb-3')}>
            <div className="space-y-1.5">
              <Label className="text-xs">Target CRM</Label>
              <Select value={targetCrm} onValueChange={setTargetCrm}>
                <SelectTrigger className="text-sm"><SelectValue placeholder="Select target CRM" /></SelectTrigger>
                <SelectContent>
                  {TARGET_CRMS.map((crm) => (
                    <SelectItem key={crm.id} value={crm.id}><span className="flex items-center gap-2"><span>{crm.icon}</span><span>{crm.name}</span></span></SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {targetCrm === 'dynamics365' && (
              <>
                <div className="space-y-3 pt-2 border-t">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground"><Lock className="h-3 w-3" /> Azure AD App Registration Credentials</div>
                  <div className="space-y-1.5">
                    <Label htmlFor="d365TenantId" className="text-xs">
                      Azure Tenant ID
                      {d365FromStorage && d365Config.tenantId.includes('****') && <span className="ml-1.5 text-emerald-600 dark:text-emerald-400 font-normal">✓ stored</span>}
                    </Label>
                    <Input id="d365TenantId" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" value={d365Config.tenantId} onChange={(e) => setD365Config({ ...d365Config, tenantId: e.target.value })} className="text-sm font-mono" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="d365ClientId" className="text-xs">
                      App Client ID
                      {d365FromStorage && d365Config.clientId.includes('****') && <span className="ml-1.5 text-emerald-600 dark:text-emerald-400 font-normal">✓ stored</span>}
                    </Label>
                    <Input id="d365ClientId" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" value={d365Config.clientId} onChange={(e) => setD365Config({ ...d365Config, clientId: e.target.value })} className="text-sm font-mono" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="d365ClientSecret" className="text-xs">
                      App Client Secret
                      {d365FromStorage && <span className="ml-1.5 text-emerald-600 dark:text-emerald-400 font-normal">✓ stored</span>}
                    </Label>
                    <Input id="d365ClientSecret" type="password" placeholder={d365FromStorage ? 'Leave blank to use stored secret' : 'Enter client secret'} value={d365Config.clientSecret} onChange={(e) => setD365Config({ ...d365Config, clientSecret: e.target.value })} className="text-sm" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="d365EnvUrl" className="text-xs">Environment URL</Label>
                    <Input id="d365EnvUrl" placeholder="https://your-org.crm8.dynamics.com" value={d365Config.environmentUrl} onChange={(e) => setD365Config({ ...d365Config, environmentUrl: e.target.value })} className="text-sm" />
                  </div>
                  {d365FromStorage && (
                    <p className="text-[11px] text-muted-foreground">Fields pre-filled from stored credentials — just click Authorize to reconnect.</p>
                  )}
                </div>
                {d365Info && <div className="flex items-center gap-2 p-2 rounded-lg bg-green-50 dark:bg-green-950/30 text-xs text-green-700 dark:text-green-400"><CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0" /><span>{d365Info}</span></div>}
                {d365Status === 'connected' ? (
                  <div className="flex gap-2 pt-1">
                    <Button type="button" size="sm" className="flex-1 bg-emerald-600 hover:bg-emerald-700" disabled><CheckCircle2 className="mr-1.5 h-3.5 w-3.5" /> D365 Connected</Button>
                    <Button type="button" variant="outline" size="sm" onClick={handleReconnectD365} title="Reconnect"><RefreshCw className="h-3.5 w-3.5" /></Button>
                  </div>
                ) : (
                  <Button type="button" size="sm" className="w-full bg-emerald-600 hover:bg-emerald-700 mt-1" disabled={d365Loading || !isReady} onClick={handleAuthorizeD365}>
                    {d365Loading ? <OrbitLoader size="sm" /> : <><Lock className="mr-1.5 h-3.5 w-3.5" /> Authorize Dynamics 365</>}
                  </Button>
                )}
              </>
            )}
            {targetCrm === 'zoho' && (
              <>
                <div className="space-y-3 pt-2 border-t">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground"><Lock className="h-3 w-3" /> Zoho Developer Console Credentials</div>
                  <div className="space-y-1.5">
                    <Label htmlFor="zohoClientId" className="text-xs">Client ID</Label>
                    <Input
                      id="zohoClientId"
                      placeholder="1000.XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
                      value={zohoConfig.clientId}
                      onChange={(e) => setZohoConfig({ ...zohoConfig, clientId: e.target.value })}
                      className="text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="zohoClientSecret" className="text-xs">Client Secret</Label>
                    <Input
                      id="zohoClientSecret"
                      type="password"
                      placeholder="Enter client secret"
                      value={zohoConfig.clientSecret}
                      onChange={(e) => setZohoConfig({ ...zohoConfig, clientSecret: e.target.value })}
                      className="text-sm"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      From <span className="font-medium">api-console.zoho.com</span> → Server-based Applications.
                      Redirect URI: <span className="font-mono">http://localhost:4001/api/auth/zoho/callback</span>
                    </p>
                  </div>
                </div>
                {zohoInfo && (
                  <div className="flex items-center gap-2 p-2 rounded-lg bg-green-50 dark:bg-green-950/30 text-xs text-green-700 dark:text-green-400">
                    <CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0" /><span>{zohoInfo}</span>
                  </div>
                )}
                {zohoStatus === 'connected' ? (
                  <div className="flex gap-2 pt-1">
                    <Button type="button" size="sm" className="flex-1 bg-red-500 hover:bg-red-600" disabled>
                      <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" /> Zoho CRM Connected
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={handleReconnectZoho} title="Reconnect"><RefreshCw className="h-3.5 w-3.5" /></Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    className="w-full bg-red-500 hover:bg-red-600 mt-1"
                    disabled={zohoLoading || !isReady}
                    onClick={handleAuthorizeZoho}
                  >
                    {zohoLoading ? <OrbitLoader size="sm" /> : <><Lock className="mr-1.5 h-3.5 w-3.5" /> Authorize Zoho CRM</>}
                  </Button>
                )}
              </>
            )}
            {targetCrm !== 'dynamics365' && targetCrm !== 'zoho' && (
              <div className="pt-2 border-t">
                <div className="flex items-center gap-2 p-3 rounded-lg bg-muted/50 text-xs text-muted-foreground">
                  <Info className="h-3.5 w-3.5 flex-shrink-0" />
                  <span>{selectedCrm?.name} configuration will be available in a future update. You can proceed with Salesforce authorization now.</span>
                </div>
              </div>
            )}

            {/* Fabric Data Lake — inside Target System card */}
            <div className="pt-2 border-t mt-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="p-1 bg-purple-50 dark:bg-purple-950/40 rounded-md">
                    <Database className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold">Fabric Data Lake</p>
                    <p className="text-[11px] text-muted-foreground">Microsoft Fabric SQL</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {fabricStatus === 'connected' && <Badge className="bg-green-100 text-green-700 border-green-200 text-xs"><CheckCircle2 className="h-3 w-3 mr-1" /> Connected</Badge>}
                  {fabricStatus === 'error' && <Badge variant="destructive" className="text-xs"><XCircle className="h-3 w-3 mr-1" /> Failed</Badge>}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={fabricEnabled}
                    onClick={() => setFabricEnabled(!fabricEnabled)}
                    className={cn(
                      'relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none',
                      fabricEnabled ? 'bg-purple-600' : 'bg-gray-300 dark:bg-gray-600'
                    )}
                  >
                    <span className={cn('inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform', fabricEnabled ? 'translate-x-5' : 'translate-x-0.5')} />
                  </button>
                </div>
              </div>
              {fabricEnabled && (
                <div className="space-y-2 mt-3">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Lock className="h-3 w-3" /> Azure Service Principal Credentials
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="fabricTenantId" className="text-xs">Tenant ID</Label>
                    <Input id="fabricTenantId" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" value={fabricConfig.tenantId} onChange={(e) => setFabricConfig({ ...fabricConfig, tenantId: e.target.value })} className="text-sm font-mono" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="fabricSpId" className="text-xs">Service Principal ID</Label>
                    <Input id="fabricSpId" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" value={fabricConfig.servicePrincipalId} onChange={(e) => setFabricConfig({ ...fabricConfig, servicePrincipalId: e.target.value })} className="text-sm font-mono" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="fabricSpSecret" className="text-xs">Service Principal Secret</Label>
                    <Input id="fabricSpSecret" type="password" placeholder="Enter secret" value={fabricConfig.servicePrincipalSecret} onChange={(e) => setFabricConfig({ ...fabricConfig, servicePrincipalSecret: e.target.value })} className="text-sm" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="fabricEndpoint" className="text-xs">SQL Server Endpoint</Label>
                    <Input id="fabricEndpoint" placeholder="xxx.datawarehouse.fabric.microsoft.com" value={fabricConfig.sqlEndpoint} onChange={(e) => setFabricConfig({ ...fabricConfig, sqlEndpoint: e.target.value })} className="text-sm" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="fabricDb" className="text-xs">Database Name</Label>
                    <Input id="fabricDb" placeholder="my_fabric_database" value={fabricConfig.databaseName} onChange={(e) => setFabricConfig({ ...fabricConfig, databaseName: e.target.value })} className="text-sm" />
                  </div>
                  {fabricStatus === 'connected' ? (
                    <div className="flex gap-2 pt-1">
                      <Button type="button" size="sm" className="flex-1 bg-purple-600 hover:bg-purple-700" disabled>
                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" /> Fabric Connected
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => setFabricStatus('idle')} title="Reconfigure"><RefreshCw className="h-3.5 w-3.5" /></Button>
                    </div>
                  ) : (
                    <Button type="button" size="sm" className="w-full bg-purple-600 hover:bg-purple-700 mt-1" disabled={fabricLoading || !isReady} onClick={handleTestFabric}>
                      {fabricLoading ? <OrbitLoader size="sm" /> : <>Test Fabric Connection</>}
                    </Button>
                  )}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {sfStatus === 'connected' && (
        <Button
          size="lg"
          className="w-full"
          onClick={() => {
            if (onClose) {
              onClose();
            } else if (typeof window !== 'undefined' && window !== window.top) {
              window.parent.postMessage({ type: 'close-connect-org-popup' }, '*');
            } else {
              router.push('/dashboard');
            }
          }}
        >
          {reconnectOrgId ? 'Salesforce Reconnected — ' : bothConnected ? 'Both Systems Connected — ' : ''}
          Go to Dashboard
          <ArrowRight className="ml-2 h-5 w-5" />
        </Button>
      )}
    </div>
  );
}
