import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import {
    DEAD_CODE_SCHEMA_VERSION,
    DeadCodeReportSchema,
    type DeadCodeConfigSource,
    type DeadCodeDependencyFinding,
    type DeadCodePerFileCount,
    type DeadCodeReport,
    type DeadCodeSymbolFinding,
    type DeadCodeUnlistedFinding,
    type DeadCodeUnresolvedFinding,
} from '../../schema/dead-code';
import { ValidationError } from './models';
import { filterIndirectlyReferencedDependencies } from './indirect-dependencies';

const execFileAsync = promisify(execFile);

const CONVENTIONAL_KNIP_CONFIGS = [
    'knip.json',
    'knip.jsonc',
    '.knip.json',
    '.knip.jsonc',
    'knip.ts',
    'knip.js',
    'knip.mjs',
    'knip.cjs',
    'knip.config.ts',
    'knip.config.js',
    'knip.config.mjs',
    'knip.config.cjs',
];

export interface ResolvedKnipExecutable {
    binPath: string;
    version: string | null;
}

export interface ResolvedKnipConfig {
    configPath: string | null;
    source: DeadCodeConfigSource;
    tempDir: string | null;
}

export interface RunKnipOptions {
    cwd?: string;
    sourceRoots?: string[];
    knipConfigPath?: string;
}

function normalizeRepoPath(filePath: string, cwd: string): string {
    const rel = path.isAbsolute(filePath)
        ? path.relative(cwd, filePath)
        : filePath;
    return rel.replace(/\\/g, '/').replace(/^\.\//, '');
}

function findPackageRoot(startPath: string, expectedName: string): string | null {
    let curr = path.dirname(startPath);
    while (curr) {
        const pkgPath = path.join(curr, 'package.json');
        if (existsSync(pkgPath)) {
            try {
                const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { name?: unknown };
                if (pkg.name === expectedName) {
                    return curr;
                }
            } catch {
                // Ignore parse error and keep walking up
            }
        }
        const parent = path.dirname(curr);
        if (parent === curr) break;
        curr = parent;
    }
    return null;
}

function readKnipFromDir(pkgDir: string): ResolvedKnipExecutable | null {
    const pkgJsonPath = path.join(pkgDir, 'package.json');
    if (!existsSync(pkgJsonPath)) return null;
    try {
        const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as {
            name?: unknown;
            version?: unknown;
            bin?: unknown;
        };
        if (pkg.name !== 'knip') return null;
        const version = typeof pkg.version === 'string' ? pkg.version : null;
        let relBin = 'dist/cli.js';
        if (typeof pkg.bin === 'string') {
            relBin = pkg.bin;
        } else if (pkg.bin && typeof pkg.bin === 'object' && 'knip' in pkg.bin) {
            const knipBin = (pkg.bin as Record<string, unknown>).knip;
            if (typeof knipBin === 'string') {
                relBin = knipBin;
            }
        }
        const binPath = path.resolve(pkgDir, relBin);
        return existsSync(binPath) ? { binPath, version } : null;
    } catch {
        return null;
    }
}

export function resolveKnipExecutable(cwd: string = process.cwd()): ResolvedKnipExecutable {
    const absCwd = path.resolve(cwd);
    const directCandidate = readKnipFromDir(path.join(absCwd, 'node_modules', 'knip'));
    if (directCandidate) {
        return directCandidate;
    }

    const resolvers = [
        createRequire(path.join(absCwd, 'package.json')),
        createRequire(import.meta.url),
    ];

    for (const req of resolvers) {
        try {
            const entryPath = req.resolve('knip');
            const pkgDir = findPackageRoot(entryPath, 'knip');
            if (pkgDir) {
                const resolved = readKnipFromDir(pkgDir);
                if (resolved) return resolved;
            }
        } catch {
            // Try next resolver
        }
    }

    throw new ValidationError(
        'Knip is not installed and could not be resolved from the workspace or @dependency-maritime/cli.'
    );
}

function hasPackageJsonKnipConfig(cwd: string): boolean {
    const pkgPath = path.join(cwd, 'package.json');
    if (!existsSync(pkgPath)) return false;
    try {
        const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
        return Boolean(parsed && typeof parsed === 'object' && 'knip' in parsed && parsed.knip !== undefined);
    } catch {
        return false;
    }
}

export async function resolveKnipConfig(
    knipConfigPath?: string,
    sourceRoots: string[] = ['src'],
    cwd: string = process.cwd()
): Promise<ResolvedKnipConfig> {
    const absCwd = path.resolve(cwd);

    if (knipConfigPath) {
        const absConfigPath = path.resolve(absCwd, knipConfigPath);
        if (!existsSync(absConfigPath)) {
            throw new ValidationError(`Specified Knip configuration file not found at ${knipConfigPath}`);
        }
        return { configPath: absConfigPath, source: 'explicit', tempDir: null };
    }

    for (const fileName of CONVENTIONAL_KNIP_CONFIGS) {
        if (existsSync(path.join(absCwd, fileName))) {
            return { configPath: null, source: 'discovered', tempDir: null };
        }
    }

    if (hasPackageJsonKnipConfig(absCwd)) {
        return { configPath: null, source: 'discovered', tempDir: null };
    }

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'maritime-knip-'));
    const fallbackConfigPath = path.join(tempDir, 'knip.json');
    const normalizedRoots = sourceRoots
        .map(root => root.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, ''))
        .filter(Boolean);
    const effectiveRoots = normalizedRoots.length > 0 ? normalizedRoots : ['src'];
    const projectGlobs = effectiveRoots.map(root =>
        root === '.' ? '**/*.{ts,tsx,js,jsx,mjs,cjs}' : `${root}/**/*.{ts,tsx,js,jsx,mjs,cjs}`
    );

    const fallbackConfig = {
        project: projectGlobs,
        ignore: [
            '.maritime/**',
            'dist/**',
            'build/**',
            'coverage/**',
            'playwright-report/**',
            'test-results/**',
            'tests/fixtures/**',
        ],
    };

    await fs.writeFile(fallbackConfigPath, JSON.stringify(fallbackConfig, null, 2), 'utf8');
    return { configPath: fallbackConfigPath, source: 'fallback', tempDir };
}

