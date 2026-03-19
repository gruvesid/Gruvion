"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import * as d3 from "d3";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  ZoomIn,
  ZoomOut,
  RefreshCw,
  Users,
  FileText,
  Building2,
  Tag,
  Link2,
} from "lucide-react";

export interface GraphNode {
  id: string;
  type: "person" | "document" | "team" | "topic";
  label: string;
  metadata?: Record<string, unknown>;
  x?: number;
  y?: number;
  fx?: number | null;
  fy?: number | null;
}

export interface GraphEdge {
  source: string | GraphNode;
  target: string | GraphNode;
  type: string;
  weight?: number;
}

export interface EnterpriseGraphProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  onNodeClick?: (node: GraphNode) => void;
  onEdgeClick?: (edge: GraphEdge) => void;
  width?: number;
  height?: number;
  className?: string;
}

const NODE_COLORS: Record<GraphNode["type"], string> = {
  person: "#3b82f6",
  document: "#10b981",
  team: "#f59e0b",
  topic: "#8b5cf6",
};

const NODE_ICONS: Record<GraphNode["type"], React.ElementType> = {
  person: Users,
  document: FileText,
  team: Building2,
  topic: Tag,
};

const NODE_RADIUS: Record<GraphNode["type"], number> = {
  person: 24,
  document: 20,
  team: 28,
  topic: 18,
};

