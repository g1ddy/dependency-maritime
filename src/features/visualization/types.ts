import { type Node } from '@xyflow/react';
import { type HotspotCategory } from '@/schema/complexity-metrics';

export interface AppNodeData extends Record<string, unknown> {
  label: string;
  fullPath?: string;
  originalPath?: string;
  external?: boolean;
  highlighted?: boolean;
  dimmed?: boolean;

  // Phase 2: Metrics
  metrics?: {
    instability?: number;
    centrality?: number;
    cyclomaticComplexity?: number;
    loc?: number;
    compoundScore?: number;
    hotspotCategory?: HotspotCategory;
  };

  healthStatus?: 'healthy' | 'warning' | 'unhealthy';

  // Debug visualization for async processing
  debugColor?: string;
}

export interface GroupNodeData extends Record<string, unknown> {
  label: string;

  // Phase 2: Aggregated Metrics
  metrics?: {
    instability?: number;
    centrality?: number;
    cyclomaticComplexity?: number; // Sum
    loc?: number; // Sum
    compoundScore?: number; // Average
  };

  healthStatus?: 'healthy' | 'warning' | 'unhealthy';
}

export type CustomNode = Node & {
  positionAbsolute?: { x: number; y: number };
  data: AppNodeData | GroupNodeData;
};

interface ComplexityMetric {
  complexity: number;
  loc: number;
  instability?: number;
  fanIn?: number;
  fanOut?: number;
  scanned?: boolean;
  deadCodeFindings?: number;
  isDeadFile?: boolean;
  hotspotCategory?: HotspotCategory;
}

export type ComplexityMetricsMap = Record<string, ComplexityMetric>;

export type SimulationAction =
  | {
      type: 'move';
      nodeId: string;
      label: string;
      fromPath: string;
      toPath: string;
      prevParentId: string | undefined;
      prevPosition: { x: number; y: number };
    }
  | {
      type: 'add-edge';
      edgeId: string;
      sourceId: string;
      targetId: string;
      sourceLabel: string;
      targetLabel: string;
    }
  | {
      type: 'remove-edge';
      edgeId: string;
      sourceId: string;
      targetId: string;
      sourceLabel: string;
      targetLabel: string;
      edgeAttributes: Record<string, unknown>;
    }
  | {
      type: 'reconnect-edge';
      oldEdgeId: string;
      newEdgeId: string;
      oldSourceId: string;
      oldTargetId: string;
      newSourceId: string;
      newTargetId: string;
      summary: string;
      edgeAttributes: Record<string, unknown>;
    }
  | {
      type: 'split-node';
      nodeId: string;
      label: string;
      parts: number;
      createdNodeIds: string[];
      prevSimulatedComplexity: number | undefined;
      prevSimulatedLoc: number | undefined;
      nextComplexity: number;
      nextLoc: number;
    }
  | {
      type: 'delete-node';
      nodeId: string;
      label: string;
      fullPath: string;
      nodeAttributes: Record<string, unknown>;
      reactFlowNode: Node;
      incidentEdges: Array<{
        source: string;
        target: string;
        attributes: Record<string, unknown>;
      }>;
    };
