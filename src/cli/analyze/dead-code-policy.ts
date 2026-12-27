import * as fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import type { DeadCodeReport } from '../../schema/dead-code';
import { ValidationError } from './models';

export const DeadCodeBaselineSchema = z.object({
    version: z.string().optional().default('1.0.0'),
    generatedAt: z.string().optional(),
    findings: z.array(z.string()),
});

export type DeadCodeBaseline = z.infer<typeof DeadCodeBaselineSchema>;

export interface DeadCodePolicyEvaluation {
    baselineCount: number;
    existingCount: number;
    newCount: number;
    resolvedCount: number;
    newFindings: string[];
}

export interface DeadCodePolicyOptions {
    baselinePath?: string;
    writeBaselinePath?: string;
    failOnNewDeadCode?: boolean;
    failOnUnresolvedImports?: boolean;
    failOnUnlistedDeps?: boolean;
    workingDir?: string;
}

export function getDeadCodeFingerprints(report: DeadCodeReport): string[] {
    const fingerprints = new Set<string>();
    for (const file of report.unusedFiles) {
        fingerprints.add(`unused-file::${file}`);
    }
    for (const exp of report.unusedExports) {
        fingerprints.add(`unused-export::${exp.file}::${exp.symbol}`);
    }
    for (const typeExp of report.unusedTypes) {
        fingerprints.add(`unused-type::${typeExp.file}::${typeExp.symbol}`);
    }
    for (const dep of report.unusedDependencies) {
        fingerprints.add(`unused-dep::${dep.packageFile}::${dep.name}`);
    }
    for (const unlisted of report.unlistedDependencies) {
        fingerprints.add(`unlisted-dep::${unlisted.file}::${unlisted.name}`);
    }
    for (const unresolved of report.unresolvedImports) {
        fingerprints.add(`unresolved::${unresolved.file}::${unresolved.specifier}`);
    }
    return Array.from(fingerprints).sort((a, b) => a.localeCompare(b));
}

export async function readDeadCodeBaseline(
    baselinePath: string,
    cwd: string = process.cwd()
): Promise<DeadCodeBaseline> {
    const absPath = path.resolve(cwd, baselinePath);
    if (!existsSync(absPath)) {
        throw new ValidationError(`Dead-code baseline file not found at ${baselinePath}`);
    }

    try {
        const raw = await fs.readFile(absPath, 'utf8');
        const parsed: unknown = JSON.parse(raw);
        const result = DeadCodeBaselineSchema.safeParse(parsed);
        if (!result.success) {
            throw new ValidationError(`Invalid dead-code baseline format in ${baselinePath}: ${result.error.message}`);
        }
        return result.data;
    } catch (err: unknown) {
        if (err instanceof ValidationError) throw err;
        const message = err instanceof Error ? err.message : String(err);
        throw new ValidationError(`Failed to parse dead-code baseline at ${baselinePath}: ${message}`);
    }
}

export async function writeDeadCodeBaseline(
    baselinePath: string,
    report: DeadCodeReport,
    cwd: string = process.cwd()
): Promise<void> {
    const absPath = path.resolve(cwd, baselinePath);
    await fs.mkdir(path.dirname(absPath), { recursive: true });
    const data: DeadCodeBaseline = {
        version: '1.0.0',
        generatedAt: new Date().toISOString(),
        findings: getDeadCodeFingerprints(report),
    };
    await fs.writeFile(absPath, JSON.stringify(data, null, 2), 'utf8');
}

export async function evaluateDeadCodePolicy(
    report: DeadCodeReport,
    options: DeadCodePolicyOptions = {}
): Promise<DeadCodePolicyEvaluation | undefined> {
    const cwd = options.workingDir ? path.resolve(options.workingDir) : process.cwd();

    if (report.analyzer.status === 'failed') {
        throw new ValidationError(
            `Dead-code analysis failed (${report.analyzer.name}): ${report.analyzer.error ?? 'Unknown error'}`
        );
    }

    if (options.failOnUnresolvedImports && report.summary.unresolvedImports > 0) {
        throw new ValidationError(
            `Analysis failed because ${report.summary.unresolvedImports} unresolved import(s) were detected (--fail-on-unresolved-imports).`
        );
    }

    if (options.failOnUnlistedDeps && report.summary.unlistedDependencies > 0) {
        throw new ValidationError(
            `Analysis failed because ${report.summary.unlistedDependencies} unlisted dependency/dependencies were detected (--fail-on-unlisted-deps).`
        );
    }

    let evaluation: DeadCodePolicyEvaluation | undefined;
    if (options.baselinePath) {
        const baseline = await readDeadCodeBaseline(options.baselinePath, cwd);
        const baselineSet = new Set(baseline.findings);
        const currentFingerprints = getDeadCodeFingerprints(report);
        const currentSet = new Set(currentFingerprints);

        const newFindings = currentFingerprints.filter(fp => !baselineSet.has(fp));
        const existingCount = currentFingerprints.filter(fp => baselineSet.has(fp)).length;
        const resolvedCount = baseline.findings.filter(fp => !currentSet.has(fp)).length;

        evaluation = {
            baselineCount: baseline.findings.length,
            existingCount,
            newCount: newFindings.length,
            resolvedCount,
            newFindings,
        };

        if (options.failOnNewDeadCode && newFindings.length > 0) {
            throw new ValidationError(
                `Analysis failed because ${newFindings.length} new dead-code finding(s) were introduced relative to --dead-code-baseline (--fail-on-new-dead-code).`
            );
        }
    }

    if (options.writeBaselinePath) {
        await writeDeadCodeBaseline(options.writeBaselinePath, report, cwd);
    }

    return evaluation;
}
