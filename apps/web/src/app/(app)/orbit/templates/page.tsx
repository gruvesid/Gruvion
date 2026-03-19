'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ChevronLeft,
  Bot,
  Star,
  Loader2,
  Headphones,
  TrendingUp,
  BarChart2,
  Calendar,
  Shield,
  Code,
  Rocket,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useApi } from '@/hooks/useApi';
import { OrbitLoader } from '@/components/orbit-loader';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { toast } from 'sonner';

interface AgentTemplate {
  id: string;
  name: string;
  description: string;
  category: 'support' | 'sales' | 'analytics' | 'productivity' | 'compliance';
  tools: string[];
  requiredConnectors: string[];
  verified: boolean;
  author: string;
  version: string;
  instructions?: string;
}

const CATEGORY_ICONS: Record<string, React.ElementType> = {
  support: Headphones,
  sales: TrendingUp,
  analytics: BarChart2,
  productivity: Calendar,
  compliance: Shield,
};

const CATEGORY_LABELS: Record<string, string> = {
  support: 'Support',
  sales: 'Sales',
  analytics: 'Analytics',
  productivity: 'Productivity',
  compliance: 'Compliance',
};

export default function AgentTemplatesPage() {
  const router = useRouter();
  const { apiFetch, isReady, connectionError } = useApi();
  const [templates, setTemplates] = useState<AgentTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'all' | AgentTemplate['category']>('all');
  const [deployDialogOpen, setDeployDialogOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<AgentTemplate | null>(null);
  const [deploying, setDeploying] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customInstructions, setCustomInstructions] = useState('');

  const fetchTemplates = useCallback(async () => {
    try {
      const data = await apiFetch('/v1/agent-templates');
      setTemplates((data.templates as AgentTemplate[]) || []);
    } catch (e) {
      console.error('Failed to fetch templates:', e);
      setTemplates([]);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (!isReady) return;
    fetchTemplates();
  }, [isReady, fetchTemplates]);

  useEffect(() => {
    if (connectionError) setLoading(false);
  }, [connectionError]);

  const openDeploy = async (template: AgentTemplate) => {
    try {
      const data = await apiFetch(`/v1/agent-templates/${template.id}`);
      setSelectedTemplate(data.template as AgentTemplate);
      setCustomName('');
      setCustomInstructions(data.template?.instructions || '');
      setDeployDialogOpen(true);
    } catch {
      toast.error('Failed to load template details');
    }
  };

  const handleDeploy = async () => {
    if (!selectedTemplate) return;
    setDeploying(true);
    try {
      const body: Record<string, unknown> = {};
      if (customName.trim()) body.name = customName.trim();
      if (customInstructions.trim() && customInstructions.trim() !== selectedTemplate.instructions) {
        body.instructions = customInstructions.trim();
      }
      await apiFetch(`/v1/agent-templates/${selectedTemplate.id}/deploy`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      toast.success(`Agent "${customName.trim() || selectedTemplate.name}" created from template`);
      setDeployDialogOpen(false);
      router.push('/orbit?tab=agents');
    } catch (err: any) {
      toast.error(err?.error || err?.message || 'Failed to deploy template');
    } finally {
      setDeploying(false);
    }
  };

  const filteredTemplates = tab === 'all' ? templates : templates.filter((t) => t.category === tab);
  const categories = ['all', 'support', 'sales', 'analytics', 'productivity', 'compliance'] as const;

  return (
    <div className="flex flex-1 flex-col gap-6 p-4 md:p-6">
      {connectionError && (
        <Alert variant="destructive">
          <AlertDescription>
            Cannot connect to the API. Ensure the API server is running.
          </AlertDescription>
        </Alert>
      )}

      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/orbit">
            <ChevronLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Agent Templates</h1>
          <p className="text-muted-foreground">
            Pre-built agents ready to deploy with one click.
          </p>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList className="flex flex-wrap gap-1">
          {categories.map((cat) => {
            const Icon = cat === 'all' ? Bot : CATEGORY_ICONS[cat];
            return (
              <TabsTrigger key={cat} value={cat} className="flex items-center gap-2">
                <Icon className="h-4 w-4" />
                {cat === 'all' ? 'All' : CATEGORY_LABELS[cat]}
              </TabsTrigger>
            );
          })}
        </TabsList>

        <TabsContent value={tab} className="mt-6 space-y-4">
          {loading ? (
            <OrbitLoader />
          ) : filteredTemplates.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                <Bot className="text-muted-foreground mb-4 h-12 w-12" />
                <p className="text-muted-foreground font-medium">No templates found</p>
                <p className="text-muted-foreground mt-1 text-sm">
                  {tab === 'all' ? 'Templates will appear here when available.' : `No ${CATEGORY_LABELS[tab]} templates available.`}
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredTemplates.map((template) => {
                const CategoryIcon = CATEGORY_ICONS[template.category] || Bot;
                return (
                  <Card key={template.id} className="flex flex-col">
                    <CardHeader>
                      <div className="flex items-start justify-between gap-2">
                        <div className="bg-muted flex h-10 w-10 items-center justify-center rounded-lg">
                          <CategoryIcon className="h-5 w-5" />
                        </div>
                        {template.verified && (
                          <Badge variant="secondary" className="text-xs">
                            <Star className="mr-1 h-3 w-3 fill-amber-500 text-amber-500" />
                            Verified
                          </Badge>
                        )}
                      </div>
                      <CardTitle className="mt-2 text-base">{template.name}</CardTitle>
                      <CardDescription className="line-clamp-2">{template.description}</CardDescription>
                    </CardHeader>
                    <CardContent className="mt-auto space-y-3">
                      <div className="flex flex-wrap gap-1">
                        {template.tools.slice(0, 3).map((tool) => (
                          <Badge key={tool} variant="outline" className="text-xs">
                            {tool}
                          </Badge>
                        ))}
                        {template.tools.length > 3 && (
                          <Badge variant="outline" className="text-xs">
                            +{template.tools.length - 3}
                          </Badge>
                        )}
                      </div>
                      {template.requiredConnectors.length > 0 && (
                        <p className="text-muted-foreground text-xs">
                          Requires: {template.requiredConnectors.join(', ')}
                        </p>
                      )}
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground text-xs">
                          {template.author} · v{template.version}
                        </span>
                        <Button size="sm" onClick={() => openDeploy(template)}>
                          <Rocket className="mr-1 h-3 w-3" />
                          Deploy
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={deployDialogOpen} onOpenChange={setDeployDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Deploy {selectedTemplate?.name}</DialogTitle>
            <DialogDescription>
              Customize the agent before deploying. You can modify the name and instructions.
            </DialogDescription>
          </DialogHeader>
          {selectedTemplate && (
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label>Agent Name</Label>
                <Input
                  placeholder={selectedTemplate.name}
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label>Instructions</Label>
                <Textarea
                  rows={8}
                  placeholder="Agent instructions..."
                  value={customInstructions}
                  onChange={(e) => setCustomInstructions(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label>Tools</Label>
                <div className="flex flex-wrap gap-1">
                  {selectedTemplate.tools.map((tool) => (
                    <Badge key={tool} variant="secondary">
                      {tool}
                    </Badge>
                  ))}
                </div>
              </div>
              {selectedTemplate.requiredConnectors.length > 0 && (
                <Alert>
                  <AlertDescription>
                    This template requires the following connectors: {selectedTemplate.requiredConnectors.join(', ')}.
                    Make sure they are configured in the Connector Marketplace.
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeployDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleDeploy} disabled={deploying}>
              {deploying ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Deploy Agent'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