export function createEmptyDeadCodeReport(options: {
    version: string | null;
    status: 'measured' | 'skipped' | 'failed';
    configSource: DeadCodeConfigSource;
    error?: string;
}): DeadCodeReport {
    return DeadCodeReportSchema.parse({
        schemaVersion: DEAD_CODE_SCHEMA_VERSION,
        analyzer: {
            name: 'knip',
            version: options.version,
            status: options.status,
            configSource: options.configSource,
            ...(options.error ? { error: options.error } : {}),
        },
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
        unlistedDependencies: [],
        unresolvedImports: [],
        perFileCounts: {},
    });
}

function ensurePerFileEntry(map: Record<string, DeadCodePerFileCount>, file: string): DeadCodePerFileCount {
    if (!map[file]) {
        map[file] = {
            unusedFile: false,
            unusedExports: 0,
            unusedTypes: 0,
            unlistedDependencies: 0,
            unresolvedImports: 0,
        };
    }
    return map[file];
}

function readOptionalInt(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

function readOptionalCol(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

export function parseKnipJsonOutput(
    rawJson: unknown,
    metadata: {
        version: string | null;
        configSource: DeadCodeConfigSource;
        cwd?: string;
    }
): DeadCodeReport {
    if (!rawJson || typeof rawJson !== 'object') {
        throw new Error('Knip JSON output is not an object.');
    }

    const cwd = metadata.cwd ? path.resolve(metadata.cwd) : process.cwd();
    const record = rawJson as Record<string, unknown>;

    const unusedFileSet = new Set<string>();
    if (Array.isArray(record.files)) {
        for (const item of record.files) {
            if (typeof item === 'string' && item.trim()) {
                unusedFileSet.add(normalizeRepoPath(item, cwd));
            }
        }
    }

    const unusedExports: DeadCodeSymbolFinding[] = [];
    const unusedTypes: DeadCodeSymbolFinding[] = [];
    const unusedDependencies: DeadCodeDependencyFinding[] = [];
    const unlistedDependencies: DeadCodeUnlistedFinding[] = [];
    const unresolvedImports: DeadCodeUnresolvedFinding[] = [];

    const issues = Array.isArray(record.issues) ? record.issues : [];
    for (const issue of issues) {
        if (!issue || typeof issue !== 'object') continue;
        const issueObj = issue as Record<string, unknown>;
        const rawFile = typeof issueObj.file === 'string' ? issueObj.file : '';
        if (!rawFile) continue;
        const file = normalizeRepoPath(rawFile, cwd);

        if (Array.isArray(issueObj.files) && issueObj.files.length > 0) {
            unusedFileSet.add(file);
        }

        if (Array.isArray(issueObj.exports)) {
            for (const item of issueObj.exports) {
                if (!item || typeof item !== 'object') continue;
                const entry = item as Record<string, unknown>;
                if (typeof entry.name === 'string' && entry.name) {
                    unusedExports.push({
                        file,
                        symbol: entry.name,
                        line: readOptionalInt(entry.line),
                        col: readOptionalCol(entry.col),
                    });
                }
            }
        }

        if (Array.isArray(issueObj.types)) {
            for (const item of issueObj.types) {
                if (!item || typeof item !== 'object') continue;
                const entry = item as Record<string, unknown>;
                if (typeof entry.name === 'string' && entry.name) {
                    unusedTypes.push({
                        file,
                        symbol: entry.name,
                        line: readOptionalInt(entry.line),
                        col: readOptionalCol(entry.col),
                    });
                }
            }
        }

        if (Array.isArray(issueObj.dependencies)) {
            for (const item of issueObj.dependencies) {
                if (!item || typeof item !== 'object') continue;
                const entry = item as Record<string, unknown>;
                if (typeof entry.name === 'string' && entry.name) {
                    unusedDependencies.push({
                        name: entry.name,
                        packageFile: file,
                        isDev: false,
                        line: readOptionalInt(entry.line),
                    });
                }
            }
        }

        if (Array.isArray(issueObj.devDependencies)) {
            for (const item of issueObj.devDependencies) {
                if (!item || typeof item !== 'object') continue;
                const entry = item as Record<string, unknown>;
                if (typeof entry.name === 'string' && entry.name) {
                    unusedDependencies.push({
                        name: entry.name,
                        packageFile: file,
                        isDev: true,
                        line: readOptionalInt(entry.line),
                    });
                }
            }
        }

        if (Array.isArray(issueObj.unlisted)) {
            for (const item of issueObj.unlisted) {
                if (!item || typeof item !== 'object') continue;
                const entry = item as Record<string, unknown>;
                if (typeof entry.name === 'string' && entry.name) {
                    unlistedDependencies.push({
                        name: entry.name,
                        file,
                        line: readOptionalInt(entry.line),
                        col: readOptionalCol(entry.col),
                    });
                }
            }
        }

        if (Array.isArray(issueObj.unresolved)) {
            for (const item of issueObj.unresolved) {
                if (!item || typeof item !== 'object') continue;
                const entry = item as Record<string, unknown>;
                if (typeof entry.name === 'string' && entry.name) {
                    unresolvedImports.push({
                        specifier: entry.name,
                        file,
                        line: readOptionalInt(entry.line),
                        col: readOptionalCol(entry.col),
                    });
                }
            }
        }
    }

    const unusedFiles = Array.from(unusedFileSet).sort((a, b) => a.localeCompare(b));
    unusedExports.sort((a, b) => a.file.localeCompare(b.file) || a.symbol.localeCompare(b.symbol));
    unusedTypes.sort((a, b) => a.file.localeCompare(b.file) || a.symbol.localeCompare(b.symbol));
    unusedDependencies.sort((a, b) => a.packageFile.localeCompare(b.packageFile) || a.name.localeCompare(b.name));
    unlistedDependencies.sort((a, b) => a.file.localeCompare(b.file) || a.name.localeCompare(b.name));
    unresolvedImports.sort((a, b) => a.file.localeCompare(b.file) || a.specifier.localeCompare(b.specifier));

    const perFileCounts: Record<string, DeadCodePerFileCount> = {};
    for (const file of unusedFiles) {
        ensurePerFileEntry(perFileCounts, file).unusedFile = true;
    }
    for (const item of unusedExports) {
        ensurePerFileEntry(perFileCounts, item.file).unusedExports += 1;
    }
    for (const item of unusedTypes) {
        ensurePerFileEntry(perFileCounts, item.file).unusedTypes += 1;
    }
    for (const item of unlistedDependencies) {
        ensurePerFileEntry(perFileCounts, item.file).unlistedDependencies += 1;
    }
    for (const item of unresolvedImports) {
        ensurePerFileEntry(perFileCounts, item.file).unresolvedImports += 1;
    }

    const sortedPerFileCounts = Object.fromEntries(
        Object.entries(perFileCounts).sort(([a], [b]) => a.localeCompare(b))
    );

    return DeadCodeReportSchema.parse({
        schemaVersion: DEAD_CODE_SCHEMA_VERSION,
        analyzer: {
            name: 'knip',
            version: metadata.version,
            status: 'measured',
            configSource: metadata.configSource,
        },
        summary: {
            unusedFiles: unusedFiles.length,
            unusedExports: unusedExports.length,
            unusedTypes: unusedTypes.length,
            unusedDependencies: unusedDependencies.length,
            unlistedDependencies: unlistedDependencies.length,
            unresolvedImports: unresolvedImports.length,
            affectedFiles: Object.keys(sortedPerFileCounts).length,
        },
        unusedFiles,
        unusedExports,
        unusedTypes,
        unusedDependencies,
        unlistedDependencies,
        unresolvedImports,
        perFileCounts: sortedPerFileCounts,
    });
}

export async function runKnipDeadCodeAnalysis(options: RunKnipOptions = {}): Promise<DeadCodeReport> {
    const cwd = options.cwd ? path.resolve(options.cwd) : process.cwd();
    const { binPath, version } = resolveKnipExecutable(cwd);
    const resolvedConfig = await resolveKnipConfig(options.knipConfigPath, options.sourceRoots, cwd);

    const args = [binPath, '--reporter', 'json', '--no-exit-code'];
    if (resolvedConfig.configPath) {
        args.push('--config', resolvedConfig.configPath);
    }

    try {
        const { stdout } = await execFileAsync(process.execPath, args, {
            cwd,
            maxBuffer: 32 * 1024 * 1024,
        });

        const trimmed = stdout.trim();
        if (!trimmed) {
            throw new Error('Knip produced empty output.');
        }

        const parsedJson: unknown = JSON.parse(trimmed);
        const report = parseKnipJsonOutput(parsedJson, {
            version,
            configSource: resolvedConfig.source,
            cwd,
        });
        return filterIndirectlyReferencedDependencies(report, cwd);
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return createEmptyDeadCodeReport({
            version,
            status: 'failed',
            configSource: resolvedConfig.source,
            error: message,
        });
    } finally {
        if (resolvedConfig.tempDir) {
            await fs.rm(resolvedConfig.tempDir, { recursive: true, force: true }).catch(() => undefined);
        }
    }
}
