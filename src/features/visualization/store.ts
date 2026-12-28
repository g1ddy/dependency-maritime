import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import {
  type Node,
  type Edge,
  type Connection,
  type OnNodesChange,
  type OnEdgesChange,
  type NodeChange,
  type EdgeChange,
  applyNodeChanges,
  applyEdgeChanges
} from '@xyflow/react';
import Graph from 'graphology';
import { type MaritimeCruiseResult } from '../../schema/dependency-cruiser';
import { type DeadCodeReport } from '../../schema/dead-code';
import { type MaintainabilitySummary } from '../../schema/manifest';
import { type NamespaceMetric } from '@/lib/maintainability';
import { createGraphFromCruiseResult, transformToReactFlow } from './logic/transformer';
import { FOLDER_DESCENDANTS_CACHE_KEY, createNodesById } from './logic/graph-utils';
import { applyElkLayout } from './logic/layout-elk';
import { type LayoutOptions } from './logic/layout';
import { type ModuleCategory } from './logic/filters';
import { calculateGraphAnalysis, getHealthStatus } from './logic/metrics';
import { ensureParentBeforeChildOrder, formatSimulationEdgeId } from './logic/simulation';
import { generateUUID } from './logic/uuid';
import { type AppNodeData, type ComplexityMetricsMap, type SimulationAction } from './types';
import LayoutWorker from './logic/layout.worker?worker';
import { type LayoutWorkerResponse } from './logic/layout.worker';

const HIGHLIGHTED_EDGE_STYLE = { stroke: '#60a5fa', strokeWidth: 2, opacity: 1 };
const DIMMED_EDGE_STYLE = { stroke: '#334155', strokeWidth: 1, opacity: 0.2 };
const HIGHLIGHTED_EDGE_Z_INDEX = 10;
const DIMMED_EDGE_Z_INDEX = 0;

export type ViewMode = 'standard' | 'instability';
export type NodeSizeMode = 'uniform' | 'centrality';
export type LayoutEngine = 'dagre' | 'elk';

const getDefaultLayoutEngine = (): LayoutEngine => {
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(max-width: 768px)').matches ? 'elk' : 'dagre';
  }
  return 'dagre';
};

interface GraphState {
  // React Flow State
  nodes: Node[];
  edges: Edge[];
  nodesById: Map<string, Node>;
  selectedNodeId: string | null;

  // Graphology Instance (Headless Graph)
  // We mark it as potentially undefined until loaded
  graph: Graph | null;
  originalGraph: Graph | null;

  // Metadata
  hasUnsavedChanges: boolean;
  loading: boolean;
  isCalculatingMetrics: boolean;
  metricsVersion: number;
  hideTypeDefinitions: boolean;
  layoutDirection: 'TB' | 'LR';
  activeFilters: ModuleCategory[];
  isInspectorOpen: boolean;
  rawComplexityMetrics: ComplexityMetricsMap | null;
  rawDeadCodeReport: DeadCodeReport | null;
  viewMode: ViewMode;
  nodeSize: NodeSizeMode;
  layoutEngine: LayoutEngine;
  userSelectedLayoutEngine: LayoutEngine | null;
  isolateModule: boolean;

  // Refactoring Simulation State
  isSimulationMode: boolean;
  baselineMaintainability: MaintainabilitySummary | null;
  currentMaintainability: MaintainabilitySummary | null;
  namespaces: NamespaceMetric[];
  simulationLog: SimulationAction[];

  // Actions
  setInspectorOpen: (isOpen: boolean) => void;
  setSimulationMode: (enabled: boolean) => void;
  setGraphData: (
    data: MaritimeCruiseResult,
    complexityMetrics?: ComplexityMetricsMap,
    deadCodeReport?: DeadCodeReport
  ) => void;
  calculateMetrics: (version?: number) => void;
  layoutGraph: (direction?: 'TB' | 'LR') => Promise<void>;
  setLayoutEngine: (engine: LayoutEngine) => void;
  selectNode: (nodeId: string | null, shouldOpenInspector?: boolean) => void;
  toggleTypeDefinitions: () => void;
  toggleIsolateModule: () => void;
  setFilter: (filter: ModuleCategory | 'all') => void;
  setViewMode: (mode: ViewMode) => void;
  setNodeSize: (mode: NodeSizeMode) => void;
  reset: () => void;
  resetSimulation: () => void;
  reparentNode: (nodeId: string, newParentId: string | undefined, newPosition: { x: number; y: number }) => void;
  connectEdge: (sourceId: string, targetId: string) => void;
  removeEdge: (edgeId: string) => void;
  reconnectEdge: (oldEdge: Edge, newConnection: Connection) => void;
  simulateSplitNode: (nodeId: string, parts: number, targetComplexity: number, targetLoc: number) => void;
  simulateDeleteNode: (nodeId: string) => void;
  undoLastSimulation: () => void;

