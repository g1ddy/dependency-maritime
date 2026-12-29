import Graph from 'graphology';
import pagerank from 'graphology-metrics/centrality/pagerank';
import {
  DEFAULT_ANALYSIS_THRESHOLDS,
  calculateInstability,
  calculateMaintainability,
  calculateNamespaceMetrics,
  calculateScore,
  classifyHotspot,
  type NamespaceEdgeModule,
  type NamespaceMetric,
  type ScoringFileMetric,
} from '@/lib/maintainability';
import { type DeadCodeReport } from '@/schema/dead-code';
import { type MaintainabilitySummary } from '@/schema/manifest';
import { type ComplexityMetricsMap, type GroupNodeData } from '../types';

const HEALTHY_THRESHOLD = 20;
const UNHEALTHY_THRESHOLD = 50;

export function getHealthStatus(score: number): 'healthy' | 'warning' | 'unhealthy' {
  if (score > UNHEALTHY_THRESHOLD) {
    return 'unhealthy';
  } else if (score >= HEALTHY_THRESHOLD) {
    return 'warning';
  }
  return 'healthy';
}

interface FolderAggregation {
  count: number;
  totalInstability: number;
  totalCentrality: number;
  totalComplexity: number;
  totalLoc: number;
  totalCompoundScore: number;
}

export interface GraphAnalysisSummary {
  folderMetrics: Record<string, GroupNodeData['metrics']>;
  maintainability: MaintainabilitySummary;
  namespaces: NamespaceMetric[];
}

function isLocalSourceFile(fullPath: string, isExternal: boolean): boolean {
  if (isExternal || !fullPath) return false;
  if (fullPath.startsWith('node_modules/') || fullPath.startsWith('node:')) return false;
  const lower = fullPath.toLowerCase();
  if (!lower.endsWith('.ts') && !lower.endsWith('.tsx')) return false;
  if (lower.endsWith('.d.ts')) return false;
  if (lower.includes('.test.') || lower.includes('.spec.')) return false;
  return true;
}

