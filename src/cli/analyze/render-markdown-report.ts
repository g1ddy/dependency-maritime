import type { AnalysisResult, AnalysisThresholds, FileMetric } from './models';
import type { NamespaceMetric } from './calculate-metrics';
import type { DeadCodeReport } from '../../schema/dead-code';
import type { DeadCodePolicyEvaluation } from './dead-code-policy';

function escapeMarkdown(text: string): string {
    return text.replace(/_/g, '\\_').replace(/\*/g, '\\*');
}

export interface DebtReportData {
    baselineCount: number;
    existingDebtCount: number;
    newViolationCount: number;
    resolvedCount: number;
}

export interface ImpactReportData {
    baseRevision: string | null;
    gitChangedCount: number;
    directlyChangedGraphCount: number;
    transitiveImpactCount: number;
    affectedFolderCount: number;
    impactRatio: number;
}

function formatHotspotDeadStatus(file: string, deadCodeData?: DeadCodeReport): string {
    if (!deadCodeData || deadCodeData.analyzer.status !== 'measured') {
        return '';
    }
    const counts = deadCodeData.perFileCounts[file];
    if (!counts) {
        return ' Active |';
    }
    if (counts.unusedFile) {
        return ' Dead File (delete candidate) |';
    }
    const parts: string[] = [];
    if (counts.unusedExports > 0) parts.push(`${counts.unusedExports} unused export(s)`);
    if (counts.unusedTypes > 0) parts.push(`${counts.unusedTypes} unused type(s)`);
    if (counts.unresolvedImports > 0) parts.push(`${counts.unresolvedImports} unresolved`);
    return parts.length > 0 ? ` ${parts.join(', ')} |` : ' Active |';
}

