import type { HotspotCategory } from '../schema/complexity-metrics';
import type { DeadCodeReport } from '../schema/dead-code';
import type { MaintainabilitySummary } from '../schema/manifest';

export interface ScoringFileMetric {
    file: string;
    loc: number;
    complexity: number;
    fanIn: number;
    fanOut: number;
    instability: number;
    score: number;
    scanned: boolean;
    centrality?: number;
    deadCodeFindings?: number;
    isDeadFile?: boolean;
    hotspotCategory?: HotspotCategory;
}

export interface ScoringThresholds {
    loc: number;
    complexity: number;
    fanOut: number;
}

export interface ScoringDebtEvaluation {
    newViolationCount: number;
    existingDebtCount: number;
}

export interface MaintainabilityOptions {
    deadCodeReport?: DeadCodeReport;
    debtEvaluation?: ScoringDebtEvaluation;
}

export interface NamespaceMetric {
    folder: string;
    moduleCount: number;
    afferentCoupling: number;
    efferentCoupling: number;
    instability: number;
}

export interface NamespaceEdgeModule {
    source: string;
    dependencies: ReadonlyArray<{ resolved: string }>;
}

export const DEFAULT_ANALYSIS_THRESHOLDS: ScoringThresholds = {
    loc: 300,
    complexity: 10,
    fanOut: 15,
};

export function calculateInstability(fanIn: number, fanOut: number): number {
    if (fanIn + fanOut === 0) {
        return 0;
    }
    return fanOut / (fanIn + fanOut);
}

export function calculateScore(loc: number, complexity: number, fanOut: number, instability: number): number {
    return (loc / 10) + (complexity * 2) + (fanOut * 2) + (instability * 20);
}

export function calculateHealthScore(files: ScoringFileMetric[], thresholds: ScoringThresholds): number {
    let score = 100;

    for (const f of files) {
        if (f.loc > thresholds.loc) score -= 1;
        if (f.complexity > thresholds.complexity) score -= 1;
        if (f.fanOut > thresholds.fanOut) score -= 1;
    }

    return Math.max(0, Math.min(100, score));
}

export function calculateExcessSeverity(value: number, threshold: number): number {
    if (threshold <= 0 || value <= threshold) {
        return 0;
    }
    return Math.min(3, (value - threshold) / threshold);
}

export function classifyHotspot(
    file: ScoringFileMetric,
    thresholds: ScoringThresholds,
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

function computeDeadCodeRatio(files: ScoringFileMetric[], deadCodeReport: DeadCodeReport): number {
    const n = files.length;
    if (n === 0) return 0;

    const perFile = deadCodeReport.perFileCounts;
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
        weightedDeadFiles = deadCodeReport.summary.unusedFiles;
    }

    return parseFloat(Math.min(1, weightedDeadFiles / n).toFixed(3));
}

export function calculateMaintainability(
    files: ScoringFileMetric[],
    thresholds: ScoringThresholds,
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
        deadCodeRatio = computeDeadCodeRatio(files, options.deadCodeReport);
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

export function resolveNamespace(filePath: string): string {
    const parts = filePath.split('/');
    if (parts.length <= 1) {
        return parts[0];
    }
    if (parts.length === 2) {
        return parts[0];
    }
    if (parts[0] === 'src' && parts[1] === 'features' && parts.length >= 3) {
        return `src/features/${parts[2]}`;
    }
    return `${parts[0]}/${parts[1]}`;
}

export function calculateNamespaceMetrics(modules: ReadonlyArray<NamespaceEdgeModule>): NamespaceMetric[] {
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