export function EnterpriseGraph({
  nodes,
  edges,
  onNodeClick,
  onEdgeClick,
  width = 800,
  height = 600,
  className = "",
}: EnterpriseGraphProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [zoom, setZoom] = useState(1);
  const simulationRef = useRef<d3.Simulation<GraphNode, GraphEdge> | null>(null);

  const resetZoom = useCallback(() => {
    if (!svgRef.current) return;
    const svg = d3.select(svgRef.current);
    svg.transition().duration(750).call(
      d3.zoom<SVGSVGElement, unknown>().transform as any,
      d3.zoomIdentity
    );
    setZoom(1);
  }, []);

  const handleZoom = useCallback((factor: number) => {
    if (!svgRef.current) return;
    const svg = d3.select(svgRef.current);
    const currentTransform = d3.zoomTransform(svgRef.current);
    const newZoom = currentTransform.k * factor;
    if (newZoom >= 0.1 && newZoom <= 4) {
      svg.transition().duration(300).call(
        d3.zoom<SVGSVGElement, unknown>().scaleTo as any,
        newZoom
      );
      setZoom(newZoom);
    }
  }, []);

  useEffect(() => {
    if (!svgRef.current || !nodes.length) return;

    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();

    const g = svg.append("g").attr("class", "graph-container");

    const zoomBehavior = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.1, 4])
      .on("zoom", (event) => {
        g.attr("transform", event.transform);
        setZoom(event.transform.k);
      });

    svg.call(zoomBehavior);

    svg.append("defs").selectAll("marker")
      .data(["end"])
      .join("marker")
      .attr("id", "arrow")
      .attr("viewBox", "0 -5 10 10")
      .attr("refX", 25)
      .attr("refY", 0)
      .attr("markerWidth", 6)
      .attr("markerHeight", 6)
      .attr("orient", "auto")
      .append("path")
      .attr("fill", "#94a3b8")
      .attr("d", "M0,-5L10,0L0,5");

    const simulation = d3.forceSimulation<GraphNode>(nodes)
      .force("link", d3.forceLink<GraphNode, GraphEdge>(edges)
        .id(d => d.id)
        .distance(100)
        .strength(0.5))
      .force("charge", d3.forceManyBody().strength(-300))
      .force("center", d3.forceCenter(width / 2, height / 2))
      .force("collision", d3.forceCollide().radius(40));

    simulationRef.current = simulation;

    const link = g.append("g")
      .attr("class", "links")
      .selectAll("line")
      .data(edges)
      .join("line")
      .attr("stroke", "#94a3b8")
      .attr("stroke-opacity", 0.6)
      .attr("stroke-width", d => Math.sqrt(d.weight || 1) * 1.5)
      .attr("marker-end", "url(#arrow)")
      .style("cursor", "pointer")
      .on("click", (event, d) => {
        event.stopPropagation();
        onEdgeClick?.(d);
      });

    const linkLabels = g.append("g")
      .attr("class", "link-labels")
      .selectAll("text")
      .data(edges)
      .join("text")
      .attr("font-size", "10px")
      .attr("fill", "#64748b")
      .attr("text-anchor", "middle")
      .text(d => d.type);

    const node = g.append("g")
      .attr("class", "nodes")
      .selectAll("g")
      .data(nodes)
      .join("g")
      .style("cursor", "pointer")
      .call(d3.drag<SVGGElement, GraphNode>()
        .on("start", (event, d) => {
          if (!event.active) simulation.alphaTarget(0.3).restart();
          d.fx = d.x;
          d.fy = d.y;
        })
        .on("drag", (event, d) => {
          d.fx = event.x;
          d.fy = event.y;
        })
        .on("end", (event, d) => {
          if (!event.active) simulation.alphaTarget(0);
          d.fx = null;
          d.fy = null;
        }) as any);

    node.append("circle")
      .attr("r", d => NODE_RADIUS[d.type])
      .attr("fill", d => NODE_COLORS[d.type])
      .attr("stroke", "#fff")
      .attr("stroke-width", 2)
      .on("click", (event, d) => {
        event.stopPropagation();
        setSelectedNode(d);
        onNodeClick?.(d);
      })
      .on("mouseenter", function(event, d) {
        d3.select(this)
          .transition()
          .duration(200)
          .attr("r", NODE_RADIUS[d.type] * 1.2);
      })
      .on("mouseleave", function(event, d) {
        d3.select(this)
          .transition()
          .duration(200)
          .attr("r", NODE_RADIUS[d.type]);
      });

    node.append("text")
      .attr("dy", d => NODE_RADIUS[d.type] + 15)
      .attr("text-anchor", "middle")
      .attr("font-size", "12px")
      .attr("fill", "#334155")
      .text(d => d.label.length > 15 ? d.label.slice(0, 15) + "..." : d.label);

    node.append("title")
      .text(d => `${d.type}: ${d.label}`);

    simulation.on("tick", () => {
      link
        .attr("x1", d => (d.source as GraphNode).x!)
        .attr("y1", d => (d.source as GraphNode).y!)
        .attr("x2", d => (d.target as GraphNode).x!)
        .attr("y2", d => (d.target as GraphNode).y!);

      linkLabels
        .attr("x", d => ((d.source as GraphNode).x! + (d.target as GraphNode).x!) / 2)
        .attr("y", d => ((d.source as GraphNode).y! + (d.target as GraphNode).y!) / 2);

      node.attr("transform", d => `translate(${d.x},${d.y})`);
    });

    svg.on("click", () => setSelectedNode(null));

    return () => {
      simulation.stop();
    };
  }, [nodes, edges, width, height, onNodeClick, onEdgeClick]);

  const restartSimulation = useCallback(() => {
    if (simulationRef.current) {
      simulationRef.current.alpha(1).restart();
    }
  }, []);

  const nodeCounts = nodes.reduce((acc, node) => {
    acc[node.type] = (acc[node.type] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <Card className="absolute top-4 left-4 z-10 w-48">
        <CardHeader className="py-2 px-3">
          <CardTitle className="text-sm">Graph Legend</CardTitle>
        </CardHeader>
        <CardContent className="py-2 px-3 space-y-2">
          {(Object.keys(NODE_COLORS) as GraphNode["type"][]).map(type => {
            const Icon = NODE_ICONS[type];
            return (
              <div key={type} className="flex items-center gap-2">
                <div
                  className="w-4 h-4 rounded-full"
                  style={{ backgroundColor: NODE_COLORS[type] }}
                />
                <Icon className="w-3 h-3" />
                <span className="text-xs capitalize">{type}</span>
                <Badge variant="secondary" className="ml-auto text-xs">
                  {nodeCounts[type] || 0}
                </Badge>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <div className="absolute top-4 right-4 z-10 flex gap-2">
        <Button variant="outline" size="icon" onClick={() => handleZoom(1.2)}>
          <ZoomIn className="w-4 h-4" />
        </Button>
        <Button variant="outline" size="icon" onClick={() => handleZoom(0.8)}>
          <ZoomOut className="w-4 h-4" />
        </Button>
        <Button variant="outline" size="icon" onClick={resetZoom}>
          <RefreshCw className="w-4 h-4" />
        </Button>
      </div>

      <div className="absolute bottom-4 left-4 z-10 text-xs text-muted-foreground">
        Zoom: {(zoom * 100).toFixed(0)}%
      </div>

      {selectedNode && (
        <Card className="absolute bottom-4 right-4 z-10 w-64">
          <CardHeader className="py-2 px-3">
            <div className="flex items-center gap-2">
              {(() => {
                const Icon = NODE_ICONS[selectedNode.type];
                return <Icon className="w-4 h-4" />;
              })()}
              <CardTitle className="text-sm">{selectedNode.label}</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="py-2 px-3">
            <div className="space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Type:</span>
                <Badge
                  style={{ backgroundColor: NODE_COLORS[selectedNode.type] }}
                  className="text-white text-xs"
                >
                  {selectedNode.type}
                </Badge>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">ID:</span>
                <span className="font-mono">{selectedNode.id.slice(0, 8)}...</span>
              </div>
              {selectedNode.metadata && (
                <div className="mt-2 pt-2 border-t">
                  {Object.entries(selectedNode.metadata).slice(0, 3).map(([key, value]) => (
                    <div key={key} className="flex justify-between">
                      <span className="text-muted-foreground capitalize">{key}:</span>
                      <span className="truncate max-w-24">{String(value)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <svg
        ref={svgRef}
        width={width}
        height={height}
        className="bg-slate-50 rounded-lg border"
      />
    </div>
  );
}

export default EnterpriseGraph;