export function renderMarkdownReport(
    result: AnalysisResult,
    thresholds: AnalysisThresholds,
    date: Date = new Date(),
    debtData?: DebtReportData,
    impactData?: ImpactReportData,
    namespaces?: NamespaceMetric[],
    deadCodeData?: DeadCodeReport,
    deadCodePolicy?: DeadCodePolicyEvaluation
): string {
    const dateString = date.toISOString().split('T')[0];

    const healthScoreFormatted = result.healthScore.toFixed(1);
    const totalFiles = result.files.length;
    const measuredFiles = result.files.filter(f => f.scanned).length;
    const unmeasuredFilesCount = result.skippedCount;

    const showDeadStatus = Boolean(deadCodeData && deadCodeData.analyzer.status === 'measured');
    const scoreTableHeader = showDeadStatus
        ? '| File | Score | LOC | Complexity | Fan-Out | Instability | Status |\n| :--- | :--- | :--- | :--- | :--- | :--- | :--- |'
        : '| File | Score | LOC | Complexity | Fan-Out | Instability |\n| :--- | :--- | :--- | :--- | :--- | :--- |';

    const scoreTableRows = result.topByScore.map((f: FileMetric) =>
        `| \`${escapeMarkdown(f.file)}\` | **${f.score}** | ${f.loc} | ${f.complexity} | ${f.fanOut} | ${f.instability} |${formatHotspotDeadStatus(f.file, deadCodeData)}`
    ).join('\n');

    const complexityTableRows = result.topByComplexity.map((f: FileMetric) =>
        `| \`${escapeMarkdown(f.file)}\` | **${f.complexity}** | ${f.loc} |`
    ).join('\n');

    let skippedSection = '';
    if (unmeasuredFilesCount > 0 && result.unmeasuredFiles.length > 0) {
        const fileList = result.unmeasuredFiles.map(f => `- \`${escapeMarkdown(f)}\``).join('\n');
        skippedSection = `\n\n### ⚠️ Skipped / Unmeasured Files (${unmeasuredFilesCount})\n${fileList}`;
    }

    let debtSection = '';
    if (debtData) {
        debtSection = `
### 🏛️ Architecture Debt Summary
* **Baseline Violations**: ${debtData.baselineCount}
* **Existing Debt**: ${debtData.existingDebtCount}
* **New Violations**: ${debtData.newViolationCount}
* **Resolved Violations**: ${debtData.resolvedCount}
`;
    }

    let impactSection = '';
    if (impactData) {
        impactSection = `
### 🎯 PR / Change Impact Surface
* **Base Revision**: \`${impactData.baseRevision || 'N/A'}\`
* **Git Changed Files**: ${impactData.gitChangedCount}
* **Directly Changed Graph Modules**: ${impactData.directlyChangedGraphCount}
* **Transitively Affected Graph Modules**: ${impactData.transitiveImpactCount}
* **Impacted Architectural Folders**: ${impactData.affectedFolderCount}
* **Repository Impact Surface**: ${(impactData.impactRatio * 100).toFixed(1)}%
`;
    }

    let namespaceSection = '';
    if (namespaces && namespaces.length > 0) {
        const rows = namespaces.map(ns =>
            `| \`${escapeMarkdown(ns.folder)}\` | ${ns.moduleCount} | ${ns.afferentCoupling} ($C_a$) | ${ns.efferentCoupling} ($C_e$) | **${ns.instability}** |`
        ).join('\n');

        namespaceSection = `
### 📐 Architectural Folder Coupling & Instability Metrics
| Folder / Namespace | Modules | Afferent ($C_a$) | Efferent ($C_e$) | Instability ($I$) |
| :--- | :--- | :--- | :--- | :--- |
${rows}
`;
    }

    let deadCodeSection = '';
    if (deadCodeData) {
        const s = deadCodeData.summary;
        const baselineLine = deadCodePolicy
            ? `\n* **Baseline Delta**: ${deadCodePolicy.newCount} new, ${deadCodePolicy.existingCount} existing, ${deadCodePolicy.resolvedCount} resolved`
            : '';
        const topFiles = deadCodeData.unusedFiles.slice(0, 10).map(f => `- \`${escapeMarkdown(f)}\``).join('\n');
        const topDeps = deadCodeData.unusedDependencies.slice(0, 10)
            .map(d => `- \`${escapeMarkdown(d.name)}\` (${d.isDev ? 'devDependency' : 'dependency'} in \`${escapeMarkdown(d.packageFile)}\`)`)
            .join('\n');
        const topIndirectDeps = (deadCodeData.indirectlyReferencedDependencies ?? []).slice(0, 10)
            .map(d => `- \`${escapeMarkdown(d.name)}\` (${d.isDev ? 'devDependency' : 'dependency'} in \`${escapeMarkdown(d.packageFile)}\` — referenced by ${d.referencedBy.map(r => `\`${escapeMarkdown(r)}\``).join(', ')})`)
            .join('\n');
        const topUnlisted = deadCodeData.unlistedDependencies.slice(0, 10)
            .map(u => `- \`${escapeMarkdown(u.name)}\` in \`${escapeMarkdown(u.file)}\``)
            .join('\n');
        const topUnresolved = deadCodeData.unresolvedImports.slice(0, 10)
            .map(u => `- \`${escapeMarkdown(u.specifier)}\` in \`${escapeMarkdown(u.file)}\``)
            .join('\n');

        deadCodeSection = `
### 🧹 Dead Code & Dependency Hygiene (${deadCodeData.analyzer.name}${deadCodeData.analyzer.version ? ` v${deadCodeData.analyzer.version}` : ''})
* **Status**: ${deadCodeData.analyzer.status} (config: ${deadCodeData.analyzer.configSource})${baselineLine}
* **Unused Files**: ${s.unusedFiles} | **Unused Exports**: ${s.unusedExports} | **Unused Types**: ${s.unusedTypes}
* **Unused Dependencies**: ${s.unusedDependencies} | **Unlisted Dependencies**: ${s.unlistedDependencies} | **Unresolved Imports**: ${s.unresolvedImports}
* _Note: Dead-code findings are reviewable evidence rather than automatically safe deletions; dynamic imports, framework conventions, and test helpers may require explicit entry-point configuration._${topFiles ? `\n\n**Top Unused File Candidates:**\n${topFiles}` : ''}${topDeps ? `\n\n**Unused Dependencies:**\n${topDeps}` : ''}${topIndirectDeps ? `\n\n**Indirectly Referenced Dependencies (verify before removing):**\n${topIndirectDeps}` : ''}${topUnlisted ? `\n\n**Unlisted Dependencies:**\n${topUnlisted}` : ''}${topUnresolved ? `\n\n**Unresolved Imports:**\n${topUnresolved}` : ''}
`;
    }

    let maintainabilitySection = '';
    if (result.maintainability) {
        const m = result.maintainability;
        const d = m.dimensions;
        const deadDim = d.deadCodeRatio !== undefined ? ` | **Dead-Code Ratio**: ${(d.deadCodeRatio * 100).toFixed(1)}%` : '';
        const debtDim = d.architectureDebtCount !== undefined ? ` | **Architecture Debt**: ${d.architectureDebtCount}` : '';
        const stabilityHubs = result.files
            .filter(f => f.hotspotCategory === 'stability-hub')
            .sort((a, b) => b.fanIn - a.fanIn || a.file.localeCompare(b.file))
            .slice(0, 5);
        const deletionCandidates = result.files
            .filter(f => f.hotspotCategory === 'deletion-candidate')
            .sort((a, b) => b.score - a.score || a.file.localeCompare(b.file))
            .slice(0, 5);

        const hubsList = stabilityHubs.length > 0
            ? `\n\n**Architectural Stability Hubs (Low Complexity, High Fan-In):**\n${stabilityHubs.map(f => `- \`${escapeMarkdown(f.file)}\` (Fan-In: ${f.fanIn}, Complexity: ${f.complexity}, Centrality: ${f.centrality ?? 0})`).join('\n')}`
            : '';
        const deletionList = deletionCandidates.length > 0
            ? `\n\n**Dead / Unused Complexity (Deletion Candidates Before Refactoring):**\n${deletionCandidates.map(f => `- \`${escapeMarkdown(f.file)}\` (Score: ${f.score}, Dead Findings: ${f.deadCodeFindings ?? 0}${f.isDeadFile ? ', Dead File' : ''})`).join('\n')}`
            : '';

        maintainabilitySection = `
