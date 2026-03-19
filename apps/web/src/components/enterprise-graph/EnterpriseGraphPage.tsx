"use client";

import React, { useState, useEffect, useCallback } from "react";
import { EnterpriseGraph, GraphNode, GraphEdge } from "./EnterpriseGraph";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  RefreshCw,
  Search,
  Filter,
  Download,
  Loader2,
  Users,
  FileText,
  Building2,
  Tag,
} from "lucide-react";

interface GraphStats {
  totalNodes: number;
  totalEdges: number;
  persons: number;
  documents: number;
  teams: number;
  topics: number;
}

interface EnterpriseGraphPageProps {
  apiBaseUrl?: string;
  orgId?: string;
}

async function fetchGraphData(apiBaseUrl: string, orgId: string) {
  const [personsRes, teamsRes, topicsRes] = await Promise.all([
    fetch(`${apiBaseUrl}/v1/graph/persons?orgId=${orgId}`),
    fetch(`${apiBaseUrl}/v1/graph/teams?orgId=${orgId}`),
    fetch(`${apiBaseUrl}/v1/graph/topics?orgId=${orgId}`),
  ]);

  const persons = personsRes.ok ? await personsRes.json() : { persons: [] };
  const teams = teamsRes.ok ? await teamsRes.json() : { teams: [] };
  const topics = topicsRes.ok ? await topicsRes.json() : { topics: [] };

  return { persons: persons.persons || [], teams: teams.teams || [], topics: topics.topics || [] };
}

function generateSampleData(): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = [
    { id: "p1", type: "person", label: "John Smith", metadata: { email: "john@example.com", department: "Engineering" } },
    { id: "p2", type: "person", label: "Sarah Johnson", metadata: { email: "sarah@example.com", department: "Product" } },
    { id: "p3", type: "person", label: "Mike Chen", metadata: { email: "mike@example.com", department: "Engineering" } },
    { id: "p4", type: "person", label: "Emily Davis", metadata: { email: "emily@example.com", department: "Design" } },
    { id: "p5", type: "person", label: "Alex Wilson", metadata: { email: "alex@example.com", department: "Sales" } },
    { id: "d1", type: "document", label: "Q4 Strategy Doc", metadata: { source: "confluence", views: 150 } },
    { id: "d2", type: "document", label: "Product Roadmap", metadata: { source: "notion", views: 320 } },
    { id: "d3", type: "document", label: "API Documentation", metadata: { source: "github", views: 890 } },
    { id: "d4", type: "document", label: "Design System Guide", metadata: { source: "figma", views: 210 } },
    { id: "d5", type: "document", label: "Sales Playbook", metadata: { source: "gdrive", views: 75 } },
    { id: "t1", type: "team", label: "Engineering", metadata: { members: 12, projects: 5 } },
    { id: "t2", type: "team", label: "Product", metadata: { members: 6, projects: 3 } },
    { id: "t3", type: "team", label: "Design", metadata: { members: 4, projects: 2 } },
    { id: "t4", type: "team", label: "Sales", metadata: { members: 8, projects: 4 } },
    { id: "tp1", type: "topic", label: "Machine Learning", metadata: { relevance: 0.95 } },
    { id: "tp2", type: "topic", label: "API Design", metadata: { relevance: 0.88 } },
    { id: "tp3", type: "topic", label: "User Research", metadata: { relevance: 0.72 } },
    { id: "tp4", type: "topic", label: "Revenue Growth", metadata: { relevance: 0.81 } },
  ];

  const edges: GraphEdge[] = [
    { source: "p1", target: "t1", type: "member_of", weight: 1 },
    { source: "p2", target: "t2", type: "member_of", weight: 1 },
    { source: "p3", target: "t1", type: "member_of", weight: 1 },
    { source: "p4", target: "t3", type: "member_of", weight: 1 },
    { source: "p5", target: "t4", type: "member_of", weight: 1 },
    { source: "p1", target: "d1", type: "authored", weight: 2 },
    { source: "p2", target: "d2", type: "authored", weight: 2 },
    { source: "p3", target: "d3", type: "authored", weight: 2 },
    { source: "p4", target: "d4", type: "authored", weight: 2 },
    { source: "p5", target: "d5", type: "authored", weight: 2 },
    { source: "p1", target: "p3", type: "collaborates_with", weight: 3 },
    { source: "p2", target: "p4", type: "collaborates_with", weight: 2 },
    { source: "d1", target: "tp1", type: "about", weight: 1 },
    { source: "d2", target: "tp3", type: "about", weight: 1 },
    { source: "d3", target: "tp2", type: "about", weight: 1 },
    { source: "d5", target: "tp4", type: "about", weight: 1 },
    { source: "t1", target: "tp1", type: "focuses_on", weight: 2 },
    { source: "t1", target: "tp2", type: "focuses_on", weight: 2 },
    { source: "t2", target: "tp3", type: "focuses_on", weight: 2 },
    { source: "t4", target: "tp4", type: "focuses_on", weight: 2 },
    { source: "p1", target: "tp1", type: "expert_in", weight: 3 },
    { source: "p3", target: "tp2", type: "expert_in", weight: 3 },
    { source: "p2", target: "tp3", type: "expert_in", weight: 2 },
  ];

  return { nodes, edges };
}

