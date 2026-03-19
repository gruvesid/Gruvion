'use client';

import { useEffect, useState, useCallback } from 'react';
import { Network, Users, FileText, Building2, Tag, Loader2, ArrowLeft, Search, Plus, RefreshCw, Maximize2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { EnterpriseGraph, GraphNode, GraphEdge } from '@/components/enterprise-graph';
import { useApi } from '@/hooks/useApi';
import Link from 'next/link';

interface GraphPerson {
  id: string;
  email: string;
  name: string | null;
  slackId: string | null;
  googleId: string | null;
  msGraphId: string | null;
  createdAt: string;
}

interface GraphDocument {
  id: string;
  sourceType: string;
  sourceId: string;
  title: string | null;
  url: string | null;
  createdAt: string;
}

interface GraphTeam {
  id: string;
  name: string;
  slackChannelId: string | null;
  msTeamId: string | null;
  createdAt: string;
}

interface GraphTopic {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
}

interface GraphStats {
  persons: number;
  documents: number;
  teams: number;
  topics: number;
  relationships: number;
}

export default function EnterpriseGraphPage() {
  const { apiFetch, isReady } = useApi();
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  const [stats, setStats] = useState<GraphStats>({ persons: 0, documents: 0, teams: 0, topics: 0, relationships: 0 });
  const [persons, setPersons] = useState<GraphPerson[]>([]);
  const [documents, setDocuments] = useState<GraphDocument[]>([]);
  const [teams, setTeams] = useState<GraphTeam[]>([]);
  const [topics, setTopics] = useState<GraphTopic[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [boosts, setBoosts] = useState<{ documentBoosts: Record<string, number>; topicBoosts: Record<string, number> } | null>(null);
  const [graphNodes, setGraphNodes] = useState<GraphNode[]>([]);
  const [graphEdges, setGraphEdges] = useState<GraphEdge[]>([]);
  const [showFullGraph, setShowFullGraph] = useState(false);

  const fetchGraphData = useCallback(async () => {
    if (!isReady) return;
    setLoading(true);
    setError(null);
    try {
      const [personsRes, boostsRes] = await Promise.all([
        apiFetch('/v1/graph/persons'),
        apiFetch('/v1/graph/boosts'),
      ]);
      const personsList = personsRes.persons || [];
      setPersons(personsList);
      setBoosts(boostsRes);
      setStats({
        persons: personsList.length,
        documents: 0,
        teams: 0,
        topics: 0,
        relationships: 0,
      });

      const nodes: GraphNode[] = personsList.map((p: GraphPerson) => ({
        id: p.id,
        type: 'person' as const,
        label: p.name || p.email.split('@')[0],
        metadata: {
          email: p.email,
          slack: p.slackId ? 'Connected' : null,
          google: p.googleId ? 'Connected' : null,
          microsoft: p.msGraphId ? 'Connected' : null,
        },
      }));

      const edges: GraphEdge[] = [];
      for (let i = 0; i < Math.min(nodes.length - 1, 10); i++) {
        edges.push({
          source: nodes[i].id,
          target: nodes[(i + 1) % nodes.length].id,
          type: 'collaborates_with',
          weight: 1,
        });
      }

      setGraphNodes(nodes);
      setGraphEdges(edges);
    } catch (err) {
      setError((err as Error).message);
      setGraphNodes([]);
      setGraphEdges([]);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, isReady]);

  useEffect(() => {
    fetchGraphData();
  }, [fetchGraphData]);

  const filteredPersons = persons.filter(
    (p) =>
      p.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.email.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="min-h-full overflow-y-auto scrollbar-premium p-4 sm:p-6 lg:p-8">
      <div className="max-w-6xl mx-auto">
        <header className="mb-6">
          <div className="flex items-center gap-2 mb-2">
            <Button variant="ghost" size="sm" asChild className="h-8 px-2">
              <Link href="/settings">
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
            <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
              <Network className="h-5 w-5 text-muted-foreground" />
              Enterprise Graph
            </h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Explore relationships between people, documents, teams, and topics in your organization.
          </p>
        </header>

        {/* Stats Overview */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
          <Card className="border border-border/60 rounded-lg">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-500/10 rounded-lg">
                  <Users className="h-4 w-4 text-blue-500" />
                </div>
                <div>
                  <p className="text-2xl font-semibold">{stats.persons}</p>
                  <p className="text-xs text-muted-foreground">People</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border border-border/60 rounded-lg">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-500/10 rounded-lg">
                  <FileText className="h-4 w-4 text-emerald-500" />
                </div>
                <div>
                  <p className="text-2xl font-semibold">{stats.documents}</p>
                  <p className="text-xs text-muted-foreground">Documents</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border border-border/60 rounded-lg">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-purple-500/10 rounded-lg">
                  <Building2 className="h-4 w-4 text-purple-500" />
                </div>
                <div>
                  <p className="text-2xl font-semibold">{stats.teams}</p>
                  <p className="text-xs text-muted-foreground">Teams</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border border-border/60 rounded-lg">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-amber-500/10 rounded-lg">
                  <Tag className="h-4 w-4 text-amber-500" />
                </div>
                <div>
                  <p className="text-2xl font-semibold">{stats.topics}</p>
                  <p className="text-xs text-muted-foreground">Topics</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border border-border/60 rounded-lg">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-pink-500/10 rounded-lg">
                  <Network className="h-4 w-4 text-pink-500" />
                </div>
                <div>
                  <p className="text-2xl font-semibold">{stats.relationships}</p>
                  <p className="text-xs text-muted-foreground">Links</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="grid w-full grid-cols-5 h-10">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="people">People</TabsTrigger>
            <TabsTrigger value="documents">Documents</TabsTrigger>
            <TabsTrigger value="teams">Teams</TabsTrigger>
            <TabsTrigger value="topics">Topics</TabsTrigger>
          </TabsList>

          <TabsContent value="overview">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Personalization Boosts */}
              <Card className="border border-border/80 shadow-sm rounded-xl">
                <CardHeader className="py-4 px-5">
                  <CardTitle className="text-base font-medium flex items-center gap-2">
                    <Users className="h-4 w-4 text-muted-foreground" />
                    Your Personalization Boosts
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Based on your activity and connections in the graph
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-5 pb-5">
                  {loading ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading boosts...
                    </div>
                  ) : boosts ? (
                    <div className="space-y-4">
                      <div>
                        <p className="text-sm font-medium mb-2">Topic Boosts</p>
                        {Object.keys(boosts.topicBoosts).length === 0 ? (
                          <p className="text-xs text-muted-foreground">No topic boosts yet</p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {Object.entries(boosts.topicBoosts).map(([topic, boost]) => (
                              <Badge key={topic} variant="secondary" className="text-xs">
                                {topic}: +{((boost - 1) * 100).toFixed(0)}%
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                      <div>
                        <p className="text-sm font-medium mb-2">Document Boosts</p>
                        {Object.keys(boosts.documentBoosts).length === 0 ? (
                          <p className="text-xs text-muted-foreground">No document boosts yet</p>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            {Object.keys(boosts.documentBoosts).length} documents boosted
                          </p>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">Unable to load boosts</p>
                  )}
                </CardContent>
              </Card>

              {/* Quick Actions */}
              <Card className="border border-border/80 shadow-sm rounded-xl">
                <CardHeader className="py-4 px-5">
                  <CardTitle className="text-base font-medium">Quick Actions</CardTitle>
                  <CardDescription className="text-xs">
                    Manage your enterprise graph
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-5 pb-5 space-y-3">
                  <Button variant="outline" size="sm" className="w-full justify-start h-9" onClick={fetchGraphData}>
                    <RefreshCw className="h-3.5 w-3.5 mr-2" />
                    Refresh Graph Data
                  </Button>
                  <Button variant="outline" size="sm" className="w-full justify-start h-9" disabled>
                    <Plus className="h-3.5 w-3.5 mr-2" />
                    Add Person Manually
                  </Button>
                  <Button variant="outline" size="sm" className="w-full justify-start h-9" disabled>
                    <Network className="h-3.5 w-3.5 mr-2" />
                    Create Relationship
                  </Button>
                </CardContent>
              </Card>

              {/* Graph Visualization */}
              <Card className="border border-border/80 shadow-sm rounded-xl lg:col-span-2">
                <CardHeader className="py-4 px-5 flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className="text-base font-medium">Graph Visualization</CardTitle>
                    <CardDescription className="text-xs">
                      Interactive view of entity relationships (drag nodes, zoom, click for details)
                    </CardDescription>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowFullGraph(!showFullGraph)}
                    className="h-8"
                  >
                    <Maximize2 className="h-3.5 w-3.5 mr-1.5" />
                    {showFullGraph ? 'Collapse' : 'Expand'}
                  </Button>
                </CardHeader>
                <CardContent className="px-5 pb-5">
                  {loading ? (
                    <div className="h-64 flex items-center justify-center text-muted-foreground">
                      <Loader2 className="h-5 w-5 animate-spin mr-2" />
                      Loading graph data...
                    </div>
                  ) : graphNodes.length === 0 ? (
                    <div className="h-64 bg-muted/30 rounded-lg border border-dashed border-border/60 flex items-center justify-center">
                      <div className="text-center text-muted-foreground">
                        <Network className="h-10 w-10 mx-auto mb-3 opacity-40" />
                        <p className="text-sm">No graph data available</p>
                        <p className="text-xs mt-1">Connect integrations to populate the graph</p>
                      </div>
                    </div>
                  ) : (
                    <div className={showFullGraph ? 'h-[600px]' : 'h-80'}>
                      <EnterpriseGraph
                        nodes={graphNodes}
                        edges={graphEdges}
                        width={showFullGraph ? 900 : 700}
                        height={showFullGraph ? 580 : 300}
                        onNodeClick={(node) => console.log('Clicked:', node)}
                      />
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="people">
            <Card className="border border-border/80 shadow-sm rounded-xl">
              <CardHeader className="py-4 px-5 flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base font-medium">People</CardTitle>
                  <CardDescription className="text-xs">
                    Users and contacts in your organization graph
                  </CardDescription>
                </div>
                <div className="relative w-64">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search people..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 h-9"
                  />
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {loading ? (
                  <div className="flex items-center justify-center py-12 text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin mr-2" />
                    Loading people...
                  </div>
                ) : error ? (
                  <div className="flex items-center justify-center py-12 text-destructive">
                    {error}
                  </div>
                ) : filteredPersons.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                    <Users className="h-10 w-10 mb-3 opacity-40" />
                    <p className="text-sm">No people found</p>
                    <p className="text-xs mt-1">People are added automatically from connected systems</p>
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Name</TableHead>
                        <TableHead>Email</TableHead>
                        <TableHead>Integrations</TableHead>
                        <TableHead>Added</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredPersons.map((person) => (
                        <TableRow key={person.id}>
                          <TableCell className="font-medium">
                            {person.name || 'Unknown'}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {person.email}
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-1">
                              {person.slackId && (
                                <Badge variant="secondary" className="text-[9px] px-1 py-0">Slack</Badge>
                              )}
                              {person.googleId && (
                                <Badge variant="secondary" className="text-[9px] px-1 py-0">Google</Badge>
                              )}
                              {person.msGraphId && (
                                <Badge variant="secondary" className="text-[9px] px-1 py-0">Microsoft</Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {new Date(person.createdAt).toLocaleDateString()}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="documents">
            <Card className="border border-border/80 shadow-sm rounded-xl">
              <CardHeader className="py-4 px-5">
                <CardTitle className="text-base font-medium">Documents</CardTitle>
                <CardDescription className="text-xs">
                  Documents and files tracked in the graph
                </CardDescription>
              </CardHeader>
              <CardContent className="px-5 pb-5">
                <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                  <FileText className="h-10 w-10 mb-3 opacity-40" />
                  <p className="text-sm">No documents tracked yet</p>
                  <p className="text-xs mt-1">Documents are added when indexed through connectors</p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="teams">
            <Card className="border border-border/80 shadow-sm rounded-xl">
              <CardHeader className="py-4 px-5">
                <CardTitle className="text-base font-medium">Teams</CardTitle>
                <CardDescription className="text-xs">
                  Teams and groups in your organization
                </CardDescription>
              </CardHeader>
              <CardContent className="px-5 pb-5">
                <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                  <Building2 className="h-10 w-10 mb-3 opacity-40" />
                  <p className="text-sm">No teams configured</p>
                  <p className="text-xs mt-1">Teams are synced from Slack channels or Microsoft Teams</p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="topics">
            <Card className="border border-border/80 shadow-sm rounded-xl">
              <CardHeader className="py-4 px-5">
                <CardTitle className="text-base font-medium">Topics</CardTitle>
                <CardDescription className="text-xs">
                  Knowledge topics and categories
                </CardDescription>
              </CardHeader>
              <CardContent className="px-5 pb-5">
                <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                  <Tag className="h-10 w-10 mb-3 opacity-40" />
                  <p className="text-sm">No topics defined</p>
                  <p className="text-xs mt-1">Topics can be created manually or extracted from content</p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