### 🧭 Maintainability Score: **${m.score.toFixed(1)} / 100**
* **Raw Severity Dimensions**: Complexity Excess \`${d.complexitySeverity}\` | LOC Excess \`${d.locSeverity}\` | Coupling Excess \`${d.couplingSeverity}\`${deadDim}${debtDim}
* **Hotspot Classification**: ${m.counts.activeHotspots} Active Hotspot(s) | ${m.counts.deletionCandidates} Deletion Candidate(s) | ${m.counts.stabilityHubs} Stability Hub(s)${hubsList}${deletionList}
`;
    }

    return `
## 🚨 Automated Complexity Report
${debtSection}${impactSection}${namespaceSection}${deadCodeSection}

**Last Updated:** ${dateString}

### 🏥 Repository Health Score: **${healthScoreFormatted} / 100**

*   **Formula**: 100 - Penalties for Files exceeding thresholds (LOC > ${thresholds.loc}, Complexity > ${thresholds.complexity}, Fan-Out > ${thresholds.fanOut}).
*   **Total Graph Files**: ${totalFiles}
*   **Measured Files**: ${measuredFiles}
*   **Unmeasured Files**: ${unmeasuredFilesCount}
${maintainabilitySection}
### 🔥 Top 10 High-Complexity Files (Compound Score)
_Score = (LOC/10) + (Complexity*2) + (FanOut*2) + (Instability*20)_

${scoreTableHeader}
${scoreTableRows}

### 🧠 Top 10 Logic-Heavy Files (Cyclomatic Complexity)
| File | Max Complexity | LOC |
| :--- | :--- | :--- |
${complexityTableRows}${skippedSection}
`.trim() + '\n';
}
