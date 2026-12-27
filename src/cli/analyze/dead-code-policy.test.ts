import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyDeadCodeReport } from './knip-adapter';
import { evaluateDeadCodePolicy, getDeadCodeFingerprints } from './dead-code-policy';
import { ValidationError } from './models';

const tempDirs: string[] = [];

afterEach(async () => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop()!;
        await fs.rm(dir, { recursive: true, force: true });
    }
});

describe('dead-code-policy', () => {
    it('fails when analyzer status is failed', async () => {
        const report = createEmptyDeadCodeReport({
            version: '6.59.0',
            status: 'failed',
            configSource: 'fallback',
            error: 'knip crashed',
        });
        await expect(evaluateDeadCodePolicy(report)).rejects.toThrow(ValidationError);
    });

    it('writes baseline, computes delta, and enforces fail-on-new-dead-code', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dc-policy-'));
        tempDirs.push(dir);
        const baselinePath = path.join(dir, 'dc-baseline.json');

        const baseReport = createEmptyDeadCodeReport({
            version: '6.59.0',
            status: 'measured',
            configSource: 'fallback',
        });
        baseReport.unusedFiles = ['src/old.ts'];
        baseReport.summary.unusedFiles = 1;

        await evaluateDeadCodePolicy(baseReport, { writeBaselinePath: baselinePath, workingDir: dir });

        const nextReport = createEmptyDeadCodeReport({
            version: '6.59.0',
            status: 'measured',
            configSource: 'fallback',
        });
        nextReport.unusedFiles = ['src/old.ts', 'src/new-dead.ts'];
        nextReport.summary.unusedFiles = 2;

        const evaluation = await evaluateDeadCodePolicy(nextReport, {
            baselinePath,
            workingDir: dir,
        });
        expect(evaluation?.existingCount).toBe(1);
        expect(evaluation?.newCount).toBe(1);
        expect(getDeadCodeFingerprints(nextReport)).toContain('unused-file::src/new-dead.ts');

        await expect(
            evaluateDeadCodePolicy(nextReport, {
                baselinePath,
                failOnNewDeadCode: true,
                workingDir: dir,
            })
        ).rejects.toThrow(ValidationError);
    });

    it('enforces failOnUnresolvedImports and failOnUnlistedDeps independently', async () => {
        const report = createEmptyDeadCodeReport({
            version: '6.59.0',
            status: 'measured',
            configSource: 'fallback',
        });
        report.unresolvedImports = [{ specifier: './missing', file: 'src/a.ts' }];
        report.summary.unresolvedImports = 1;

        await expect(
            evaluateDeadCodePolicy(report, { failOnUnresolvedImports: true })
        ).rejects.toThrow(/unresolved import/);

        report.unresolvedImports = [];
        report.summary.unresolvedImports = 0;
        report.unlistedDependencies = [{ name: 'zod', file: 'src/a.ts' }];
        report.summary.unlistedDependencies = 1;

        await expect(
            evaluateDeadCodePolicy(report, { failOnUnlistedDeps: true })
        ).rejects.toThrow(/unlisted dependency/);
    });
});
