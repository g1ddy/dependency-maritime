import { type Node } from '@xyflow/react';
import { type MaintainabilitySummary } from '@/schema/manifest';
import { type SimulationAction } from '../types';

/**
 * Ensures React Flow v12 sub-flow invariant: every parent groupNode appears
 * before any of its descendants in the nodes array.
 */
export function ensureParentBeforeChildOrder(nodes: Node[]): Node[] {
  const byId = new Map<string, Node>();
  for (const node of nodes) {
    byId.set(node.id, node);
  }

  const visited = new Set<string>();
  const ordered: Node[] = [];

  const visit = (node: Node) => {
    if (visited.has(node.id)) return;
    if (node.parentId) {
      const parent = byId.get(node.parentId);
      if (parent && !visited.has(parent.id)) {
        visit(parent);
      }
    }
    visited.add(node.id);
    ordered.push(node);
  };

  for (const node of nodes) {
    visit(node);
  }

  return ordered;
}

export function formatSimulationEdgeId(sourceId: string, targetId: string): string {
  return `e-${sourceId}-${targetId}`;
}

function formatActionLine(action: SimulationAction, index: number): string {
  switch (action.type) {
    case 'move':
      return `${index + 1}. **Move** \`${action.fromPath}\` → \`${action.toPath}\``;
    case 'add-edge':
      return `${index + 1}. **Add dependency** \`${action.sourceLabel}\` → \`${action.targetLabel}\``;
    case 'remove-edge':
      return `${index + 1}. **Remove dependency** \`${action.sourceLabel}\` → \`${action.targetLabel}\``;
    case 'reconnect-edge':
      return `${index + 1}. **Rewire dependency** ${action.summary}`;
    case 'split-node':
      return `${index + 1}. **Split module** \`${action.label}\` into ${action.parts} modules (target complexity ≤ ${action.nextComplexity}, LOC ≤ ${action.nextLoc})`;
    case 'delete-node':
      return `${index + 1}. **Delete module** \`${action.fullPath}\``;
  }
}

export function formatRefactoringPlanMarkdown(
  baseline: MaintainabilitySummary | null,
  current: MaintainabilitySummary | null,
  actions: SimulationAction[]
): string {
  const lines: string[] = [
    '# Simulated Refactoring Plan',
    '',
  ];

  if (baseline && current) {
    const delta = +(current.score - baseline.score).toFixed(1);
    const sign = delta >= 0 ? '+' : '';
    lines.push('## Projected Score Impact');
    lines.push(`- **Maintainability Score**: ${baseline.score.toFixed(1)} → **${current.score.toFixed(1)}** (${sign}${delta.toFixed(1)})`);
    lines.push(`- **Active Hotspots**: ${baseline.counts.activeHotspots} → **${current.counts.activeHotspots}**`);
    lines.push(`- **Complexity Excess**: ${baseline.dimensions.complexitySeverity} → **${current.dimensions.complexitySeverity}**`);
    lines.push(`- **LOC Excess**: ${baseline.dimensions.locSeverity} → **${current.dimensions.locSeverity}**`);
    lines.push(`- **Coupling Excess**: ${baseline.dimensions.couplingSeverity} → **${current.dimensions.couplingSeverity}**`);
    lines.push('');
  }

  lines.push('## Planned Changes');
  if (actions.length === 0) {
    lines.push('_No simulated changes recorded yet._');
  } else {
    actions.forEach((action, idx) => {
      lines.push(formatActionLine(action, idx));
    });
  }

  return `${lines.join('\n')}\n`;
}
