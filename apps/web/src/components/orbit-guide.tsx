'use client';

import {
  LayoutDashboard,
  Cloud,
  Brain,
  BarChart3,
  Sparkles,
  Settings,
  BookOpen,
  MessageSquare,
  ArrowRightLeft,
  Rocket,
  Database,
  FileDown,
  User,
  Globe,
  Compass,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export interface OrbitGuideProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const TAB_ITEMS = [
  { value: 'overview', label: 'Overview', icon: BookOpen },
  { value: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { value: 'connect-org', label: 'Connect Org', icon: Cloud },
  { value: 'connect-llm', label: 'Connect LLM', icon: Brain },
  { value: 'llm-usage', label: 'LLM Usage', icon: BarChart3 },
  { value: 'wisdom', label: 'Sense', icon: Sparkles },
  { value: 'org-features', label: 'Org Features', icon: MessageSquare },
  { value: 'settings', label: 'Settings', icon: Settings },
] as const;

export function OrbitGuide({ open, onOpenChange }: OrbitGuideProps) {
  return (
    <>
      {/* Right-side panel: fixed, full height, slides in from right */}
      <div
        aria-hidden={!open}
        className={cn(
          'fixed top-0 right-0 z-[9997] h-full w-full max-w-[100%] sm:max-w-[420px] bg-background border-l border-border shadow-xl',
          'flex flex-col transition-transform duration-300 ease-out',
          open ? 'translate-x-0' : 'translate-x-full'
        )}
      >
        <div className="shrink-0 flex items-start justify-between gap-2 px-4 pt-4 pb-3 border-b border-border">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold">
              <BookOpen className="h-5 w-5 text-orbit-lime" />
              Gruveon Guide
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Learn about each part of Gruveon. Use the tabs below to explore.
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onOpenChange(false)}
            className="shrink-0"
            aria-label="Close Gruveon Guide"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <Tabs defaultValue="overview" className="flex-1 flex flex-col min-h-0">
          <TabsList className="mx-4 mt-3 shrink-0 w-auto flex-wrap h-auto gap-1 bg-muted/80 p-1">
            {TAB_ITEMS.map((tab) => {
              const Icon = tab.icon;
              return (
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                  className="gap-1.5 data-[state=active]:bg-orbit-lime data-[state=active]:text-primary-foreground"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {tab.label}
                </TabsTrigger>
              );
            })}
          </TabsList>

          <div className="flex-1 overflow-y-auto px-4 pb-6 mt-3 min-h-[320px]">
            <TabsContent value="overview" className="mt-0">
              <GuideSection
                title="Welcome to Gruveon"
                description="Gruveon helps you migrate from Salesforce to your target CRM (e.g. Microsoft Dynamics 365) using AI."
              >
                <ul className="space-y-2 text-sm text-muted-foreground list-disc list-inside">
                  <li>
                    <strong className="text-foreground">Dashboard</strong> — Your home. View connected orgs, stats, and open any org for Agent Chat, Code Converter, or Deployment Plans.
                  </li>
                  <li>
                    <strong className="text-foreground">Connect Org</strong> — Connect a Salesforce org and set your migration target (e.g. Dynamics 365).
                  </li>
                  <li>
                    <strong className="text-foreground">Connect LLM</strong> — Configure LLM connections (OpenAI, Anthropic, etc.) used by the app.
                  </li>
                  <li>
                    <strong className="text-foreground">LLM Usage</strong> — View token usage, costs, and analytics across the app.
                  </li>
                  <li>
                    <strong className="text-foreground">Sense</strong> — Ask questions about your org data with natural language and get charts and insights.
                  </li>
                  <li>
                    <strong className="text-foreground">Settings</strong> — Profile, theme, time zone, <strong className="text-foreground">Vector Database</strong> status (used for Agent Chat RAG and Sense), and replay the guided tour.
                  </li>
                </ul>
              </GuideSection>
            </TabsContent>

            <TabsContent value="dashboard" className="mt-0">
              <GuideSection
                title="Dashboard"
                description="Your home for all connected Salesforce organizations and quick access to org features."
              >
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-semibold mb-1">Stats cards</h4>
                    <p className="text-sm text-muted-foreground">
                      See counts for Connected Orgs, Metadata Extracted, and Agent Chat Sessions at a glance.
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1">Your Salesforce Orgs</h4>
                    <p className="text-sm text-muted-foreground mb-2">
                      Each org row shows name, instance URL, connection status, target CRM, and last metadata/data sync times.
                    </p>
                    <ul className="text-sm text-muted-foreground list-disc list-inside space-y-1">
                      <li>Click an org to open its detail page (extract metadata, chat, convert, deployments).</li>
                      <li>Use <strong className="text-foreground">Agent Chat</strong> to open AI chat for that org.</li>
                      <li>Use <strong className="text-foreground">Connect Org</strong> to add a new Salesforce + target connection.</li>
                      <li>Delete removes the org and all its metadata and chat history.</li>
                    </ul>
                  </div>
                </div>
              </GuideSection>
            </TabsContent>

            <TabsContent value="connect-org" className="mt-0">
              <GuideSection
                title="Connect Organization"
                description="Configure your source Salesforce org and migration target (e.g. Dynamics 365). Follow the steps below to get each value you need."
              >
                <div className="space-y-5">
                  <div>
                    <h4 className="text-sm font-semibold mb-1">Connection name</h4>
                    <p className="text-sm text-muted-foreground">
                      A friendly name for this migration project (e.g. &quot;Production Org Migration&quot;). You choose this; no setup required.
                    </p>
                  </div>

                  <div>
                    <h4 className="text-sm font-semibold mb-2">Source system — Salesforce</h4>
                    <p className="text-sm text-muted-foreground mb-3">
                      In Gruveon you enter <strong className="text-foreground">Client ID</strong>, <strong className="text-foreground">Client Secret</strong>, and <strong className="text-foreground">Instance URL</strong>. Here is where to get each one and what steps to follow.
                    </p>
                    <ul className="text-sm text-muted-foreground space-y-2 list-none pl-0">
                      <li className="font-medium text-foreground">Step 1: Create a Connected App</li>
                      <li>In Salesforce: <strong>Setup</strong> → <strong>Apps</strong> → <strong>App Manager</strong> → <strong>New Connected App</strong>.</li>
                      <li>Fill in: Connected App Name, API Name, Contact Email. Enable <strong>OAuth Settings</strong>. Set Callback URL (e.g. <code className="text-xs bg-muted px-1 rounded">http://localhost:8765/callback</code>). Select OAuth Scopes: <code className="text-xs bg-muted px-1 rounded">api</code>, <code className="text-xs bg-muted px-1 rounded">refresh_token</code>, <code className="text-xs bg-muted px-1 rounded">offline_access</code>, <code className="text-xs bg-muted px-1 rounded">full</code>. Save and wait 2–10 minutes for propagation.</li>
                      <li className="font-medium text-foreground mt-2">Step 2: Get Consumer Key &amp; Secret (→ Client ID &amp; Client Secret)</li>
                      <li>In the Connected App, click <strong>Manage Consumer Details</strong>. Verify your identity (email). Copy <strong>Consumer Key</strong> → use as <strong>Client ID</strong> in Gruveon. Copy <strong>Consumer Secret</strong> → use as <strong>Client Secret</strong> in Gruveon.</li>
                      <li className="font-medium text-foreground mt-2">Step 3: Get your Instance URL</li>
                      <li><strong>Sandbox:</strong> <code className="text-xs bg-muted px-1 rounded">https://[your-org]--[sandbox-name].sandbox.my.salesforce.com</code></li>
                      <li><strong>Production:</strong> <code className="text-xs bg-muted px-1 rounded">https://[your-org].my.salesforce.com</code></li>
                      <li>You can copy the instance URL from the address bar after logging into Salesforce, or from the Connected App / org settings.</li>
                    </ul>
                  </div>

                  <div>
                    <h4 className="text-sm font-semibold mb-2">Target system — Dynamics 365</h4>
                    <p className="text-sm text-muted-foreground mb-3">
                      In Gruveon you enter <strong className="text-foreground">Tenant ID</strong>, <strong className="text-foreground">Client ID</strong>, <strong className="text-foreground">Client Secret</strong>, and <strong className="text-foreground">Environment URL</strong>. Here is where to get each one and what steps to follow.
                    </p>
                    <ul className="text-sm text-muted-foreground space-y-2 list-none pl-0">
                      <li className="font-medium text-foreground">Step 1: Create Azure AD App Registration</li>
                      <li>Go to <strong>Azure Portal</strong> (portal.azure.com) → <strong>Azure Active Directory</strong> → <strong>App registrations</strong> → <strong>+ New registration</strong>. Name the app (e.g. SF2D365POC). Supported account types: &quot;Accounts in this organizational directory only&quot;. Redirect URI can be left blank for client credentials. Click <strong>Register</strong>.</li>
                      <li className="font-medium text-foreground mt-2">Step 2: Get Tenant ID and Client ID</li>
                      <li>On the app registration <strong>Overview</strong> page, copy <strong>Application (client) ID</strong> → use as <strong>Client ID</strong> in Gruveon. Copy <strong>Directory (tenant) ID</strong> → use as <strong>Tenant ID</strong> in Gruveon.</li>
                      <li className="font-medium text-foreground mt-2">Step 3: Create Client Secret</li>
                      <li>In the app: <strong>Certificates &amp; secrets</strong> → <strong>+ New client secret</strong>. Add a description, set expiration, click <strong>Add</strong>. <strong>Copy the secret value immediately</strong> — it is shown only once. Use this as <strong>Client Secret</strong> in Gruveon.</li>
                      <li className="font-medium text-foreground mt-2">Step 4: Configure API Permissions</li>
                      <li><strong>API permissions</strong> → <strong>+ Add a permission</strong> → <strong>Dynamics CRM</strong> → Delegated permissions → <code className="text-xs bg-muted px-1 rounded">user_impersonation</code>. Add permissions, then <strong>Grant admin consent</strong> (requires admin).</li>
                      <li className="font-medium text-foreground mt-2">Step 5: Add Application User in Dynamics 365 (required)</li>
                      <li>Option A: <strong>Power Platform Admin Center</strong> (admin.powerplatform.microsoft.com) → <strong>Environments</strong> → your environment → <strong>Settings</strong> → <strong>Users + permissions</strong> → <strong>Application users</strong> → <strong>+ New app user</strong>. Add your app by Client ID, choose Business Unit, assign Security Roles (e.g. System Administrator or System Customizer + Basic User). Create.</li>
                      <li>Option B: In D365: <strong>Settings</strong> → <strong>Security</strong> → <strong>Users</strong>, view <strong>Application Users</strong> → <strong>+ New</strong>. Set Application ID (Azure Client ID), Full Name, Primary Email. Save and assign security roles.</li>
                      <li className="font-medium text-foreground mt-2">Step 6: Get Environment URL</li>
                      <li>Your Dynamics 365 environment URL looks like <code className="text-xs bg-muted px-1 rounded">https://[org-name].crm8.dynamics.com</code>. Copy it from the browser when you are in your D365 environment. Use this as <strong>Environment URL</strong> in Gruveon.</li>
                    </ul>
                  </div>

                  <div className="text-sm text-muted-foreground border-t border-border pt-3">
                    <strong className="text-foreground">In Gruveon:</strong> After entering the values above, click <strong>Authorize Salesforce</strong> (OAuth popup), then for Dynamics 365 click <strong>Authorize Dynamics 365</strong>. When both show connected, use <strong>Go to Dashboard</strong> to manage the org.
                  </div>
                </div>
              </GuideSection>
            </TabsContent>

            <TabsContent value="connect-llm" className="mt-0">
              <GuideSection
                title="Connect LLM"
                description="Configure language model providers used by Agent Chat, Code Converter, and other AI features."
              >
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-semibold mb-1">Providers</h4>
                    <p className="text-sm text-muted-foreground mb-2">
                      Add and manage connections for OpenAI, Anthropic, Cohere, Google (Gemini), and others. Each provider typically requires an API key or similar credentials.
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1">Usage</h4>
                    <p className="text-sm text-muted-foreground">
                      Once configured, these LLMs power org Agent Chat, Code Converter migration, and Sense. Check <strong className="text-foreground">LLM Usage</strong> for token and cost tracking.
                    </p>
                  </div>
                </div>
              </GuideSection>
            </TabsContent>

            <TabsContent value="llm-usage" className="mt-0">
              <GuideSection
                title="LLM Usage"
                description="View token usage, costs, and analytics for all AI calls in the app."
              >
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-semibold mb-1">Summary stats</h4>
                    <p className="text-sm text-muted-foreground">
                      Total calls, input/output tokens, total tokens, and cost in USD across Agent Chat, Code Convert (migrate), and Indexing.
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1">Usage log</h4>
                    <p className="text-sm text-muted-foreground mb-2">
                      Table of each LLM call: call type (chat, migrate, index), provider, model, tokens, cost, duration, status. You can filter by call type. There is also per-org LLM usage under each org&apos;s detail page.
                    </p>
                  </div>
                </div>
              </GuideSection>
            </TabsContent>

            <TabsContent value="wisdom" className="mt-0">
              <GuideSection
                title="Sense"
                description="Making sense of your business data. Ask questions about your org data in natural language and get answers with charts and insights."
              >
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-semibold mb-1">How it works</h4>
                    <p className="text-sm text-muted-foreground mb-2">
                      Select an org that has metadata extracted and (optionally) data synced. Ask questions like &quot;How many Accounts by Type?&quot; or &quot;Top 10 Opportunities by Amount&quot;. Sense uses your synced data and can return tables and charts (bar, pie, line).
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1">Requirements</h4>
                    <p className="text-sm text-muted-foreground">
                      Org must have <strong className="text-foreground">Extract Metadata</strong> and <strong className="text-foreground">Sync Database</strong> completed. For best results, run <strong className="text-foreground">Index to Qdrant</strong> from the org detail page so the AI can search metadata.
                    </p>
                  </div>
                </div>
              </GuideSection>
            </TabsContent>

            <TabsContent value="org-features" className="mt-0">
              <GuideSection
                title="Org Features"
                description="From the Dashboard, click an org to open its detail page. There you get data actions, AI tools, and reporting."
              >
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-semibold mb-1 flex items-center gap-1.5">
                      <Database className="h-4 w-4" /> Data &amp; sync
                    </h4>
                    <ul className="text-sm text-muted-foreground list-disc list-inside space-y-1">
                      <li><strong className="text-foreground">Extract Metadata</strong> — Pull objects, fields, Apex, triggers, flows, validation rules, LWC, Aura from Salesforce.</li>
                      <li><strong className="text-foreground">Sync Database</strong> — Sync table data into the app (needed for Sense reports/charts).</li>
                      <li><strong className="text-foreground">Index to Qdrant</strong> — Index metadata and Sense data for Agent Chat and search (requires Qdrant and AI service).</li>
                      <li><strong className="text-foreground">Qdrant status</strong> — Check if AI service and Qdrant are reachable.</li>
                      <li><strong className="text-foreground">Clear Metadata</strong> — Remove extracted metadata (you can re-extract later).</li>
                    </ul>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1 flex items-center gap-1.5">
                      <MessageSquare className="h-4 w-4" /> Agent Chat
                    </h4>
                    <p className="text-sm text-muted-foreground">
                      AI Agent Chat for this org. Ask questions about metadata and get answers using indexed data. Create multiple sessions; responses can include source references.
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1 flex items-center gap-1.5">
                      <ArrowRightLeft className="h-4 w-4" /> Code Converter
                    </h4>
                    <p className="text-sm text-muted-foreground">
                      Convert Salesforce metadata or code (Apex classes, triggers, flows, LWC, Aura) toward your target CRM format. Browse by type, select components, and run conversion with token usage shown.
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1 flex items-center gap-1.5">
                      <Rocket className="h-4 w-4" /> Deployment Plans
                    </h4>
                    <p className="text-sm text-muted-foreground">
                      Create and manage deployment plans for migrating this org to the target. Plans track schema and code items, status (draft, deploying, completed, partial, failed), and deployment duration.
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1 flex items-center gap-1.5">
                      <FileDown className="h-4 w-4" /> Report
                    </h4>
                    <p className="text-sm text-muted-foreground">
                      Generate and download a PDF migration assessment report for this org (after metadata is extracted).
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1">Metadata summary</h4>
                    <p className="text-sm text-muted-foreground">
                      Counts for Objects, Fields, Apex Classes, Triggers, Flows, Validation Rules, LWC, and Aura. Hover cards on the org page for term definitions.
                    </p>
                  </div>
                </div>
              </GuideSection>
            </TabsContent>

            <TabsContent value="settings" className="mt-0">
              <GuideSection
                title="Settings"
                description="Profile, preferences, and app tour."
              >
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-semibold mb-1 flex items-center gap-1.5">
                      <User className="h-4 w-4" /> Profile
                    </h4>
                    <p className="text-sm text-muted-foreground">
                      Your name, email, and role. Authentication is via Google OAuth.
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1 flex items-center gap-1.5">
                      <Compass className="h-4 w-4" /> Guided tour
                    </h4>
                    <p className="text-sm text-muted-foreground">
                      Click &quot;Show tour again&quot; to replay the quick app tour. It highlights the sidebar (Dashboard, Connect Org, Connect LLM, LLM Usage, Sense, Settings) and your account menu.
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1 flex items-center gap-1.5">
                      <Database className="h-4 w-4" /> Vector Database
                    </h4>
                    <p className="text-sm text-muted-foreground">
                      Status of the vector store (Qdrant or FAISS) used for <strong className="text-foreground">Agent Chat</strong> RAG and <strong className="text-foreground">Sense</strong>. Run &quot;Index to Qdrant&quot; from each org to populate. Open the dashboard link to inspect collections.
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1 flex items-center gap-1.5">
                      <Globe className="h-4 w-4" /> Preferences
                    </h4>
                    <p className="text-sm text-muted-foreground">
                      Set your <strong className="text-foreground">Time zone</strong>. All dates and times in the app (sync history, chat sessions, LLM usage, deployments) are shown in this time zone.
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-1">Account</h4>
                    <p className="text-sm text-muted-foreground">
                      View authentication method, plan, and role. Sign out from the user menu in the sidebar.
                    </p>
                  </div>
                </div>
              </GuideSection>
            </TabsContent>
          </div>
        </Tabs>
      </div>
    </>
  );
}

function GuideSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="border-border/80">
      <CardContent className="pt-5 pb-5">
        <h3 className="font-semibold text-base mb-1">{title}</h3>
        <p className="text-sm text-muted-foreground mb-4">{description}</p>
        {children}
      </CardContent>
    </Card>
  );
}
