import type { HotspotCategory } from '../../schema/complexity-metrics';
import type { MaintainabilitySummary } from '../../schema/manifest';

export interface FileMetric {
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

export interface AnalysisThresholds {
    loc: number;
    complexity: number;
    fanOut: number;
    instabilityMin?: number;
    instabilityMax?: number;
}

export interface AnalysisResult {
    files: FileMetric[];
    healthScore: number;
    maintainability?: MaintainabilitySummary;
    topByScore: FileMetric[];
    topByComplexity: FileMetric[];
    skippedCount: number;
    unmeasuredFiles: string[];
}

export interface EslintMessage {
    ruleId: string;
    message: string;
    fatal?: boolean;
}

export interface EslintResult {
    filePath: string;
    messages: EslintMessage[];
    ignored?: boolean;
}

export interface EslintFileComplexity {
    complexity: number;
    scanned: boolean;
}

export interface DependencyCruiserDependency {
    resolved: string;
    valid?: boolean;
}

export interface DependencyCruiserModule {
    source: string;
    dependencies: DependencyCruiserDependency[];
    dependents: string[];
}

export class ValidationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ValidationError';
    }
}