  // React Flow Handlers
  onNodesChange: OnNodesChange;
  onEdgesChange: OnEdgesChange;
}

// In-memory fallback storage
const memoryStorage = new Map<string, string>();

const robustStorage = {
  getItem: (name: string): string | null => {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      try {
        return localStorage.getItem(name);
      } catch (error) {
        // Fallback if access is denied or fails
        console.warn('Failed to get item from localStorage, falling back to memory storage:', error);
      }
    }
    return memoryStorage.get(name) || null;
  },
  setItem: (name: string, value: string): void => {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      try {
        localStorage.setItem(name, value);
        return;
      } catch (error) {
        // Fallback
        console.warn('Failed to set item in localStorage, falling back to memory storage:', error);
      }
    }
    memoryStorage.set(name, value);
  },
  removeItem: (name: string): void => {
    if (typeof localStorage !== 'undefined' && typeof localStorage.removeItem === 'function') {
      try {
        localStorage.removeItem(name);
        return;
      } catch (error) {
        // Fallback
        console.warn('Failed to remove item from localStorage, falling back to memory storage:', error);
      }
    }
    memoryStorage.delete(name);
  },
};

// --- Worker Management ---
let currentWorker: Worker | null = null;
let currentReject: ((reason?: Error) => void) | null = null;
let isWorkerBusy = false;

function getWorker() {
  if (!currentWorker) {
    currentWorker = new LayoutWorker();
  }
  return currentWorker;
}

function terminateWorker() {
  if (currentReject) {
    currentReject(new Error('Layout cancelled'));
    currentReject = null;
  }
  if (currentWorker) {
    currentWorker.terminate();
    currentWorker = null;
  }
  isWorkerBusy = false;
}

const runDagreLayout = (nodes: Node[], edges: Edge[], options: LayoutOptions) => {
  // If the worker is busy, we must terminate it to prioritize the new request.
  // JS Workers process messages sequentially, so a new message would wait for the old one.
  if (isWorkerBusy) {
    terminateWorker();
  }

  const worker = getWorker();
  isWorkerBusy = true;

  return new Promise<{ nodes: Node[], edges: Edge[] }>((resolve, reject) => {
      currentReject = reject;

      // Safety timeout to prevent infinite hanging
      const timeoutId = setTimeout(() => {
        if (currentReject === reject) {
          console.warn('Worker layout timed out, falling back to original nodes');
          terminateWorker(); // Kill the stuck worker
          // Fallback: resolve with original nodes to unblock UI
          resolve({ nodes, edges });
        }
      }, 60000);

      // One-time listener
      worker.onmessage = (event: MessageEvent<LayoutWorkerResponse>) => {
          // Only resolve if this matches the current request (though worker is single-threaded)
          if (currentReject === reject) {
            clearTimeout(timeoutId);
            currentReject = null;
            isWorkerBusy = false;
            resolve(event.data);
          }
      };
      worker.onerror = (err) => {
        if (currentReject === reject) {
          clearTimeout(timeoutId);
          isWorkerBusy = false;
          currentReject = null;
          reject(new Error(err.message || 'Worker layout failed'));
        }
      };
      worker.postMessage({ nodes, edges, options });
  });
};


