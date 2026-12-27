import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseKnipJsonOutput, resolveKnipConfig, resolveKnipExecutable } from './knip-adapter';
import { ValidationError } from './models';

const tempDirs: string[] = [];

afterEach(async () => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop()!;
        await fs.rm(dir, { recursive: true, force: true });
    }
});

describe('knip-adapter', () => {
    it('parses Knip v6 JSON output into normalized DeadCodeReport', () => {
        const report = parseKnipJsonOutput(
            {
                issues: [
                    {
                        file: 'src/dead.ts',
                        files: [{ name: 'src/dead.ts' }],
                        exports: [],
                        types: [],
                        dependencies: [],
                        devDependencies: [],
                        unlisted: [],
                        unresolved: [],
                    },
                    {
                        file: 'src/helpers.ts',
                        files: [],
                        exports: [{ name: 'oldFn', line: 12, col: 14 }],
                        types: [{ name: 'OldType', line: 4, col: 13 }],
                        dependencies: [],
                        devDependencies: [],
                        unlisted: [{ name: 'chalk', line: 1, col: 19 }],
                        unresolved: [{ name: './does-not-exist', line: 2, col: 22 }],
                    },
                    {
                        file: 'package.json',
                        files: [],
                        exports: [],
                        types: [],
                        dependencies: [{ name: 'unused-pkg', line: 10 }],
                        devDependencies: [{ name: 'unused-dev', line: 18 }],
                        unlisted: [],
                        unresolved: [],
                    },
                ],
                suppressed: [],
            },
            { version: '6.59.0', configSource: 'fallback', cwd: '/repo' }
        );

        expect(report.analyzer).toEqual({
            name: 'knip',
            version: '6.59.0',
            status: 'measured',
            configSource: 'fallback',
        });
        expect(report.summary).toEqual({
            unusedFiles: 1,
            unusedExports: 1,
            unusedTypes: 1,
            unusedDependencies: 2,
            unlistedDependencies: 1,
            unresolvedImports: 1,
            affectedFiles: 2,
        });
        expect(report.unusedFiles).toEqual(['src/dead.ts']);
        expect(report.unusedExports).toEqual([{ file: 'src/helpers.ts', symbol: 'oldFn', line: 12, col: 14 }]);
        expect(report.unusedTypes).toEqual([{ file: 'src/helpers.ts', symbol: 'OldType', line: 4, col: 13 }]);
        expect(report.unusedDependencies).toEqual([
            { name: 'unused-dev', packageFile: 'package.json', isDev: true, line: 18 },
            { name: 'unused-pkg', packageFile: 'package.json', isDev: false, line: 10 },
        ]);
        expect(report.unlistedDependencies).toEqual([{ name: 'chalk', file: 'src/helpers.ts', line: 1, col: 19 }]);
        expect(report.unresolvedImports).toEqual([{ specifier: './does-not-exist', file: 'src/helpers.ts', line: 2, col: 22 }]);
        expect(report.perFileCounts['src/dead.ts']?.unusedFile).toBe(true);
        expect(report.perFileCounts['src/helpers.ts']).toEqual({
            unusedFile: false,
            unusedExports: 1,
            unusedTypes: 1,
            unlistedDependencies: 1,
            unresolvedImports: 1,
        });
    });

    it('resolves knip executable from package dependencies', () => {
        const resolved = resolveKnipExecutable(process.cwd());
        expect(resolved.binPath).toContain('knip');
        expect(resolved.version).toBeTruthy();
    });

    it('discovers consumer knip.json and falls back to portable config when absent', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'knip-cfg-test-'));
        tempDirs.push(dir);

        const fallback = await resolveKnipConfig(undefined, ['app', 'src'], dir);
        expect(fallback.source).toBe('fallback');
        expect(fallback.configPath).toBeTruthy();
        if (fallback.tempDir) tempDirs.push(fallback.tempDir);

        const fallbackContent = JSON.parse(await fs.readFile(fallback.configPath!, 'utf8')) as { project: string[] };
        expect(fallbackContent.project).toEqual([
            'app/**/*.{ts,tsx,js,jsx,mjs,cjs}',
            'src/**/*.{ts,tsx,js,jsx,mjs,cjs}',
        ]);

        await fs.writeFile(path.join(dir, 'knip.json'), '{}');
        const discovered = await resolveKnipConfig(undefined, ['src'], dir);
        expect(discovered.source).toBe('discovered');
        expect(discovered.configPath).toBeNull();

        const dotDir = await fs.mkdtemp(path.join(os.tmpdir(), 'knip-dot-cfg-'));
        tempDirs.push(dotDir);
        await fs.writeFile(path.join(dotDir, '.knip.jsonc'), '{}');
        const dotDiscovered = await resolveKnipConfig(undefined, ['src'], dotDir);
        expect(dotDiscovered.source).toBe('discovered');
        expect(dotDiscovered.configPath).toBeNull();

        await expect(resolveKnipConfig('missing-knip.json', ['src'], dir)).rejects.toThrow(ValidationError);
    });
});
