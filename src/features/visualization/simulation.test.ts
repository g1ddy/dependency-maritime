import { beforeEach, describe, expect, it } from 'vitest';
import { normalizeMaritimeGraph } from '@/schema/dependency-cruiser';
import { useGraphStore } from './store';
import { ensureParentBeforeChildOrder, formatRefactoringPlanMarkdown } from './logic/simulation';

const sampleCruise = normalizeMaritimeGraph({
  modules: [
    {
      source: 'src/features/a.ts',
      valid: true,
      dependents: [],
      dependencies: [
        {
          resolved: 'src/lib/b.ts',
          module: './b',
          coreModule: false,
          couldNotResolve: false,
          dynamic: false,
          exoticallyRequired: false,
          followable: true,
          moduleSystem: 'es6',
          circular: false,
          valid: true,
          dependencyTypes: ['local'],
        },
      ],
    },
    {
      source: 'src/lib/b.ts',
      valid: true,
      dependents: ['src/features/a.ts'],
      dependencies: [],
    },
    {
      source: 'src/lib/c.ts',
      valid: true,
      dependents: [],
      dependencies: [],
    },
  ],
  summary: {
    violations: [],
    error: 0,
    warn: 0,
    info: 0,
    ignore: 0,
    totalCruised: 3,
    totalDependenciesCruised: 1,
  },
});

const sampleMetrics = {
  'src/features/a.ts': { complexity: 40, loc: 500, scanned: true },
  'src/lib/b.ts': { complexity: 2, loc: 40, scanned: true },
  'src/lib/c.ts': { complexity: 3, loc: 50, scanned: true },
};