export const useGraphStore = create<GraphState>()(
  persist(
    (set, get) => {
      // Helper to compute unlayouted graph state
      const computeGraphState = (graph: Graph) => {
        const { hideTypeDefinitions, activeFilters, isolateModule } = get();

        // Transform to React Flow
        const { nodes, edges, finalNodeIds } = transformToReactFlow(graph, { hideTypeDefinitions, activeFilters, isolateModule });

        return {
          state: {
            nodes,
            edges,
            selectedNodeId: null,
            loading: true, // Always loading until layout finishes
            hasUnsavedChanges: false
          },
          finalNodeIds
        };
      };

      return {
        nodes: [],
        edges: [],
        nodesById: new Map(),
        selectedNodeId: null,
        graph: null,
        originalGraph: null,
        hasUnsavedChanges: false,
        loading: false,
        isCalculatingMetrics: false,
        metricsVersion: 0,
        hideTypeDefinitions: true,
        layoutDirection: 'TB',
        activeFilters: [],
        isInspectorOpen: false,
        rawComplexityMetrics: null,
        rawDeadCodeReport: null,
        viewMode: 'standard',
        nodeSize: 'uniform',
        layoutEngine: getDefaultLayoutEngine(),
        userSelectedLayoutEngine: null,
        isolateModule: false,
        isSimulationMode: false,
        baselineMaintainability: null,
        currentMaintainability: null,
        namespaces: [],
        simulationLog: [],

        setInspectorOpen: (isOpen: boolean) => {
          set({ isInspectorOpen: isOpen });
        },

        setSimulationMode: (enabled: boolean) => {
          set({ isSimulationMode: enabled });
        },

        setViewMode: (mode: ViewMode) => {
          set({ viewMode: mode });
        },

        setNodeSize: (mode: NodeSizeMode) => {
          set({ nodeSize: mode });
        },

        setLayoutEngine: (engine: LayoutEngine) => {
          set({ layoutEngine: engine, userSelectedLayoutEngine: engine });
          // Trigger re-layout
          void get().layoutGraph();
        },

        setGraphData: (
          data: MaritimeCruiseResult,
          complexityMetrics?: ComplexityMetricsMap,
          deadCodeReport?: DeadCodeReport
        ) => {
          set((state) => ({
            loading: true,
            metricsVersion: state.metricsVersion + 1,
            rawComplexityMetrics: complexityMetrics || null,
            rawDeadCodeReport: deadCodeReport || null,
            baselineMaintainability: null,
            currentMaintainability: null,
            namespaces: [],
            simulationLog: [],
          }));

          const newVersion = get().metricsVersion;

          // 1. Transform to Graphology
          const graph = createGraphFromCruiseResult(data);
          const originalGraph = graph.copy();

          // 2. Compute initial state (Unlayouted)
          const { state: computedState } = computeGraphState(graph);

          set({
            ...computedState,
            nodesById: createNodesById(computedState.nodes),
            graph,
            originalGraph,
          });

          // 3. Trigger Layout (Async)
          void get().layoutGraph().then(() => {
             // 4. Trigger Metrics only after layout/graph is set
             get().calculateMetrics(newVersion);
          });
        },

        calculateMetrics: (version?: number) => {
          const targetVersion = version ?? get().metricsVersion;
          const { graph, rawComplexityMetrics, rawDeadCodeReport } = get();
          if (!graph) return;

          if (get().metricsVersion !== targetVersion) return;

          set({ isCalculatingMetrics: true });

          try {
            const { folderMetrics, maintainability, namespaces } = calculateGraphAnalysis(
              graph,
              rawComplexityMetrics,
              rawDeadCodeReport
            );

            if (get().metricsVersion !== targetVersion) return;

            const currentNodes = get().nodes;
            const updatedNodes = currentNodes.map((node) => {
              if (graph.hasNode(node.id)) {
                const attributes = graph.getNodeAttributes(node.id) as Partial<AppNodeData>;
                return {
                  ...node,
                  data: {
                    ...node.data,
                    metrics: attributes.metrics,
                    healthStatus: attributes.healthStatus,
                    debugColor: attributes.debugColor
                  }
                };
              } else if (node.type === 'groupNode' && folderMetrics[node.id]) {
                const metrics = folderMetrics[node.id];
                const healthStatus = metrics?.compoundScore !== undefined
                  ? getHealthStatus(metrics.compoundScore)
                  : 'healthy';

                return {
                  ...node,
                  data: {
                    ...node.data,
                    metrics,
                    healthStatus
                  }
                };
              }
              return node;
            });

            const existingBaseline = get().baselineMaintainability;
            set({
              nodes: updatedNodes,
              nodesById: createNodesById(updatedNodes),
              baselineMaintainability: existingBaseline ?? maintainability,
              currentMaintainability: maintainability,
              namespaces,
            });

          } catch (error) {
            console.error("Failed to calculate metrics:", error);
          } finally {
            if (get().metricsVersion === targetVersion) {
              set({ isCalculatingMetrics: false });
            }
          }
        },

        toggleTypeDefinitions: () => {
          const { graph, hideTypeDefinitions, selectedNodeId } = get();
          if (!graph) return;

          const newValue = !hideTypeDefinitions;

          // Update filter setting immediately
          set({ hideTypeDefinitions: newValue });

          // Re-transform (Unlayouted)
          const { state, finalNodeIds } = computeGraphState(graph);
          set({
            ...state,
            nodesById: createNodesById(state.nodes)
          });

          // Trigger Layout
          void get().layoutGraph().then(() => {
              if (selectedNodeId && finalNodeIds.has(selectedNodeId)) {
                get().selectNode(selectedNodeId);
              }
          });
        },

        toggleIsolateModule: () => {
          const { graph, isolateModule, hideTypeDefinitions, activeFilters, selectedNodeId } = get();
          if (!graph) return;

          const newValue = !isolateModule;

          // Re-transform
          const { nodes, edges, finalNodeIds } = transformToReactFlow(graph, {
            hideTypeDefinitions,
            activeFilters,
            isolateModule: newValue
          });

          set({
            isolateModule: newValue,
            nodes,
            edges,
            nodesById: createNodesById(nodes),
            selectedNodeId: null,
            loading: true,
          });

          void get().layoutGraph().then(() => {
            if (selectedNodeId && finalNodeIds.has(selectedNodeId)) {
              get().selectNode(selectedNodeId);
            }
          });
        },

        setFilter: (filter: ModuleCategory | 'all') => {
          const { graph, activeFilters } = get();
          if (!graph) return;

          let newFilters: ModuleCategory[];

          if (filter === 'all') {
            newFilters = [];
          } else {
            if (activeFilters.includes(filter)) {
              newFilters = activeFilters.filter((f) => f !== filter);
            } else {
              newFilters = [...activeFilters, filter];
            }
          }

          set({ activeFilters: newFilters, selectedNodeId: null });

          const { state } = computeGraphState(graph);
          set({
            ...state,
            nodesById: createNodesById(state.nodes)
          });

          void get().layoutGraph();
        },

        layoutGraph: async (direction) => {
          const { nodes, edges, layoutEngine, layoutDirection } = get();
          const targetDirection = direction ?? layoutDirection;

          set({ loading: true });

          try {
            let result: { nodes: Node[]; edges: Edge[] };

            if (layoutEngine === 'elk') {
                result = await applyElkLayout(nodes, edges, { direction: targetDirection });
            } else {
                result = await runDagreLayout(nodes, edges, { direction: targetDirection });
            }

            set({
              nodes: result.nodes,
              edges: result.edges,
              nodesById: createNodesById(result.nodes),
              layoutDirection: targetDirection,
              loading: false
            });
          } catch (error) {
            if (error instanceof Error && error.message === 'Layout cancelled') {
              // Ignore cancellation, likely superseded by new layout request
              return;
            }
            console.error("Layout failed:", error);
            set({ loading: false });
          }
        },

        selectNode: (nodeId: string | null, shouldOpenInspector = true) => {
          const { graph, nodes, edges, isInspectorOpen } = get();
          if (!graph) return;

          if (!nodeId) {
            set({
              selectedNodeId: null,
              isInspectorOpen: false,
              nodes: nodes.map((n) => ({
                ...n,
                data: { ...n.data, highlighted: false, dimmed: false },
              })),
              edges: edges.map((e) => ({
                ...e,
                style: undefined,
                animated: false,
                zIndex: 0,
              })),
            });
            return;
          }

          // ⚡ Bolt: Optimized BFS traversal by accumulating results into a single shared Set.
          // The `visited` set is kept strictly scoped within the `bfs` function to ensure
          // accurate traversal (avoiding early termination in cyclic graphs), while the
          // `result` accumulator prevents the need to allocate and spread multiple Sets.
          const relevantNodes = new Set<string>([nodeId]);

          const bfs = (start: string, direction: 'in' | 'out', result: Set<string>) => {
            if (!graph.hasNode(start)) return;

            const queue = [start];
            const visited = new Set<string>([start]);
            let head = 0;
            while (head < queue.length) {
              const curr = queue[head++];
              if (!curr) continue;

              const neighbors = direction === 'in' ? graph.inNeighbors(curr) : graph.outNeighbors(curr);
              for (const neighbor of neighbors) {
                if (!visited.has(neighbor)) {
                  visited.add(neighbor);
                  result.add(neighbor);
                  queue.push(neighbor);
                }
              }
            }
          };

          bfs(nodeId, 'in', relevantNodes);
          bfs(nodeId, 'out', relevantNodes);

          const updatedNodes = nodes.map((n) => {
              const isHighlighted = relevantNodes.has(n.id);
              const isDimmed = !isHighlighted;

              // Optimization: Return existing object if state matches
              // This prevents unnecessary re-renders in React Flow
              if (n.data.highlighted === isHighlighted && n.data.dimmed === isDimmed) {
                return n;
              }

              return {
                ...n,
                data: {
                  ...n.data,
                  highlighted: isHighlighted,
                  dimmed: isDimmed,
                },
              };
          });

          set({
            selectedNodeId: nodeId,
            isInspectorOpen: shouldOpenInspector || isInspectorOpen,
            nodes: updatedNodes,
            nodesById: createNodesById(updatedNodes),
            edges: edges.map((e) => {
              const isSourceRelevant = relevantNodes.has(e.source);
              const isTargetRelevant = relevantNodes.has(e.target);
              const isHighlighted = isSourceRelevant && isTargetRelevant;
              const targetStyle = isHighlighted ? HIGHLIGHTED_EDGE_STYLE : DIMMED_EDGE_STYLE;
              const targetZIndex = isHighlighted ? HIGHLIGHTED_EDGE_Z_INDEX : DIMMED_EDGE_Z_INDEX;

              // Optimization: Return existing object if state matches
              if (
                e.animated === isHighlighted &&
                e.style === targetStyle &&
                e.zIndex === targetZIndex
              ) {
                return e;
              }

              return {
                ...e,
                animated: isHighlighted,
                style: targetStyle,
                zIndex: targetZIndex,
              };
            }),
          });
        },

        reparentNode: (nodeId, newParentId, newPosition) => {
          const { nodes, graph, nodesById, simulationLog } = get();

          const targetNode = nodesById.get(nodeId);
          if (!targetNode) return;

          const label = (targetNode.data.label as string) || '';
          const prevFullPath = ((targetNode.data as AppNodeData).fullPath || label);
          const cleanParentId = newParentId?.replace(/\/$/, '');
          const newFullPath = cleanParentId ? `${cleanParentId}/${label}` : label;

          if (graph && graph.hasNode(nodeId)) {
            graph.setNodeAttribute(nodeId, 'fullPath', newFullPath);
            graph.removeAttribute(FOLDER_DESCENDANTS_CACHE_KEY);
          }

          const mappedNodes = nodes.map((n) => {
            if (n.id === nodeId) {
              return {
                ...n,
                parentId: newParentId,
                position: newPosition,
                extent: undefined,
                data: {
                  ...n.data,
                  fullPath: newFullPath,
                },
              };
            }
            return n;
          });

          const orderedNodes = ensureParentBeforeChildOrder(mappedNodes);
          const moveAction: SimulationAction = {
            type: 'move',
            nodeId,
            label,
            fromPath: prevFullPath,
            toPath: newFullPath,
            prevParentId: targetNode.parentId,
            prevPosition: { ...targetNode.position },
          };

          set({
            hasUnsavedChanges: true,
            nodes: orderedNodes,
            nodesById: createNodesById(orderedNodes),
            simulationLog: [...simulationLog, moveAction],
          });

          get().calculateMetrics();
        },

        connectEdge: (sourceId, targetId) => {
          const { graph, edges, nodesById, simulationLog } = get();
          if (!graph || !sourceId || !targetId || sourceId === targetId) return;
          if (!graph.hasNode(sourceId) || !graph.hasNode(targetId)) return;
          if (graph.hasEdge(sourceId, targetId)) return;

          const edgeId = formatSimulationEdgeId(sourceId, targetId);
          graph.addEdge(sourceId, targetId, { simulated: true });

          const sourceLabel = (nodesById.get(sourceId)?.data.label as string) || sourceId;
          const targetLabel = (nodesById.get(targetId)?.data.label as string) || targetId;

          const newEdge: Edge = {
            id: edgeId,
            source: sourceId,
            target: targetId,
            type: 'default',
            animated: true,
            style: HIGHLIGHTED_EDGE_STYLE,
          };

          set({
            hasUnsavedChanges: true,
            edges: [...edges, newEdge],
            simulationLog: [
              ...simulationLog,
              { type: 'add-edge', edgeId, sourceId, targetId, sourceLabel, targetLabel },
            ],
          });

          get().calculateMetrics();
        },

        removeEdge: (edgeId) => {
          const { graph, edges, nodesById, simulationLog } = get();
          if (!graph) return;

          const targetEdge = edges.find((e) => e.id === edgeId);
          if (!targetEdge) return;

          let edgeAttributes: Record<string, unknown> = {};
          if (graph.hasEdge(targetEdge.source, targetEdge.target)) {
            edgeAttributes = { ...graph.getEdgeAttributes(targetEdge.source, targetEdge.target) };
            graph.dropEdge(targetEdge.source, targetEdge.target);
          }

          const sourceLabel = (nodesById.get(targetEdge.source)?.data.label as string) || targetEdge.source;
          const targetLabel = (nodesById.get(targetEdge.target)?.data.label as string) || targetEdge.target;

          set({
            hasUnsavedChanges: true,
            edges: edges.filter((e) => e.id !== edgeId),
            simulationLog: [
              ...simulationLog,
              {
                type: 'remove-edge',
                edgeId,
                sourceId: targetEdge.source,
                targetId: targetEdge.target,
                sourceLabel,
                targetLabel,
                edgeAttributes,
              },
            ],
          });

          get().calculateMetrics();
        },

        reconnectEdge: (oldEdge, newConnection) => {
          const { graph, edges, nodesById, simulationLog } = get();
          const newSource = newConnection.source;
          const newTarget = newConnection.target;
          if (!graph || !newSource || !newTarget || newSource === newTarget) return;
          if (!graph.hasNode(newSource) || !graph.hasNode(newTarget)) return;
          if (oldEdge.source === newSource && oldEdge.target === newTarget) return;
          if (graph.hasEdge(newSource, newTarget)) return;

          let edgeAttributes: Record<string, unknown> = {};
          if (graph.hasEdge(oldEdge.source, oldEdge.target)) {
            edgeAttributes = { ...graph.getEdgeAttributes(oldEdge.source, oldEdge.target) };
            graph.dropEdge(oldEdge.source, oldEdge.target);
          }
          graph.addEdge(newSource, newTarget, { ...edgeAttributes, simulated: true });

          const newEdgeId = formatSimulationEdgeId(newSource, newTarget);
          const oldSourceLabel = (nodesById.get(oldEdge.source)?.data.label as string) || oldEdge.source;
          const oldTargetLabel = (nodesById.get(oldEdge.target)?.data.label as string) || oldEdge.target;
          const newSourceLabel = (nodesById.get(newSource)?.data.label as string) || newSource;
          const newTargetLabel = (nodesById.get(newTarget)?.data.label as string) || newTarget;

          const updatedEdges = edges.map((e) =>
            e.id === oldEdge.id
              ? { ...e, id: newEdgeId, source: newSource, target: newTarget, animated: true }
              : e
          );

          set({
            hasUnsavedChanges: true,
            edges: updatedEdges,
            simulationLog: [
              ...simulationLog,
              {
                type: 'reconnect-edge',
                oldEdgeId: oldEdge.id,
                newEdgeId,
                oldSourceId: oldEdge.source,
                oldTargetId: oldEdge.target,
                newSourceId: newSource,
                newTargetId: newTarget,
                summary: `\`${oldSourceLabel} → ${oldTargetLabel}\` to \`${newSourceLabel} → ${newTargetLabel}\``,
                edgeAttributes,
              },
            ],
          });

          get().calculateMetrics();
        },

        simulateSplitNode: (nodeId, parts, targetComplexity, targetLoc) => {
          const { graph, nodes, nodesById, simulationLog } = get();
          if (!graph || !graph.hasNode(nodeId) || parts < 2) return;

          const existingNode = nodesById.get(nodeId);
          if (!existingNode || existingNode.type === 'groupNode') return;

          const prevSimulatedComplexity = graph.getNodeAttribute(nodeId, 'simulatedComplexity') as number | undefined;
          const prevSimulatedLoc = graph.getNodeAttribute(nodeId, 'simulatedLoc') as number | undefined;
          const fullPath = (graph.getNodeAttribute(nodeId, 'fullPath') as string) || '';
          const label = (existingNode.data.label as string) || nodeId;

          const clampedComplexity = Math.max(1, Math.round(targetComplexity));
          const clampedLoc = Math.max(10, Math.round(targetLoc));

          graph.setNodeAttribute(nodeId, 'simulatedComplexity', clampedComplexity);
          graph.setNodeAttribute(nodeId, 'simulatedLoc', clampedLoc);
          graph.removeAttribute(FOLDER_DESCENDANTS_CACHE_KEY);

          const extMatch = /\.[^.]+$/.exec(label);
          const ext = extMatch ? extMatch[0] : '.ts';
          const baseName = extMatch ? label.slice(0, -ext.length) : label;
          const dirPrefix = fullPath.includes('/') ? fullPath.slice(0, fullPath.lastIndexOf('/')) : '';

          const createdNodeIds: string[] = [];
          const addedNodes: Node[] = [];

          for (let i = 1; i < parts; i++) {
            const newId = generateUUID();
            const splitLabel = `${baseName}.part${i + 1}${ext}`;
            const splitPath = dirPrefix ? `${dirPrefix}/${splitLabel}` : splitLabel;

            graph.addNode(newId, {
              label: splitLabel,
              fullPath: splitPath,
              originalPath: splitPath,
              simulatedComplexity: clampedComplexity,
              simulatedLoc: clampedLoc,
            });
            createdNodeIds.push(newId);

            addedNodes.push({
              id: newId,
              type: 'appNode',
              parentId: existingNode.parentId,
              position: {
                x: existingNode.position.x + i * 40,
                y: existingNode.position.y + i * 50,
              },
              data: {
                label: splitLabel,
                fullPath: splitPath,
                originalPath: splitPath,
              },
            });
          }

          const nextNodes = ensureParentBeforeChildOrder([...nodes, ...addedNodes]);
          set({
            hasUnsavedChanges: true,
            nodes: nextNodes,
            nodesById: createNodesById(nextNodes),
            simulationLog: [
              ...simulationLog,
              {
                type: 'split-node',
                nodeId,
                label,
                parts,
                createdNodeIds,
                prevSimulatedComplexity,
                prevSimulatedLoc,
                nextComplexity: clampedComplexity,
                nextLoc: clampedLoc,
              },
            ],
          });

          get().calculateMetrics();
        },

        simulateDeleteNode: (nodeId) => {
          const { graph, nodes, edges, nodesById, selectedNodeId, simulationLog } = get();
          if (!graph || !graph.hasNode(nodeId)) return;

          const rfNode = nodesById.get(nodeId);
          if (!rfNode || rfNode.type === 'groupNode') return;

          const nodeAttributes = { ...graph.getNodeAttributes(nodeId) };
          const label = (rfNode.data.label as string) || nodeId;
          const fullPath = (nodeAttributes.fullPath as string) || label;

          const incidentEdges: Array<{ source: string; target: string; attributes: Record<string, unknown> }> = [];
          graph.forEachEdge(nodeId, (_edgeKey, attrs, source, target) => {
            incidentEdges.push({ source, target, attributes: { ...attrs } });
          });

          graph.dropNode(nodeId);
          graph.removeAttribute(FOLDER_DESCENDANTS_CACHE_KEY);

          const remainingNodes = nodes.filter((n) => n.id !== nodeId);
          const remainingEdges = edges.filter((e) => e.source !== nodeId && e.target !== nodeId);

          set({
            hasUnsavedChanges: true,
            nodes: remainingNodes,
            nodesById: createNodesById(remainingNodes),
            edges: remainingEdges,
            selectedNodeId: selectedNodeId === nodeId ? null : selectedNodeId,
            simulationLog: [
              ...simulationLog,
              {
                type: 'delete-node',
                nodeId,
                label,
                fullPath,
                nodeAttributes,
                reactFlowNode: rfNode,
                incidentEdges,
              },
            ],
          });

          get().calculateMetrics();
        },

        undoLastSimulation: () => {
          const { graph, nodes, edges, simulationLog } = get();
          if (!graph || simulationLog.length === 0) return;

          const last = simulationLog[simulationLog.length - 1];
          const remainingLog = simulationLog.slice(0, -1);
          let nextNodes = nodes;
          let nextEdges = edges;

          switch (last.type) {
            case 'move': {
              if (graph.hasNode(last.nodeId)) {
                graph.setNodeAttribute(last.nodeId, 'fullPath', last.fromPath);
                graph.removeAttribute(FOLDER_DESCENDANTS_CACHE_KEY);
              }
              nextNodes = ensureParentBeforeChildOrder(
                nodes.map((n) =>
                  n.id === last.nodeId
                    ? { ...n, parentId: last.prevParentId, position: last.prevPosition, data: { ...n.data, fullPath: last.fromPath } }
                    : n
                )
              );
              break;
            }
            case 'add-edge': {
              if (graph.hasEdge(last.sourceId, last.targetId)) {
                graph.dropEdge(last.sourceId, last.targetId);
              }
              nextEdges = edges.filter((e) => e.id !== last.edgeId);
              break;
            }
            case 'remove-edge': {
              if (graph.hasNode(last.sourceId) && graph.hasNode(last.targetId) && !graph.hasEdge(last.sourceId, last.targetId)) {
                graph.addEdge(last.sourceId, last.targetId, last.edgeAttributes);
              }
              nextEdges = [
                ...edges,
                { id: last.edgeId, source: last.sourceId, target: last.targetId, type: 'default' },
              ];
              break;
            }
            case 'reconnect-edge': {
              if (graph.hasEdge(last.newSourceId, last.newTargetId)) {
                graph.dropEdge(last.newSourceId, last.newTargetId);
              }
              if (graph.hasNode(last.oldSourceId) && graph.hasNode(last.oldTargetId) && !graph.hasEdge(last.oldSourceId, last.oldTargetId)) {
                graph.addEdge(last.oldSourceId, last.oldTargetId, last.edgeAttributes);
              }
              nextEdges = edges.map((e) =>
                e.id === last.newEdgeId
                  ? { ...e, id: last.oldEdgeId, source: last.oldSourceId, target: last.oldTargetId, animated: false }
                  : e
              );
              break;
            }
            case 'split-node': {
              if (graph.hasNode(last.nodeId)) {
                if (last.prevSimulatedComplexity === undefined) {
                  graph.removeNodeAttribute(last.nodeId, 'simulatedComplexity');
                } else {
                  graph.setNodeAttribute(last.nodeId, 'simulatedComplexity', last.prevSimulatedComplexity);
                }
                if (last.prevSimulatedLoc === undefined) {
                  graph.removeNodeAttribute(last.nodeId, 'simulatedLoc');
                } else {
                  graph.setNodeAttribute(last.nodeId, 'simulatedLoc', last.prevSimulatedLoc);
                }
              }
              const createdSet = new Set(last.createdNodeIds);
              for (const createdId of last.createdNodeIds) {
                if (graph.hasNode(createdId)) graph.dropNode(createdId);
              }
              graph.removeAttribute(FOLDER_DESCENDANTS_CACHE_KEY);
              nextNodes = nodes.filter((n) => !createdSet.has(n.id));
              break;
            }
            case 'delete-node': {
              const { hideTypeDefinitions } = get();
              if (!graph.hasNode(last.nodeId)) {
                graph.addNode(last.nodeId, last.nodeAttributes);
              }
              nextNodes = ensureParentBeforeChildOrder([...nodes, last.reactFlowNode]);
              const visibleNodeIds = new Set(nextNodes.map((n) => n.id));
              const restoredEdges: Edge[] = [];
              for (const inc of last.incidentEdges) {
                if (graph.hasNode(inc.source) && graph.hasNode(inc.target) && !graph.hasEdge(inc.source, inc.target)) {
                  graph.addEdge(inc.source, inc.target, inc.attributes);
                  const isHiddenTypeOnly =
                    hideTypeDefinitions &&
                    Array.isArray(inc.attributes.dependencyTypes) &&
                    inc.attributes.dependencyTypes.includes('type-only');
                  if (!isHiddenTypeOnly && visibleNodeIds.has(inc.source) && visibleNodeIds.has(inc.target)) {
                    restoredEdges.push({
                      id: formatSimulationEdgeId(inc.source, inc.target),
                      source: inc.source,
                      target: inc.target,
                      type: 'default',
                    });
                  }
                }
              }
              graph.removeAttribute(FOLDER_DESCENDANTS_CACHE_KEY);
              nextEdges = [...edges, ...restoredEdges];
              break;
            }
          }

          set({
            nodes: nextNodes,
            nodesById: createNodesById(nextNodes),
            edges: nextEdges,
            simulationLog: remainingLog,
            hasUnsavedChanges: remainingLog.length > 0,
          });

          get().calculateMetrics();
        },

        reset: () => {
          set({
            nodes: [],
            edges: [],
            nodesById: new Map(),
            graph: null,
            originalGraph: null,
            hasUnsavedChanges: false,
            selectedNodeId: null,
            activeFilters: [],
            isInspectorOpen: false,
            rawComplexityMetrics: null,
            rawDeadCodeReport: null,
            viewMode: 'standard',
            nodeSize: 'uniform',
            layoutEngine: getDefaultLayoutEngine(),
            userSelectedLayoutEngine: null,
            isolateModule: false,
            isSimulationMode: false,
            baselineMaintainability: null,
            currentMaintainability: null,
            namespaces: [],
            simulationLog: [],
          });
        },

        resetSimulation: () => {
          const { originalGraph, metricsVersion } = get();
          if (!originalGraph) return;

          const graph = originalGraph.copy();

          // Unlayouted
          const { state: computedState } = computeGraphState(graph);

          set({
            ...computedState,
            graph,
            baselineMaintainability: null,
            currentMaintainability: null,
            simulationLog: [],
          });

          // Async layout
          void get().layoutGraph().then(() => {
              get().calculateMetrics(metricsVersion);
          });
        },

        onNodesChange: (changes: NodeChange[]) => {
          const updatedNodes = applyNodeChanges(changes, get().nodes);
          set({
            nodes: updatedNodes,
            nodesById: createNodesById(updatedNodes)
          });
        },

        onEdgesChange: (changes: EdgeChange[]) => {
          set({
            edges: applyEdgeChanges(changes, get().edges),
          });
        },
      };
    },
    {
      name: 'dependency-graph-settings',
      storage: createJSONStorage(() => robustStorage),
      partialize: (state) => ({
        userSelectedLayoutEngine: state.userSelectedLayoutEngine,
        viewMode: state.viewMode,
        nodeSize: state.nodeSize,
        hideTypeDefinitions: state.hideTypeDefinitions,
        layoutDirection: state.layoutDirection,
        activeFilters: state.activeFilters,
      }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<GraphState> | undefined;
        return {
          ...currentState,
          ...persisted,
          layoutEngine: persisted?.userSelectedLayoutEngine ?? currentState.layoutEngine,
        };
      },
    }
  )
);
