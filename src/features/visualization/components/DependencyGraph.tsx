import { useEffect, useMemo, useCallback, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useReactFlow,
  type Node,
  type Edge,
  type Connection,
} from '@xyflow/react';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore - CSS import might not be recognized by tsc but works in Vite
import '@xyflow/react/dist/style.css';

import { useGraphStore } from '../store';
import graphData from '../../../../.maritime/dependency-graph.json';
import complexityMetrics from '../../../../.maritime/complexity-metrics.json';
import { normalizeMaritimeGraph } from '@/schema/dependency-cruiser';
import { ComplexityMetricsMapSchema } from '@/schema/complexity-metrics';
import { DeadCodeReportSchema } from '@/schema/dead-code';
import { AppNode } from './AppNode';
import { GroupNode } from './GroupNode';
import { type CustomNode, type AppNodeData } from '../types';

const optionalDeadCodeModules = import.meta.glob<{ default?: unknown }>(
  '../../../../.maritime/dead-code.json',
  { eager: true }
);

function loadOptionalDeadCodeData(): unknown {
  const mod = Object.values(optionalDeadCodeModules)[0];
  if (!mod) return undefined;
  return 'default' in mod ? mod.default : mod;
}

const MINI_MAP_NODE_COLORS = {
  EXTERNAL: '#f59e0b', // amber-500
  TSX: '#60a5fa', // blue-400
  TS: '#4ade80', // green-400
  DEFAULT: '#94a3b8', // slate-400
} as const;

// Define MiniMap node color logic outside component to prevent re-renders
const miniMapNodeColor = (node: Node<AppNodeData>) => {
  const label = node.data.label || '';
  const isExternal = !!node.data.external;

  if (isExternal) return MINI_MAP_NODE_COLORS.EXTERNAL;
  if (label.endsWith('.tsx')) return MINI_MAP_NODE_COLORS.TSX;
  if (label.endsWith('.ts')) return MINI_MAP_NODE_COLORS.TS;
  return MINI_MAP_NODE_COLORS.DEFAULT;
};