describe('Interactive Refactoring Simulator', () => {
  beforeEach(() => {
    useGraphStore.getState().reset();
    useGraphStore.getState().setGraphData(sampleCruise, sampleMetrics);
    useGraphStore.getState().calculateMetrics();
  });

  it('preserves originalPath complexity/LOC across reparentNode and enforces parent-before-child ordering', () => {
    const store = useGraphStore.getState();
    const nodeA = store.nodes.find((n) => n.data.label === 'a.ts');
    expect(nodeA).toBeDefined();

    store.reparentNode(nodeA!.id, 'src/lib', { x: 20, y: 20 });

    const updated = useGraphStore.getState();
    const movedA = updated.nodesById.get(nodeA!.id);
    const movedData = movedA?.data as { fullPath?: string; metrics?: { cyclomaticComplexity?: number; loc?: number } } | undefined;
    expect(movedA?.parentId).toBe('src/lib');
    expect(movedData?.fullPath).toBe('src/lib/a.ts');
    // Complexity & LOC must NOT be zeroed out after moving to a new folder
    expect(movedData?.metrics?.cyclomaticComplexity).toBe(40);
    expect(movedData?.metrics?.loc).toBe(500);

    // Parent groupNode must appear before child node
    const parentIdx = updated.nodes.findIndex((n) => n.id === 'src/lib');
    const childIdx = updated.nodes.findIndex((n) => n.id === nodeA!.id);
    expect(parentIdx).toBeGreaterThanOrEqual(0);
    expect(parentIdx).toBeLessThan(childIdx);
  });

  it('dynamically updates metrics on connectEdge, reconnectEdge, removeEdge, and undoLastSimulation', () => {
    const store = useGraphStore.getState();
    const nodeA = store.nodes.find((n) => n.data.label === 'a.ts')!;
    const nodeB = store.nodes.find((n) => n.data.label === 'b.ts')!;
    const nodeC = store.nodes.find((n) => n.data.label === 'c.ts')!;

    expect(store.graph?.hasEdge(nodeA.id, nodeC.id)).toBe(false);

    // Connect A -> C
    store.connectEdge(nodeA.id, nodeC.id);
    expect(useGraphStore.getState().graph?.hasEdge(nodeA.id, nodeC.id)).toBe(true);
    expect(useGraphStore.getState().simulationLog).toHaveLength(1);

    // Reconnect A -> C to B -> C
    const addedEdge = useGraphStore.getState().edges.find((e) => e.source === nodeA.id && e.target === nodeC.id)!;
    useGraphStore.getState().reconnectEdge(addedEdge, {
      source: nodeB.id,
      target: nodeC.id,
      sourceHandle: null,
      targetHandle: null,
    });
    expect(useGraphStore.getState().graph?.hasEdge(nodeA.id, nodeC.id)).toBe(false);
    expect(useGraphStore.getState().graph?.hasEdge(nodeB.id, nodeC.id)).toBe(true);

    // Remove B -> C
    const reconnectedEdge = useGraphStore.getState().edges.find((e) => e.source === nodeB.id && e.target === nodeC.id)!;
    useGraphStore.getState().removeEdge(reconnectedEdge.id);
    expect(useGraphStore.getState().graph?.hasEdge(nodeB.id, nodeC.id)).toBe(false);

    // Undo removes the 3 actions cleanly
    useGraphStore.getState().undoLastSimulation();
    expect(useGraphStore.getState().graph?.hasEdge(nodeB.id, nodeC.id)).toBe(true);
    useGraphStore.getState().undoLastSimulation();
    expect(useGraphStore.getState().graph?.hasEdge(nodeA.id, nodeC.id)).toBe(true);
    useGraphStore.getState().undoLastSimulation();
    expect(useGraphStore.getState().graph?.hasEdge(nodeA.id, nodeC.id)).toBe(false);
    expect(useGraphStore.getState().hasUnsavedChanges).toBe(false);
  });

  it('improves Maintainability Score when splitting a high-complexity hotspot and reverts on undo', () => {
    const initial = useGraphStore.getState();
    const baselineScore = initial.baselineMaintainability?.score ?? 0;
    const nodeA = initial.nodes.find((n) => n.data.label === 'a.ts')!;

    initial.simulateSplitNode(nodeA.id, 2, 8, 200);

    const afterSplit = useGraphStore.getState();
    expect(afterSplit.currentMaintainability!.score).toBeGreaterThan(baselineScore);
    expect(afterSplit.nodes.some((n) => n.data.label === 'a.part2.ts')).toBe(true);

    const md = formatRefactoringPlanMarkdown(
      afterSplit.baselineMaintainability,
      afterSplit.currentMaintainability,
      afterSplit.simulationLog
    );
    expect(md).toContain('# Simulated Refactoring Plan');
    expect(md).toContain('Split module');

    afterSplit.undoLastSimulation();
    const afterUndo = useGraphStore.getState();
    expect(afterUndo.currentMaintainability!.score).toBe(baselineScore);
    expect(afterUndo.nodes.some((n) => n.data.label === 'a.part2.ts')).toBe(false);
  });

  it('supports simulateDeleteNode and restores node + incident edges on undo while respecting hideTypeDefinitions', () => {
    const initial = useGraphStore.getState();
    const nodeB = initial.nodes.find((n) => n.data.label === 'b.ts')!;
    const nodeA = initial.nodes.find((n) => n.data.label === 'a.ts')!;
    const nodeC = initial.nodes.find((n) => n.data.label === 'c.ts')!;

    // Add a type-only edge C -> B directly in graphology (hidden when hideTypeDefinitions is true)
    initial.graph!.addEdge(nodeC.id, nodeB.id, { dependencyTypes: ['type-only'] });
    expect(useGraphStore.getState().hideTypeDefinitions).toBe(true);

    initial.simulateDeleteNode(nodeB.id);
    expect(useGraphStore.getState().graph?.hasNode(nodeB.id)).toBe(false);

    useGraphStore.getState().undoLastSimulation();
    const restored = useGraphStore.getState();
    expect(restored.graph?.hasNode(nodeB.id)).toBe(true);
    expect(restored.graph?.hasEdge(nodeA.id, nodeB.id)).toBe(true);
    expect(restored.graph?.hasEdge(nodeC.id, nodeB.id)).toBe(true);
    // Visible local edge A -> B is restored in React Flow, while hidden type-only edge C -> B stays hidden
    expect(restored.edges.some((e) => e.source === nodeA.id && e.target === nodeB.id)).toBe(true);
    expect(restored.edges.some((e) => e.source === nodeC.id && e.target === nodeB.id)).toBe(false);
  });

  it('ensureParentBeforeChildOrder places parents before children regardless of input order', () => {
    const ordered = ensureParentBeforeChildOrder([
      { id: 'child', parentId: 'parent', position: { x: 0, y: 0 }, data: {} },
      { id: 'parent', position: { x: 0, y: 0 }, data: {} },
    ]);
    expect(ordered.map((n) => n.id)).toEqual(['parent', 'child']);
  });
});