export function calculateGraphAnalysis(
  graph: Graph,
  complexityMetrics?: ComplexityMetricsMap | null,
  deadCodeReport?: DeadCodeReport | null
): GraphAnalysisSummary {
  const centralities = pagerank(graph);
  const folderAggregations = new Map<string, FolderAggregation>();

  const getFolderEntry = (folderPath: string): FolderAggregation => {
    if (!folderAggregations.has(folderPath)) {
      folderAggregations.set(folderPath, {
        count: 0,
        totalInstability: 0,
        totalCentrality: 0,
        totalComplexity: 0,
        totalLoc: 0,
        totalCompoundScore: 0
      });
    }
    return folderAggregations.get(folderPath)!;
  };

  const accumulateMetrics = (target: FolderAggregation, source: Partial<FolderAggregation>) => {
    target.count += source.count || 0;
    target.totalInstability += source.totalInstability || 0;
    target.totalCentrality += source.totalCentrality || 0;
    target.totalComplexity += source.totalComplexity || 0;
    target.totalLoc += source.totalLoc || 0;
    target.totalCompoundScore += source.totalCompoundScore || 0;
  };

  const scoringFiles: Array<{ nodeId: string; metric: ScoringFileMetric }> = [];
  const namespaceModules: NamespaceEdgeModule[] = [];
  const deadCodeCounts = deadCodeReport?.analyzer.status === 'measured'
    ? deadCodeReport.perFileCounts
    : undefined;

  graph.forEachNode((nodeId) => {
    const fanOut = graph.outDegree(nodeId);
    const fanIn = graph.inDegree(nodeId);
    const instability = calculateInstability(fanIn, fanOut);

    const fullPath = (graph.getNodeAttribute(nodeId, 'fullPath') as string) || '';
    const originalPath = (graph.getNodeAttribute(nodeId, 'originalPath') as string) || fullPath;
    const isExternal = Boolean(graph.getNodeAttribute(nodeId, 'external'));
    const simulatedComplexity = graph.getNodeAttribute(nodeId, 'simulatedComplexity') as number | undefined;
    const simulatedLoc = graph.getNodeAttribute(nodeId, 'simulatedLoc') as number | undefined;

    const lookupEntry = complexityMetrics?.[originalPath] ?? complexityMetrics?.[fullPath];

    let cyclomaticComplexity: number | undefined;
    let loc: number | undefined;
    let scanned = false;

    if (simulatedComplexity !== undefined || simulatedLoc !== undefined) {
      cyclomaticComplexity = simulatedComplexity ?? lookupEntry?.complexity ?? 0;
      loc = simulatedLoc ?? lookupEntry?.loc ?? 0;
      scanned = true;
    } else if (lookupEntry) {
      cyclomaticComplexity = lookupEntry.complexity || 0;
      loc = lookupEntry.loc || 0;
      scanned = lookupEntry.scanned ?? true;
    }

    const effectiveLoc = loc || 0;
    const effectiveComplexity = cyclomaticComplexity || 0;
    const rawScore = calculateScore(effectiveLoc, effectiveComplexity, fanOut, instability);
    const compoundScore = Math.round(rawScore * 10) / 10;
    const healthStatus = getHealthStatus(compoundScore);
    const centrality = centralities[nodeId] || 0;

    const metrics = {
      instability: Math.round(instability * 100) / 100,
      centrality: Math.round(centrality * 10000) / 10000,
      cyclomaticComplexity,
      loc,
      compoundScore
    };

    graph.mergeNodeAttributes(nodeId, {
      metrics,
      healthStatus
    });

    if (fullPath && !isExternal && !fullPath.startsWith('node_modules/') && !fullPath.startsWith('node:')) {
      const deps: Array<{ resolved: string }> = [];
      graph.forEachOutNeighbor(nodeId, (targetId) => {
        const targetPath = (graph.getNodeAttribute(targetId, 'fullPath') as string) || '';
        if (targetPath) {
          deps.push({ resolved: targetPath });
        }
      });
      namespaceModules.push({ source: fullPath, dependencies: deps });
    }

    if (isLocalSourceFile(fullPath, isExternal)) {
      const dcEntry = deadCodeCounts?.[originalPath] ?? deadCodeCounts?.[fullPath];
      const deadCodeFindings = dcEntry
        ? (dcEntry.unusedFile ? 1 : 0) + dcEntry.unusedExports + dcEntry.unusedTypes
        : lookupEntry?.deadCodeFindings;
      const isDeadFile = dcEntry ? dcEntry.unusedFile : lookupEntry?.isDeadFile;

      scoringFiles.push({
        nodeId,
        metric: {
          file: originalPath || fullPath,
          loc: effectiveLoc,
          complexity: effectiveComplexity,
          fanIn,
          fanOut,
          instability: metrics.instability,
          score: compoundScore,
          scanned,
          centrality: metrics.centrality,
          ...(isDeadFile !== undefined ? { isDeadFile } : {}),
          ...(deadCodeFindings !== undefined ? { deadCodeFindings } : {}),
        },
      });
    }

    if (!fullPath) return;

    const normalizedPath = fullPath.endsWith('/') ? fullPath.slice(0, -1) : fullPath;
    const lastSlash = normalizedPath.lastIndexOf('/');
    const parentPath = lastSlash !== -1 ? normalizedPath.substring(0, lastSlash) : '';

    if (parentPath) {
      const agg = getFolderEntry(parentPath);
      accumulateMetrics(agg, {
        count: 1,
        totalInstability: instability,
        totalCentrality: centrality,
        totalComplexity: effectiveComplexity,
        totalLoc: effectiveLoc,
        totalCompoundScore: compoundScore
      });
    }
  });

  // Classify hotspots and compute repo-level maintainability using shared domain math
  const sortedCentralities = scoringFiles
    .map(item => item.metric.centrality ?? 0)
    .sort((a, b) => a - b);
  const medianCentrality = sortedCentralities.length > 0
    ? sortedCentralities[Math.floor(sortedCentralities.length / 2)]
    : 0;

  for (const item of scoringFiles) {
    const category = classifyHotspot(item.metric, DEFAULT_ANALYSIS_THRESHOLDS, medianCentrality);
    item.metric.hotspotCategory = category;
    const existingMetrics = (graph.getNodeAttribute(item.nodeId, 'metrics') as Record<string, unknown>) || {};
    graph.setNodeAttribute(item.nodeId, 'metrics', {
      ...existingMetrics,
      hotspotCategory: category,
    });
  }

  const maintainability = calculateMaintainability(
    scoringFiles.map(item => item.metric),
    DEFAULT_ANALYSIS_THRESHOLDS,
    deadCodeReport ? { deadCodeReport } : {}
  );
  const namespaces = calculateNamespaceMetrics(namespaceModules);

  // Propagate folder aggregations up the directory tree
  const snapshot = new Map<string, FolderAggregation>();
  for (const [folderPath, agg] of folderAggregations) {
    snapshot.set(folderPath, { ...agg });
  }

  for (const [folderPath, metrics] of snapshot) {
    let currentPath = folderPath;
    while (true) {
      const lastSlash = currentPath.lastIndexOf('/');
      if (lastSlash === -1) break;

      const parentPath = currentPath.substring(0, lastSlash);
      if (!parentPath) break;

      const parentAgg = getFolderEntry(parentPath);
      accumulateMetrics(parentAgg, metrics);

      currentPath = parentPath;
    }
  }

  const folderMetrics: Record<string, GroupNodeData['metrics']> = {};
  folderAggregations.forEach((agg, folderPath) => {
    if (agg.count === 0) return;
    folderMetrics[folderPath] = {
      instability: Math.round((agg.totalInstability / agg.count) * 100) / 100,
      centrality: Math.round((agg.totalCentrality / agg.count) * 10000) / 10000,
      cyclomaticComplexity: agg.totalComplexity,
      loc: agg.totalLoc,
      compoundScore: Math.round((agg.totalCompoundScore / agg.count) * 10) / 10
    };
  });

  return { folderMetrics, maintainability, namespaces };
}

/**
 * Calculates graph metrics for Phase 2: The Inspector.
 * Returns a map of aggregated metrics for folder nodes.
 */
export function calculateGraphMetrics(
  graph: Graph,
  complexityMetrics?: ComplexityMetricsMap | null
): Record<string, GroupNodeData['metrics']> {
  return calculateGraphAnalysis(graph, complexityMetrics).folderMetrics;
}