export function DependencyGraph() {
  const disableAnimations = import.meta.env.VITE_DISABLE_ANIMATIONS === 'true' || new URLSearchParams(window.location.search).get('disableAnimations') === 'true';
  const nodes = useGraphStore((s) => s.nodes);
  const edges = useGraphStore((s) => s.edges);
  const loading = useGraphStore((s) => s.loading);

  const {
    onNodesChange,
    onEdgesChange,
    setGraphData,
    selectNode,
    reparentNode,
    isSimulationMode,
    connectEdge,
    removeEdge,
    reconnectEdge,
    graph,
  } = useGraphStore(useShallow((s) => ({
    onNodesChange: s.onNodesChange,
    onEdgesChange: s.onEdgesChange,
    setGraphData: s.setGraphData,
    selectNode: s.selectNode,
    reparentNode: s.reparentNode,
    isSimulationMode: s.isSimulationMode,
    connectEdge: s.connectEdge,
    removeEdge: s.removeEdge,
    reconnectEdge: s.reconnectEdge,
    graph: s.graph,
  })));

  const { getIntersectingNodes, getInternalNode, getNode, fitView } = useReactFlow();
  const graphContainerRef = useRef<HTMLDivElement>(null);
  const prevLoadingRef = useRef(loading);

  const nodeTypes = useMemo(() => ({ appNode: AppNode, groupNode: GroupNode }), []);

  useEffect(() => {
    if (disableAnimations) {
      document.body.classList.add('disable-animations');
    } else {
      document.body.classList.remove('disable-animations');
    }
    return () => {
      document.body.classList.remove('disable-animations');
    };
  }, [disableAnimations]);

  useEffect(() => {
    // Load graph data on mount
    const parsedData = normalizeMaritimeGraph(graphData);
    // Validate metrics data at runtime for robustness
    const parsedMetrics = ComplexityMetricsMapSchema.parse(complexityMetrics);
    const rawDeadCode = loadOptionalDeadCodeData();
    const parsedDeadCode = rawDeadCode !== undefined ? DeadCodeReportSchema.safeParse(rawDeadCode) : null;
    setGraphData(parsedData, parsedMetrics, parsedDeadCode?.success ? parsedDeadCode.data : undefined);
  }, [setGraphData]);

  // Re-fit view only when layout finishes, and expose readiness only after fitView completes.
  useEffect(() => {
    const wasLoading = prevLoadingRef.current;
    prevLoadingRef.current = loading;
    const graphContainer = graphContainerRef.current;

    if (!graphContainer) {
      return;
    }

    if (loading || nodes.length === 0) {
      graphContainer.dataset.interactionReady = 'false';
      return;
    }

    if (!wasLoading) {
      return;
    }

    graphContainer.dataset.interactionReady = 'false';

    let cancelled = false;
    let animationFrame: number | undefined;
    const delay = disableAnimations ? 0 : 250;
    const timer = window.setTimeout(() => {
      animationFrame = window.requestAnimationFrame(() => {
        void fitView({ duration: disableAnimations ? 0 : 400, padding: 0.2 }).then(() => {
          if (!cancelled) {
            graphContainer.dataset.interactionReady = 'true';
          }
        });
      });
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (animationFrame !== undefined) {
        window.cancelAnimationFrame(animationFrame);
      }
    };
  }, [loading, nodes.length, fitView, disableAnimations]);

  const onNodeDragStop = useCallback(
    (_: React.MouseEvent | MouseEvent | TouchEvent, node: Node) => {
      // Recursive helper to get absolute position
      const getAbsolutePosition = (nodeId: string): { x: number; y: number } | undefined => {
        const internalNode = getInternalNode(nodeId);
        const publicNode = getNode(nodeId);
        const target = internalNode || publicNode;

        if (!target) return undefined;

        // Try direct absolute position
        const readPoint = (val: unknown): { x: number; y: number } | undefined => {
          if (val && typeof val === 'object' && 'x' in val && 'y' in val && typeof val.x === 'number' && typeof val.y === 'number') {
            return { x: val.x, y: val.y };
          }
          return undefined;
        };
        const readAbs = (candidate: unknown): { x: number; y: number } | undefined => {
          if (!candidate || typeof candidate !== 'object') return undefined;
          const rec = candidate as { positionAbsolute?: unknown; computed?: { positionAbsolute?: unknown } };
          return readPoint(rec.positionAbsolute) || readPoint(rec.computed?.positionAbsolute);
        };

        const absPos = readAbs(internalNode) || readAbs(publicNode);
        if (absPos) return absPos;

        // Fallback: Calculate recursively using parent
        if (target.parentId) {
          const parentAbs = getAbsolutePosition(target.parentId);
          if (parentAbs && target.position) {
            return {
              x: parentAbs.x + target.position.x,
              y: parentAbs.y + target.position.y
            };
          }
        } else if (target.position) {
          // No parent, so position is absolute
          return target.position;
        }

        return undefined;
      };

      const finalAbs = getAbsolutePosition(node.id);

      if (!finalAbs) {
        return;
      }

      // Use finalAbs for the target node for intersection check
      // We need to create a temporary node object with the correct positionAbsolute
      // because getIntersectingNodes uses the passed node's positionAbsolute
      const intersectionTarget = {
        ...node,
        positionAbsolute: finalAbs,
        width: node.width || node.measured?.width || 0,
        height: node.height || node.measured?.height || 0,
      };

      // Find intersecting nodes that are groups using the updated node
      const intersections = getIntersectingNodes(intersectionTarget).filter(
        (n) => n.type === 'groupNode' && n.id !== node.id
      );

      // Sort intersections to find the most specific group (deepest path/longest ID)
      intersections.sort((a, b) => b.id.length - a.id.length);

      const group = intersections[0] as CustomNode | undefined;
      const currentParentId = node.parentId;

      // If dropped on a group
      if (group) {
        // Only update if parent is different
        if (group.id !== currentParentId) {
          const groupAbs = getAbsolutePosition(group.id);

          if (groupAbs) {
            const relativeX = finalAbs.x - groupAbs.x;
            const relativeY = finalAbs.y - groupAbs.y;
            reparentNode(node.id, group.id, { x: relativeX, y: relativeY });
          }
        }
      } else {
        // Dropped on canvas (no group)
        if (currentParentId) {
          reparentNode(node.id, undefined, { x: finalAbs.x, y: finalAbs.y });
        }
      }
    },
    [getIntersectingNodes, reparentNode, getInternalNode, getNode]
  );

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      // Auto-open the inspector only for desktop-style pointer input. Wide touch
      // tablets such as iPad can exceed the desktop breakpoint but should retain
      // the mobile interaction model so the inspector does not cover the graph.
      const hasDesktopWidth = window.matchMedia?.('(min-width: 768px)').matches ?? true;
      const hasFinePointer = window.matchMedia?.('(pointer: fine)').matches ?? true;
      selectNode(node.id, hasDesktopWidth && hasFinePointer);
    },
    [selectNode]
  );

  const onPaneClick = useCallback(() => {
    selectNode(null);
  }, [selectNode]);

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!isSimulationMode || !connection.source || !connection.target) return;
      connectEdge(connection.source, connection.target);
    },
    [isSimulationMode, connectEdge]
  );

  const onReconnect = useCallback(
    (oldEdge: Edge, newConnection: Connection) => {
      if (!isSimulationMode) return;
      reconnectEdge(oldEdge, newConnection);
    },
    [isSimulationMode, reconnectEdge]
  );

  const onEdgesDelete = useCallback(
    (deletedEdges: Edge[]) => {
      if (!isSimulationMode) return;
      for (const edge of deletedEdges) {
        removeEdge(edge.id);
      }
    },
    [isSimulationMode, removeEdge]
  );

  const isValidConnection = useCallback(
    (connection: Edge | Connection) => {
      if (!isSimulationMode) return false;
      const { source, target } = connection;
      if (!source || !target || source === target) return false;
      if (graph && graph.hasEdge(source, target)) return false;
      return true;
    },
    [isSimulationMode, graph]
  );

  return (
    <div
        ref={graphContainerRef}
        className="absolute inset-0 w-full h-full"
        data-layout-ready={!loading && nodes.length > 0}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={onNodeClick}
        onPaneClick={onPaneClick}
        onNodeDragStop={onNodeDragStop}
        onConnect={onConnect}
        onReconnect={onReconnect}
        onEdgesDelete={onEdgesDelete}
        isValidConnection={isValidConnection}
        nodesConnectable={isSimulationMode}
        edgesReconnectable={isSimulationMode}
        deleteKeyCode={isSimulationMode ? ['Backspace', 'Delete'] : null}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={disableAnimations ? { duration: 0 } : undefined}
        minZoom={0.1}
      >
        <Background />
        <Controls position="bottom-right" fitViewOptions={disableAnimations ? { duration: 0 } : undefined} />
        <MiniMap
          nodeColor={miniMapNodeColor}
          nodeStrokeColor="transparent"
          nodeBorderRadius={2}
        />
      </ReactFlow>
    </div>
  );
}
