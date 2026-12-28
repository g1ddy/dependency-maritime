import type { FileMetric, AnalysisThresholds, AnalysisResult, DependencyCruiserModule, EslintFileComplexity } from './models';
import {
    calculateInstability,
    calculateScore,
    calculateHealthScore,
    calculateExcessSeverity,
    classifyHotspot,
    calculateMaintainability,
    resolveNamespace,
    calculateNamespaceMetrics,
    type MaintainabilityOptions,
    type NamespaceMetric,
} from '../../lib/maintainability';

export {
    calculateInstability,
    calculateScore,
    calculateHealthScore,
    calculateExcessSeverity,
    classifyHotspot,
    calculateMaintainability,
    resolveNamespace,
    calculateNamespaceMetrics,
    type MaintainabilityOptions,
    type NamespaceMetric,
};

export function isSupportedTypeScriptFile(filepath: string): boolean {
    const lower = filepath.toLowerCase();
    if (!lower.endsWith('.ts') && !lower.endsWith('.tsx')) {
        return false;
    }
    if (lower.endsWith('.d.ts')) {
        return false;
    }
    if (lower.includes('.test.') || lower.includes('.spec.')) {
        return false;
    }
    return true;
}

export function calculateModulePageRank(
    modules: DependencyCruiserModule[],
    damping: number = 0.85,
    iterations: number = 25
): Record<string, number> {
    const localModules = modules
        .filter(m => !m.source.startsWith('node_modules/') && !m.source.startsWith('node:'))
        .sort((a, b) => a.source.localeCompare(b.source));

    const n = localModules.length;
    if (n === 0) {
        return {};
    }

    const indexBySource = new Map<string, number>();
    for (let i = 0; i < n; i++) {
        indexBySource.set(localModules[i].source, i);
    }

    const outEdges: number[][] = localModules.map(m => {
        const targets = new Set<number>();
        for (const dep of m.dependencies) {
            const targetIdx = indexBySource.get(dep.resolved);
            if (targetIdx !== undefined && targetIdx !== indexBySource.get(m.source)) {
                targets.add(targetIdx);
            }
        }
        return Array.from(targets);
    });

    let ranks = new Array<number>(n).fill(1 / n);
    const base = (1 - damping) / n;

    for (let iter = 0; iter < iterations; iter++) {
        const next = new Array<number>(n).fill(base);
        let danglingSum = 0;

        for (let i = 0; i < n; i++) {
            const targets = outEdges[i];
            if (targets.length === 0) {
                danglingSum += ranks[i];
            } else {
                const share = (damping * ranks[i]) / targets.length;
                for (const target of targets) {
                    next[target] += share;
                }
            }
        }

        if (danglingSum > 0) {
            const danglingShare = (damping * danglingSum) / n;
            for (let i = 0; i < n; i++) {
                next[i] += danglingShare;
            }
        }

        ranks = next;
    }

    const result: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
        result[localModules[i].source] = Math.round(ranks[i] * 10000) / 10000;
    }
    return result;
}

export function calculateMetrics(
    modules: DependencyCruiserModule[],
    locMap: Record<string, number>,
    complexityMap: Record<string, EslintFileComplexity | number>,
    thresholds: AnalysisThresholds,
    sourcePrefix: string | string[] = 'src',
    options: MaintainabilityOptions = {}
): AnalysisResult {
    const rawPrefixes = Array.isArray(sourcePrefix) ? sourcePrefix : [sourcePrefix];
    const normalizedPrefixes = rawPrefixes.map(p => (p === '.' ? '' : p.replace(/\/+$/, '')));
    const centralityMap = calculateModulePageRank(modules);
    const deadCodeCounts = options.deadCodeReport?.analyzer.status === 'measured'
        ? options.deadCodeReport.perFileCounts
        : undefined;

    const files: FileMetric[] = modules
        .filter(m => {
            if (m.source.startsWith('node_modules/') || m.source.startsWith('node:')) {
                return false;
            }
            const isSource = normalizedPrefixes.some(prefix => {
                if (prefix === '') return true;
                return m.source === prefix || m.source.startsWith(`${prefix}/`);
            });
            return isSource && isSupportedTypeScriptFile(m.source);
        })
        .map(m => {
            const loc = locMap[m.source] || 0;
            const fanOut = m.dependencies.length;
            const fanIn = m.dependents.length;

            const instability = calculateInstability(fanIn, fanOut);

            let complexity = 0;
            let scanned = false;

            const eslintData = complexityMap[m.source];
            if (eslintData !== undefined) {
                if (typeof eslintData === 'object' && eslintData !== null) {
                    complexity = eslintData.complexity;
                    scanned = eslintData.scanned;
                } else if (typeof eslintData === 'number') {
                    complexity = eslintData;
                    scanned = true;
                }
            }

            const score = calculateScore(loc, complexity, fanOut, instability);
            const dcEntry = deadCodeCounts?.[m.source];
            const deadCodeFindings = dcEntry
                ? (dcEntry.unusedFile ? 1 : 0) + dcEntry.unusedExports + dcEntry.unusedTypes
                : undefined;

            return {
                file: m.source,
                loc,
                fanOut,
                fanIn,
                instability: parseFloat(instability.toFixed(2)),
                complexity,
                score: parseFloat(score.toFixed(1)),
                scanned,
                centrality: centralityMap[m.source] ?? 0,
                ...(dcEntry ? { isDeadFile: dcEntry.unusedFile } : {}),
                ...(deadCodeFindings !== undefined ? { deadCodeFindings } : {}),
            };
        });

    const sortedCentralities = files.map(f => f.centrality ?? 0).sort((a, b) => a - b);
    const medianCentrality = sortedCentralities.length > 0
        ? sortedCentralities[Math.floor(sortedCentralities.length / 2)]
        : 0;

    for (const file of files) {
        file.hotspotCategory = classifyHotspot(file, thresholds, medianCentrality);
    }

    const healthScore = calculateHealthScore(files, thresholds);
    const maintainability = calculateMaintainability(files, thresholds, options);

    const unmeasuredFiles = files.filter(f => !f.scanned).map(f => f.file);
    const skippedCount = unmeasuredFiles.length;

    // Create stable sorts to break ties by file name
    const topByScore = [...files].sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.file.localeCompare(b.file);
    }).slice(0, 10);

    const topByComplexity = [...files].sort((a, b) => {
        if (b.complexity !== a.complexity) return b.complexity - a.complexity;
        return a.file.localeCompare(b.file);
    }).slice(0, 10);

    return {
        files,
        healthScore: parseFloat(healthScore.toFixed(1)),
        maintainability,
        topByScore,
        topByComplexity,
        skippedCount,
        unmeasuredFiles
    };
}