export function EnterpriseGraphPage({
  apiBaseUrl = "/api",
  orgId = "org-1",
}: EnterpriseGraphPageProps) {
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedType, setSelectedType] = useState<string>("all");
  const [useSampleData, setUseSampleData] = useState(true);

  const loadGraphData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      if (useSampleData) {
        const { nodes: sampleNodes, edges: sampleEdges } = generateSampleData();
        setNodes(sampleNodes);
        setEdges(sampleEdges);
      } else {
        const data = await fetchGraphData(apiBaseUrl, orgId);

        const graphNodes: GraphNode[] = [
          ...data.persons.map((p: any) => ({
            id: p.id,
            type: "person" as const,
            label: p.name || p.email,
            metadata: p,
          })),
          ...data.teams.map((t: any) => ({
            id: t.id,
            type: "team" as const,
            label: t.name,
            metadata: t,
          })),
          ...data.topics.map((tp: any) => ({
            id: tp.id,
            type: "topic" as const,
            label: tp.name,
            metadata: tp,
          })),
        ];

        setNodes(graphNodes);
        setEdges([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load graph data");
      const { nodes: sampleNodes, edges: sampleEdges } = generateSampleData();
      setNodes(sampleNodes);
      setEdges(sampleEdges);
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl, orgId, useSampleData]);

  useEffect(() => {
    loadGraphData();
  }, [loadGraphData]);

  const filteredNodes = nodes.filter(node => {
    const matchesSearch = node.label.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = selectedType === "all" || node.type === selectedType;
    return matchesSearch && matchesType;
  });

  const filteredEdges = edges.filter(edge => {
    const sourceId = typeof edge.source === "string" ? edge.source : edge.source.id;
    const targetId = typeof edge.target === "string" ? edge.target : edge.target.id;
    return (
      filteredNodes.some(n => n.id === sourceId) &&
      filteredNodes.some(n => n.id === targetId)
    );
  });

  const stats: GraphStats = {
    totalNodes: filteredNodes.length,
    totalEdges: filteredEdges.length,
    persons: filteredNodes.filter(n => n.type === "person").length,
    documents: filteredNodes.filter(n => n.type === "document").length,
    teams: filteredNodes.filter(n => n.type === "team").length,
    topics: filteredNodes.filter(n => n.type === "topic").length,
  };

  const handleNodeClick = (node: GraphNode) => {
    console.log("Node clicked:", node);
  };

  const handleEdgeClick = (edge: GraphEdge) => {
    console.log("Edge clicked:", edge);
  };

  const exportGraph = () => {
    const data = { nodes: filteredNodes, edges: filteredEdges };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "enterprise-graph.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-background p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Enterprise Knowledge Graph</h1>
            <p className="text-muted-foreground mt-1">
              Visualize relationships between people, documents, teams, and topics
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setUseSampleData(!useSampleData)}>
              {useSampleData ? "Use Live Data" : "Use Sample Data"}
            </Button>
            <Button variant="outline" onClick={loadGraphData} disabled={loading}>
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              <span className="ml-2">Refresh</span>
            </Button>
            <Button variant="outline" onClick={exportGraph}>
              <Download className="w-4 h-4" />
              <span className="ml-2">Export</span>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-4">
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-100 rounded-lg">
                  <Users className="w-5 h-5 text-blue-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{stats.persons}</p>
                  <p className="text-xs text-muted-foreground">People</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-green-100 rounded-lg">
                  <FileText className="w-5 h-5 text-green-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{stats.documents}</p>
                  <p className="text-xs text-muted-foreground">Documents</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-amber-100 rounded-lg">
                  <Building2 className="w-5 h-5 text-amber-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{stats.teams}</p>
                  <p className="text-xs text-muted-foreground">Teams</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-purple-100 rounded-lg">
                  <Tag className="w-5 h-5 text-purple-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{stats.topics}</p>
                  <p className="text-xs text-muted-foreground">Topics</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Knowledge Graph</CardTitle>
                <CardDescription>
                  {stats.totalNodes} nodes, {stats.totalEdges} relationships
                </CardDescription>
              </div>
              <div className="flex gap-3">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    placeholder="Search nodes..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 w-64"
                  />
                </div>
                <Tabs value={selectedType} onValueChange={setSelectedType}>
                  <TabsList>
                    <TabsTrigger value="all">All</TabsTrigger>
                    <TabsTrigger value="person">People</TabsTrigger>
                    <TabsTrigger value="document">Docs</TabsTrigger>
                    <TabsTrigger value="team">Teams</TabsTrigger>
                    <TabsTrigger value="topic">Topics</TabsTrigger>
                  </TabsList>
                </Tabs>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {error && (
              <div className="mb-4 p-3 bg-amber-50 text-amber-800 rounded-lg text-sm">
                {error} - Showing sample data instead
              </div>
            )}
            {loading ? (
              <div className="h-[600px] flex items-center justify-center">
                <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
              </div>
            ) : filteredNodes.length === 0 ? (
              <div className="h-[600px] flex items-center justify-center text-muted-foreground">
                No nodes match your search criteria
              </div>
            ) : (
              <EnterpriseGraph
                nodes={filteredNodes}
                edges={filteredEdges}
                onNodeClick={handleNodeClick}
                onEdgeClick={handleEdgeClick}
                width={1100}
                height={600}
              />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default EnterpriseGraphPage;
