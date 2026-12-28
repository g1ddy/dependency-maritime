import { mkdtemp, readFile, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ArchitectureBaselineSchema } from './architecture-debt';
import { evaluateArchitectureAnalysis } from './architecture-analysis';
import { ValidationError } from './models';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'maritime-architecture-analysis-'));
    tempDirs.push(dir);
    return dir;
}

afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('evaluateArchitectureAnalysis', () => {
    const violation = {
        from: 'src/a.ts',
        to: 'src/b.ts',
        rule: { name: 'no-layer-violation', severity: 'error' }
    };

    it('writes an initialization baseline without changing violation semantics', async () => {
        const workingDir = await makeTempDir();
        const result = await evaluateArchitectureAnalysis({
            violations: [violation],
            modules: [],
            writeBaselinePath: '.maritime/baseline.json',
            workingDir
        });

        expect(result.debtEvaluation?.newViolationCount).toBe(1);
        const baselineRaw: unknown = JSON.parse(
            await readFile(path.join(workingDir, '.maritime/baseline.json'), 'utf8')
        );
        const baseline = ArchitectureBaselineSchema.parse(baselineRaw);
        expect(baseline.violations).toEqual([{
            ruleName: 'no-layer-violation',
            severity: 'error',
            from: 'src/a.ts',
            to: 'src/b.ts'
        }]);
    });

    it('fails when fail-on-new-violations observes debt not present in the baseline', async () => {
        const workingDir = await makeTempDir();
        await evaluateArchitectureAnalysis({
            violations: [],
            modules: [],
            writeBaselinePath: '.maritime/baseline.json',
            workingDir
        });

        await expect(evaluateArchitectureAnalysis({
            violations: [violation],
            modules: [],
            baselinePath: '.maritime/baseline.json',
            failOnNewViolations: true,
            workingDir
        })).rejects.toBeInstanceOf(ValidationError);
    });

    it('fails on stale baseline when failOnStaleBaseline is enabled and shrinks baseline when updateBaselineShrinkOnly is enabled', async () => {
        const workingDir = await makeTempDir();
        const secondViolation = {
            from: 'src/c.ts',
            to: 'src/d.ts',
            rule: { name: 'no-layer-violation', severity: 'error' }
        };
        await evaluateArchitectureAnalysis({
            violations: [violation, secondViolation],
            modules: [],
            writeBaselinePath: '.maritime/baseline.json',
            workingDir
        });

        await expect(evaluateArchitectureAnalysis({
            violations: [violation],
            modules: [],
            baselinePath: '.maritime/baseline.json',
            failOnStaleBaseline: true,
            workingDir
        })).rejects.toBeInstanceOf(ValidationError);

        await evaluateArchitectureAnalysis({
            violations: [violation],
            modules: [],
            baselinePath: '.maritime/baseline.json',
            updateBaselineShrinkOnly: true,
            workingDir
        });

        const shrunkRaw: unknown = JSON.parse(
            await readFile(path.join(workingDir, '.maritime/baseline.json'), 'utf8')
        );
        const shrunk = ArchitectureBaselineSchema.parse(shrunkRaw);
        expect(shrunk.violations).toHaveLength(1);
        expect(shrunk.violations[0].from).toBe('src/a.ts');
    });
});
