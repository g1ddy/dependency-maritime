import type { FileMetric, AnalysisThresholds, AnalysisResult, DependencyCruiserModule, EslintFileComplexity } from './models';
import type { HotspotCategory } from '../../schema/complexity-metrics';
import type { MaintainabilitySummary } from '../../schema/manifest';
import type { DeadCodeReport } from '../../schema/dead-code';
import type { ArchitectureDebtAnalysis } from './architecture-debt';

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

export function calculateInstability(fanIn: number, fanOut: number): number {
    if (fanIn + fanOut === 0) {
        return 0;
    }
    return fanOut / (fanIn + fanOut);
}

export function calculateScore(loc: number, complexity: number, fanOut: number, instability: number): number {
    return (loc / 10) + (complexity * 2) + (fanOut * 2) + (instability * 20);
}

export function calculateHealthScore(files: FileMetric[], thresholds: AnalysisThresholds): number {
    let score = 100;

    for (const f of files) {
        if (f.loc > thresholds.loc) score -= 1;
        if (f.complexity > thresholds.complexity) score -= 1;
        if (f.fanOut > thresholds.fanOut) score -= 1;
    }

    return Math.max(0, Math.min(100, score));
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

export function calculateExcessSeverity(value: number, threshold: number): number {
    if (threshold <= 0 || value <= threshold) {
        return 0;
    }
    return Math.min(3, (value - threshold) / threshold);
}

export function classifyHotspot(
    file: FileMetric,
    thresholds: AnalysisThresholds,
    medianCentrality: number
): HotspotCategory {
    if (file.isDeadFile) {
        return 'deletion-candidate';
    }
    const breachesThreshold =
        file.complexity > thresholds.complexity ||
        file.loc > thresholds.loc ||
        file.fanOut > thresholds.fanOut;
    if (breachesThreshold || (file.score > 50 && ((file.centrality ?? 0) >= medianCentrality || file.fanIn > 0))) {
        return 'active-hotspot';
    }
    if (file.complexity <= thresholds.complexity && file.fanIn >= 5) {
        return 'stability-hub';
    }
    return 'normal';
}

export interface MaintainabilityOptions {
    deadCodeReport?: DeadCodeReport;
    debtEvaluation?: ArchitectureDebtAnalysis;
}

export function calculateMaintainability(
    files: FileMetric[],
    thresholds: AnalysisThresholds,
    options: MaintainabilityOptions = {}
): MaintainabilitySummary {
    const n = files.length;
    if (n === 0) {
        return {
            score: 100,
            dimensions: {
                complexitySeverity: 0,
                locSeverity: 0,
                couplingSeverity: 0,
            },
            counts: {
                activeHotspots: 0,
                deletionCandidates: 0,
                stabilityHubs: 0,
            },
        };
    }

    let sumComplexity = 0;
    let scannedCount = 0;
    let sumLoc = 0;
    let sumCoupling = 0;
    let activeHotspots = 0;
    let deletionCandidates = 0;
    let stabilityHubs = 0;

    for (const f of files) {
        if (f.scanned) {
            sumComplexity += calculateExcessSeverity(f.complexity, thresholds.complexity);
            scannedCount += 1;
        }
        sumLoc += calculateExcessSeverity(f.loc, thresholds.loc);
        sumCoupling += calculateExcessSeverity(f.fanOut, thresholds.fanOut);
        if (f.hotspotCategory === 'active-hotspot') activeHotspots += 1;
        else if (f.hotspotCategory === 'deletion-candidate') deletionCandidates += 1;
        else if (f.hotspotCategory === 'stability-hub') stabilityHubs += 1;
    }

    const complexitySeverity = scannedCount > 0 ? parseFloat((sumComplexity / scannedCount).toFixed(3)) : 0;
    const locSeverity = parseFloat((sumLoc / n).toFixed(3));
    const couplingSeverity = parseFloat((sumCoupling / n).toFixed(3));

    const weightedTerms: { weight: number; penalty: number }[] = [
        { weight: 0.35, penalty: Math.min(100, complexitySeverity * 100) },
        { weight: 0.25, penalty: Math.min(100, locSeverity * 100) },
        { weight: 0.20, penalty: Math.min(100, couplingSeverity * 100) },
    ];

    let deadCodeRatio: number | undefined;
    if (options.deadCodeReport && options.deadCodeReport.analyzer.status === 'measured') {
        const dc = options.deadCodeReport.summary;
        const perFile = options.deadCodeReport.perFileCounts;
        const hasPerFileEntries = Object.keys(perFile).length > 0;
        let weightedDeadFiles = 0;
        if (hasPerFileEntries) {
            for (const f of files) {
                const entry = perFile[f.file];
                if (!entry) continue;
                if (entry.unusedFile) {
                    weightedDeadFiles += 1;
                } else if (entry.unusedExports > 0 || entry.unusedTypes > 0) {
                    weightedDeadFiles += 0.25;
                }
            }
        } else {
            weightedDeadFiles = dc.unusedFiles;
        }
        deadCodeRatio = parseFloat(Math.min(1, weightedDeadFiles / n).toFixed(3));
        weightedTerms.push({ weight: 0.10, penalty: deadCodeRatio * 100 });
    }

    let architectureDebtCount: number | undefined;
    if (options.debtEvaluation) {
        architectureDebtCount = options.debtEvaluation.newViolationCount + options.debtEvaluation.existingDebtCount;
        const effectiveDebt = options.debtEvaluation.newViolationCount * 2 + options.debtEvaluation.existingDebtCount;
        const debtPenalty = Math.min(100, (effectiveDebt / n) * 100);
        weightedTerms.push({ weight: 0.10, penalty: debtPenalty });
    }

    const totalWeight = weightedTerms.reduce((acc, term) => acc + term.weight, 0);
    const weightedPenalty = weightedTerms.reduce((acc, term) => acc + (term.weight / totalWeight) * term.penalty, 0);
    const score = parseFloat(Math.max(0, Math.min(100, 100 - weightedPenalty)).toFixed(1));

    return {
        score,
        dimensions: {
            complexitySeverity,
            locSeverity,
            couplingSeverity,
            ...(deadCodeRatio !== undefined ? { deadCodeRatio } : {}),
            ...(architectureDebtCount !== undefined ? { architectureDebtCount } : {}),
        },
        counts: {
            activeHotspots,
            deletionCandidates,
            stabilityHubs,
        },
    };
}

export interface NamespaceMetric {
    folder: string;
    moduleCount: number;
    afferentCoupling: number;
    efferentCoupling: number;
    instability: number;
}

export function resolveNamespace(filePath: string): string {
    const parts = filePath.split('/');
    if (parts.length <= 1) {
        return parts[0];
    }
    // E.g. "src/App.tsx" -> "src"
    if (parts.length === 2) {
        return parts[0];
    }
    // E.g. "src/features/visualization/store.ts" -> "src/features/visualization"
    if (parts[0] === 'src' && parts[1] === 'features' && parts.length >= 3) {
        return `src/features/${parts[2]}`;
    }
    return `${parts[0]}/${parts[1]}`;
}

export function calculateNamespaceMetrics(modules: DependencyCruiserModule[]): NamespaceMetric[] {
    const folderModulesMap = new Map<string, Set<string>>();
    const moduleToFolderMap = new Map<string, string>();

    for (const m of modules) {
        if (m.source.startsWith('node_modules/') || m.source.startsWith('node:')) {
            continue;
        }
        const folder = resolveNamespace(m.source);
        if (!folderModulesMap.has(folder)) {
            folderModulesMap.set(folder, new Set());
        }
        folderModulesMap.get(folder)!.add(m.source);
        moduleToFolderMap.set(m.source, folder);
    }

    const folderAfferentMap = new Map<string, Set<string>>();
    const folderEfferentMap = new Map<string, Set<string>>();

    for (const folder of folderModulesMap.keys()) {
        folderAfferentMap.set(folder, new Set());
        folderEfferentMap.set(folder, new Set());
    }

    for (const m of modules) {
        const sourceFolder = moduleToFolderMap.get(m.source);
        if (!sourceFolder) continue;

        for (const dep of m.dependencies) {
            const targetFolder = moduleToFolderMap.get(dep.resolved);
            if (targetFolder && targetFolder !== sourceFolder) {
                folderEfferentMap.get(sourceFolder)?.add(dep.resolved);
                folderAfferentMap.get(targetFolder)?.add(m.source);
            }
        }
    }

    const result: NamespaceMetric[] = [];
    for (const [folder, modSet] of folderModulesMap.entries()) {
        const ca = folderAfferentMap.get(folder)?.size || 0;
        const ce = folderEfferentMap.get(folder)?.size || 0;
        const instability = (ca + ce === 0) ? 0 : parseFloat((ce / (ca + ce)).toFixed(3));

        result.push({
            folder,
            moduleCount: modSet.size,
            afferentCoupling: ca,
            efferentCoupling: ce,
            instability
        });
    }

    return result.sort((a, b) => a.folder.localeCompare(b.folder));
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
