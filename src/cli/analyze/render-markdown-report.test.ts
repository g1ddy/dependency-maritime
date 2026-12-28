import { describe, it, expect } from 'vitest';
import { renderMarkdownReport } from './render-markdown-report';
import type { AnalysisResult, AnalysisThresholds } from './models';

describe('render-markdown-report', () => {
    it('should generate a deterministic markdown report', () => {
        const thresholds: AnalysisThresholds = {
            loc: 300,
            complexity: 10,
            fanOut: 15
        };

        const result: AnalysisResult = {
            files: [
                { file: 'src/a.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 5, instability: 0.5, score: 34, scanned: true }
            ],
            healthScore: 100,
            topByScore: [
                { file: 'src/a.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 5, instability: 0.5, score: 34, scanned: true }
            ],
            topByComplexity: [
                { file: 'src/a.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 5, instability: 0.5, score: 34, scanned: true }
            ],
            skippedCount: 0,
            unmeasuredFiles: []
        };

        const reportDate = new Date('2024-01-01T00:00:00.000Z');
        const markdown = renderMarkdownReport(result, thresholds, reportDate);

        expect(markdown).toContain('## 🚨 Automated Complexity Report');
        expect(markdown).toContain('**Last Updated:** 2024-01-01');
        expect(markdown).toContain('### 🏥 Repository Health Score: **100.0 / 100**');
        expect(markdown).toContain('*   **Total Graph Files**: 1');
        expect(markdown).toContain('*   **Measured Files**: 1');
        expect(markdown).toContain('*   **Unmeasured Files**: 0');

        // Check for threshold inclusion in explanation
        expect(markdown).toContain(`LOC > ${thresholds.loc}`);
        expect(markdown).toContain(`Complexity > ${thresholds.complexity}`);
        expect(markdown).toContain(`Fan-Out > ${thresholds.fanOut}`);

        // Check for table content
        expect(markdown).toContain('| `src/a.ts` | **34** | 100 | 5 | 5 | 0.5 |');
        expect(markdown).toContain('| `src/a.ts` | **5** | 100 |');
    });

    it('should correctly escape markdown characters in file paths', () => {
        const result: AnalysisResult = {
            files: [],
            healthScore: 100,
            topByScore: [
                { file: 'src/_internal_/a.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 5, instability: 0.5, score: 34, scanned: true }
            ],
            topByComplexity: [],
            skippedCount: 0,
            unmeasuredFiles: []
        };
        const thresholds: AnalysisThresholds = { loc: 300, complexity: 10, fanOut: 15 };
        const reportDate = new Date('2024-01-01T00:00:00.000Z');

        const markdown = renderMarkdownReport(result, thresholds, reportDate);
        expect(markdown).toContain('| `src/\\_internal\\_/a.ts` | **34** | 100 | 5 | 5 | 0.5 |');
    });

    it('should render skipped/unmeasured section when skipped files exist', () => {
        const thresholds: AnalysisThresholds = { loc: 300, complexity: 10, fanOut: 15 };
        const result: AnalysisResult = {
            files: [
                { file: 'src/a.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 5, instability: 0.5, score: 34, scanned: true },
                { file: 'src/stale.ts', loc: 0, complexity: 0, fanIn: 0, fanOut: 0, instability: 0, score: 0, scanned: false }
            ],
            healthScore: 100,
            topByScore: [
                { file: 'src/a.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 5, instability: 0.5, score: 34, scanned: true }
            ],
            topByComplexity: [
                { file: 'src/a.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 5, instability: 0.5, score: 34, scanned: true }
            ],
            skippedCount: 1,
            unmeasuredFiles: ['src/stale.ts']
        };

        const markdown = renderMarkdownReport(result, thresholds, new Date('2024-01-01T00:00:00.000Z'));
        expect(markdown).toContain('*   **Total Graph Files**: 2');
        expect(markdown).toContain('*   **Measured Files**: 1');
        expect(markdown).toContain('*   **Unmeasured Files**: 1');
        expect(markdown).toContain('### ⚠️ Skipped / Unmeasured Files (1)');
        expect(markdown).toContain('- `src/stale.ts`');
    });

    it('should render indirectly referenced dependencies section when present in dead-code report', () => {
        const thresholds: AnalysisThresholds = { loc: 300, complexity: 10, fanOut: 15 };
        const result: AnalysisResult = {
            files: [
                { file: 'src/a.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 2, instability: 0.67, score: 37.4, scanned: true }
            ],
            healthScore: 100,
            topByScore: [
                { file: 'src/a.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 2, instability: 0.67, score: 37.4, scanned: true }
            ],
            topByComplexity: [
                { file: 'src/a.ts', loc: 100, complexity: 5, fanIn: 1, fanOut: 2, instability: 0.67, score: 37.4, scanned: true }
            ],
            skippedCount: 0,
            unmeasuredFiles: []
        };

        const markdown = renderMarkdownReport(
            result,
            thresholds,
            new Date('2024-01-01T00:00:00.000Z'),
            undefined,
            undefined,
            undefined,
            {
                schemaVersion: '1.0.0',
                analyzer: { name: 'knip', version: '6.59.0', status: 'measured', configSource: 'discovered' },
                summary: {
                    unusedFiles: 0,
                    unusedExports: 0,
                    unusedTypes: 0,
                    unusedDependencies: 0,
                    unlistedDependencies: 0,
                    unresolvedImports: 0,
                    affectedFiles: 0,
                },
                unusedFiles: [],
                unusedExports: [],
                unusedTypes: [],
                unusedDependencies: [],
                indirectlyReferencedDependencies: [
                    {
                        name: 'web-worker',
                        packageFile: 'package.json',
                        isDev: true,
                        referencedBy: ['elkjs (lib/main.js)'],
                    },
                ],
                unlistedDependencies: [],
                unresolvedImports: [],
                perFileCounts: {},
            }
        );

        expect(markdown).toContain('**Indirectly Referenced Dependencies (verify before removing):**');
        expect(markdown).toContain('- `web-worker` (devDependency in `package.json` — referenced by `elkjs (lib/main.js)`)');
    });
});
