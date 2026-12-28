import { describe, it, expect } from 'vitest';
import {
    calculateMetrics,
    calculateInstability,
    calculateScore,
    calculateHealthScore,
    calculateNamespaceMetrics,
    calculateModulePageRank,
    calculateExcessSeverity,
    classifyHotspot,
    calculateMaintainability
} from './calculate-metrics';
import { createEmptyDeadCodeReport } from './knip-adapter';
import type { FileMetric, AnalysisThresholds, DependencyCruiserModule } from './models';

describe('calculate-metrics', () => {
    describe('calculateInstability', () => {
        it('should return 0 when fanIn and fanOut are 0', () => {
            expect(calculateInstability(0, 0)).toBe(0);
        });

        it('should return 1 when fanIn is 0 and fanOut > 0', () => {
            expect(calculateInstability(0, 5)).toBe(1);
        });

        it('should return 0 when fanIn > 0 and fanOut is 0', () => {
            expect(calculateInstability(5, 0)).toBe(0);
        });

        it('should correctly calculate instability', () => {
            expect(calculateInstability(2, 3)).toBe(3 / 5);
        });
    });

    describe('calculateScore', () => {
        it('should calculate compound score correctly', () => {
            // (LOC / 10) + (Complexity * 2) + (FanOut * 2) + (Instability * 20)
            const score = calculateScore(100, 5, 2, 0.5);
            // (10) + (10) + (4) + (10) = 34
            expect(score).toBe(34);
        });
    });

    describe('calculateHealthScore', () => {
        const thresholds: AnalysisThresholds = {
            loc: 300,
            complexity: 10,
            fanOut: 15
        };

        it('should return 100 for files within thresholds', () => {
            const files: FileMetric[] = [
                { file: 'a.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 5, instability: 0.5, score: 0, scanned: true }
            ];
            expect(calculateHealthScore(files, thresholds)).toBe(100);
        });

        it('should deduct 1 point for each threshold exceeded', () => {
            const files: FileMetric[] = [
                { file: 'a.ts', loc: 301, complexity: 5, fanIn: 1, fanOut: 5, instability: 0.5, score: 0, scanned: true },
                { file: 'b.ts', loc: 100, complexity: 11, fanIn: 1, fanOut: 5, instability: 0.5, score: 0, scanned: true },
                { file: 'c.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 16, instability: 0.5, score: 0, scanned: true }
            ];
            expect(calculateHealthScore(files, thresholds)).toBe(97);
        });

        it('should not deduct points if equal to threshold', () => {
            const files: FileMetric[] = [
                { file: 'a.ts', loc: 300, complexity: 10, fanIn: 1, fanOut: 15, instability: 0.5, score: 0, scanned: true }
            ];
            expect(calculateHealthScore(files, thresholds)).toBe(100);
        });

        it('should clamp health score between 0 and 100', () => {
            const files: FileMetric[] = Array(150).fill({ file: 'a.ts', loc: 400, complexity: 5, fanIn: 1, fanOut: 5, instability: 0.5, score: 0, scanned: true }) as FileMetric[];
            expect(calculateHealthScore(files, thresholds)).toBe(0);
        });
    });

    describe('calculateNamespaceMetrics', () => {
        it('should calculate folder coupling and instability correctly', () => {
            const mods: DependencyCruiserModule[] = [
                {
                    source: 'src/features/visualization/a.ts',
                    dependencies: [{ resolved: 'src/components/b.ts' }],
                    dependents: []
                },
                {
                    source: 'src/components/b.ts',
                    dependencies: [],
                    dependents: ['src/features/visualization/a.ts']
                }
            ];

            const ns = calculateNamespaceMetrics(mods);
            expect(ns).toHaveLength(2);

            const components = ns.find(n => n.folder === 'src/components');
            expect(components?.moduleCount).toBe(1);
            expect(components?.afferentCoupling).toBe(1); // src/features/visualization/a.ts depends on it
            expect(components?.efferentCoupling).toBe(0);
            expect(components?.instability).toBe(0);

            const features = ns.find(n => n.folder === 'src/features/visualization');
            expect(features?.moduleCount).toBe(1);
            expect(features?.afferentCoupling).toBe(0);
            expect(features?.efferentCoupling).toBe(1); // depends on src/components/b.ts
            expect(features?.instability).toBe(1);
        });
    });

    describe('calculateMetrics', () => {
        const thresholds: AnalysisThresholds = {
            loc: 300,
            complexity: 10,
            fanOut: 15
        };

        const modules: DependencyCruiserModule[] = [
            { source: 'src/a.ts', dependencies: [], dependents: [] },
            { source: 'src/b.ts', dependencies: [{ resolved: 'src/a.ts' }], dependents: [] },
            { source: 'src/a.test.ts', dependencies: [], dependents: [] },
            { source: 'src/types.d.ts', dependencies: [], dependents: [] },
            { source: 'src/styles.css', dependencies: [], dependents: [] },
            { source: 'src/data.json', dependencies: [], dependents: [] },
            { source: 'other/c.ts', dependencies: [], dependents: [] },
            { source: 'src-old/a.ts', dependencies: [], dependents: [] }
        ];

        const locMap: Record<string, number> = {
            'src/a.ts': 100,
            'src/b.ts': 200,
            'src/a.test.ts': 50,
            'src/types.d.ts': 20,
            'src/styles.css': 30,
            'src/data.json': 40,
            'other/c.ts': 100,
            'src-old/a.ts': 100
        };

        const complexityMap = {
            'src/a.ts': { complexity: 5, scanned: true },
            'src/b.ts': { complexity: 15, scanned: true }
        };

        it('should filter out non-TypeScript files, test files, .d.ts files, and non-source files correctly handling path boundaries', () => {
            const result = calculateMetrics(modules, locMap, complexityMap, thresholds, 'src');

            expect(result.files.length).toBe(2); // src/a.ts and src/b.ts
            expect(result.files.map(f => f.file)).toEqual(['src/a.ts', 'src/b.ts']);
            expect(result.files.map(f => f.file)).not.toContain('src/styles.css');
            expect(result.files.map(f => f.file)).not.toContain('src/data.json');
            expect(result.files.map(f => f.file)).not.toContain('src-old/a.ts');
        });

        it('should correctly sort files by score and complexity', () => {
             const result = calculateMetrics(modules, locMap, complexityMap, thresholds, 'src');

             expect(result.topByScore[0].file).toBe('src/b.ts');
             expect(result.topByComplexity[0].file).toBe('src/b.ts');
        });

        it('should identify unmeasured files when missing from complexity map', () => {
             const result = calculateMetrics([{ source: 'src/a.ts', dependencies: [], dependents: [] }], {'src/a.ts': 100}, {}, thresholds, 'src');
             expect(result.files[0].complexity).toBe(0);
             expect(result.files[0].scanned).toBe(false);
             expect(result.skippedCount).toBe(1);
             expect(result.unmeasuredFiles).toEqual(['src/a.ts']);
        });
    });

    describe('calculateModulePageRank', () => {
        it('assigns higher centrality to hub modules than leaf modules', () => {
            const mods: DependencyCruiserModule[] = [
                { source: 'src/a.ts', dependencies: [{ resolved: 'src/hub.ts' }], dependents: [] },
                { source: 'src/b.ts', dependencies: [{ resolved: 'src/hub.ts' }], dependents: [] },
                { source: 'src/c.ts', dependencies: [{ resolved: 'src/hub.ts' }], dependents: [] },
                { source: 'src/hub.ts', dependencies: [], dependents: ['src/a.ts', 'src/b.ts', 'src/c.ts'] }
            ];
            const ranks = calculateModulePageRank(mods);
            expect(ranks['src/hub.ts']).toBeGreaterThan(ranks['src/a.ts']);
        });
    });

    describe('calculateExcessSeverity and calculateMaintainability', () => {
        const thresholds: AnalysisThresholds = { loc: 300, complexity: 10, fanOut: 15 };

        it('scales severity by magnitude above threshold and caps at 3', () => {
            expect(calculateExcessSeverity(10, 10)).toBe(0);
            expect(calculateExcessSeverity(11, 10)).toBeCloseTo(0.1, 5);
            expect(calculateExcessSeverity(90, 10)).toBe(3);
            expect(calculateExcessSeverity(90, 10)).toBeGreaterThan(calculateExcessSeverity(11, 10));
        });

        it('penalizes severe complexity more than mild threshold breaches and incorporates dead-code & debt', () => {
            const mild: FileMetric[] = [
                { file: 'a.ts', loc: 100, complexity: 11, fanIn: 1, fanOut: 2, instability: 0.67, score: 37.4, scanned: true, hotspotCategory: 'active-hotspot' }
            ];
            const severe: FileMetric[] = [
                { file: 'a.ts', loc: 100, complexity: 40, fanIn: 1, fanOut: 2, instability: 0.67, score: 95.4, scanned: true, hotspotCategory: 'active-hotspot' }
            ];

            const mildSummary = calculateMaintainability(mild, thresholds);
            const severeSummary = calculateMaintainability(severe, thresholds);

            expect(mildSummary.score).toBeGreaterThan(severeSummary.score);
            expect(severeSummary.dimensions.complexitySeverity).toBeGreaterThan(mildSummary.dimensions.complexitySeverity);

            const dc = createEmptyDeadCodeReport({ version: '6.59.0', status: 'measured', configSource: 'fallback' });
            dc.summary.unusedFiles = 1;
            dc.summary.affectedFiles = 1;
            const withDeadCode = calculateMaintainability(mild, thresholds, { deadCodeReport: dc });
            expect(withDeadCode.score).toBeLessThan(mildSummary.score);
            expect(withDeadCode.dimensions.deadCodeRatio).toBe(1);
        });

        it('classifies deletion-candidate, active-hotspot, stability-hub, and normal files', () => {
            expect(classifyHotspot(
                { file: 'dead.ts', loc: 200, complexity: 15, fanIn: 0, fanOut: 2, instability: 1, score: 54, scanned: true, isDeadFile: true },
                thresholds,
                0.1
            )).toBe('deletion-candidate');

            expect(classifyHotspot(
                { file: 'hot.ts', loc: 250, complexity: 18, fanIn: 3, fanOut: 6, instability: 0.67, score: 86, scanned: true, centrality: 0.25 },
                thresholds,
                0.1
            )).toBe('active-hotspot');

            expect(classifyHotspot(
                { file: 'hub.ts', loc: 80, complexity: 3, fanIn: 7, fanOut: 1, instability: 0.13, score: 18.6, scanned: true, centrality: 0.3 },
                thresholds,
                0.1
            )).toBe('stability-hub');

            expect(classifyHotspot(
                { file: 'ok.ts', loc: 40, complexity: 2, fanIn: 1, fanOut: 1, instability: 0.5, score: 16, scanned: true, centrality: 0.05 },
                thresholds,
                0.1
            )).toBe('normal');
        });

        it('excludes unmeasured files from complexitySeverity denominator and keeps hygiene-only findings out of deletion-candidate', () => {
            const withUnmeasured: FileMetric[] = [
                { file: 'a.ts', loc: 100, complexity: 20, fanIn: 1, fanOut: 2, instability: 0.67, score: 55.4, scanned: true, hotspotCategory: 'active-hotspot' },
                { file: 'b.ts', loc: 100, complexity: 0, fanIn: 1, fanOut: 2, instability: 0.67, score: 15.4, scanned: false, hotspotCategory: 'normal' }
            ];
            const summary = calculateMaintainability(withUnmeasured, thresholds);
            expect(summary.dimensions.complexitySeverity).toBe(1);

            const dc = createEmptyDeadCodeReport({ version: '6.59.0', status: 'measured', configSource: 'fallback' });
            dc.perFileCounts['src/hot.ts'] = {
                unusedFile: false,
                unusedExports: 0,
                unusedTypes: 0,
                unlistedDependencies: 1,
                unresolvedImports: 1,
            };
            const res = calculateMetrics(
                [{ source: 'src/hot.ts', dependencies: [], dependents: ['src/caller.ts'] }],
                { 'src/hot.ts': 250 },
                { 'src/hot.ts': { complexity: 18, scanned: true } },
                thresholds,
                'src',
                { deadCodeReport: dc }
            );
            expect(res.files[0].hotspotCategory).toBe('active-hotspot');
        });

        it('keeps actively imported files with unused exports, small leaf files, and threshold-breaching entry points calibrated', () => {
            // Actively imported complex file with unused exports is an active-hotspot, not a deletion-candidate
            expect(classifyHotspot(
                { file: 'src/cli/analyze/architecture-debt.ts', loc: 216, complexity: 24, fanIn: 4, fanOut: 1, instability: 0.2, score: 75.6, scanned: true, centrality: 0.0135, isDeadFile: false, deadCodeFindings: 2 },
                thresholds,
                0.0085
            )).toBe('active-hotspot');

            // Small low-complexity leaf component with score >= 20 from instability alone is normal
            expect(classifyHotspot(
                { file: 'src/components/mode-toggle.tsx', loc: 38, complexity: 1, fanIn: 1, fanOut: 3, instability: 0.75, score: 26.8, scanned: true, centrality: 0.008 },
                thresholds,
                0.0085
            )).toBe('normal');

            // Threshold-breaching entry point (fanIn === 0, low centrality) is still an active-hotspot
            expect(classifyHotspot(
                { file: 'src/cli/index.ts', loc: 121, complexity: 13, fanIn: 0, fanOut: 18, instability: 1, score: 94.1, scanned: true, centrality: 0.0067 },
                thresholds,
                0.0085
            )).toBe('active-hotspot');
        });

        it('scopes deadCodeRatio to measured files and weights export/type findings below dead files', () => {
            const files: FileMetric[] = [
                { file: 'src/a.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 1, instability: 0.5, score: 22, scanned: true, hotspotCategory: 'normal' },
                { file: 'src/b.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 1, instability: 0.5, score: 22, scanned: true, hotspotCategory: 'normal' },
                { file: 'src/c.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 1, instability: 0.5, score: 22, scanned: true, hotspotCategory: 'normal' },
                { file: 'src/d.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 1, instability: 0.5, score: 22, scanned: true, hotspotCategory: 'normal' },
            ];
            const dc = createEmptyDeadCodeReport({ version: '6.59.0', status: 'measured', configSource: 'fallback' });
            dc.perFileCounts['src/a.ts'] = { unusedFile: true, unusedExports: 0, unusedTypes: 0, unlistedDependencies: 0, unresolvedImports: 0 };
            dc.perFileCounts['src/b.ts'] = { unusedFile: false, unusedExports: 3, unusedTypes: 1, unlistedDependencies: 0, unresolvedImports: 0 };
            dc.perFileCounts['src/c.ts'] = { unusedFile: false, unusedExports: 0, unusedTypes: 0, unlistedDependencies: 1, unresolvedImports: 0 };
            dc.perFileCounts['tests/smoke.test.ts'] = { unusedFile: false, unusedExports: 0, unusedTypes: 0, unlistedDependencies: 1, unresolvedImports: 0 };
            dc.summary.unusedFiles = 1;
            dc.summary.unusedExports = 3;
            dc.summary.unusedTypes = 1;
            dc.summary.unlistedDependencies = 2;
            dc.summary.affectedFiles = 4;

            const summary = calculateMaintainability(files, thresholds, { deadCodeReport: dc });
            // (1.0 for src/a.ts + 0.25 for src/b.ts + 0 for hygiene-only src/c.ts and out-of-scope test) / 4 = 0.3125 -> 0.313
            expect(summary.dimensions.deadCodeRatio).toBe(0.313);
        });
    });
});
