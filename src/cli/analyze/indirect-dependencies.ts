import { existsSync, readFileSync, statSync } from 'node:fs';
import * as path from 'node:path';
import {
    DeadCodeReportSchema,
    type DeadCodeDependencyFinding,
    type DeadCodeIndirectDependencyFinding,
    type DeadCodeReport,
} from '../../schema/dead-code';

const MAX_ENTRY_FILES_PER_DEP = 6;
const MAX_ENTRY_FILE_BYTES = 5 * 1024 * 1024;
const JS_EXTENSION_PATTERN = /\.(c|m)?js$/;

interface PackageManifest {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    main?: unknown;
    module?: unknown;
    browser?: unknown;
    exports?: unknown;
}

function readJsonRecord(filePath: string): PackageManifest | null {
    if (!existsSync(filePath)) return null;
    try {
        const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
        return null;
    }
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildReferenceRegex(packageName: string): RegExp {
    const escaped = escapeRegExp(packageName);
    return new RegExp(
        `(?:require(?:\\.resolve)?\\s*\\(\\s*|from\\s+|import\\s*\\(\\s*)['"]${escaped}(?:/[^'"]*)?['"]`
    );
}

function collectExportTargets(value: unknown, out: Set<string>): void {
    if (typeof value === 'string') {
        out.add(value);
        return;
    }
    if (!value || typeof value !== 'object') return;
    for (const nested of Object.values(value as Record<string, unknown>)) {
        collectExportTargets(nested, out);
    }
}

function resolveJsEntryCandidate(depDir: string, relTarget: string): string | null {
    if (!relTarget || relTarget.includes('*')) return null;
    const resolvedBase = path.resolve(depDir, relTarget);
    const normalizedRoot = `${depDir}${path.sep}`;
    if (!resolvedBase.startsWith(normalizedRoot) && resolvedBase !== depDir) {
        return null;
    }

    const candidates = [
        resolvedBase,
        `${resolvedBase}.js`,
        `${resolvedBase}.cjs`,
        `${resolvedBase}.mjs`,
        path.join(resolvedBase, 'index.js'),
    ];

    for (const candidate of candidates) {
        if (!JS_EXTENSION_PATTERN.test(candidate)) continue;
        if (!existsSync(candidate)) continue;
        try {
            const stats = statSync(candidate);
            if (stats.isFile() && stats.size <= MAX_ENTRY_FILE_BYTES) {
                return candidate;
            }
        } catch {
            // Skip unreadable entry candidate
        }
    }
    return null;
}

function collectPackageEntryFiles(depDir: string, manifest: PackageManifest): string[] {
    const rawTargets = new Set<string>();
    for (const field of ['main', 'module', 'browser'] as const) {
        const value = manifest[field];
        if (typeof value === 'string') rawTargets.add(value);
    }
    if (manifest.exports) {
        collectExportTargets(manifest.exports, rawTargets);
    }

    const files = new Set<string>();
    for (const target of rawTargets) {
        const resolved = resolveJsEntryCandidate(depDir, target);
        if (resolved) {
            files.add(resolved);
            if (files.size >= MAX_ENTRY_FILES_PER_DEP) break;
        }
    }
    return Array.from(files);
}

function resolveInstalledDepDir(depName: string, pkgDir: string, rootCwd: string): string | null {
    const localDir = path.join(pkgDir, 'node_modules', depName);
    if (existsSync(path.join(localDir, 'package.json'))) {
        return localDir;
    }
    const hoistedDir = path.join(rootCwd, 'node_modules', depName);
    if (existsSync(path.join(hoistedDir, 'package.json'))) {
        return hoistedDir;
    }
    return null;
}

function findDirectDepsForPackage(pkgJsonPath: string, excludedNames: Set<string>): string[] {
    const manifest = readJsonRecord(pkgJsonPath);
    if (!manifest) return [];
    const names = new Set<string>([
        ...Object.keys(manifest.dependencies ?? {}),
        ...Object.keys(manifest.devDependencies ?? {}),
    ]);
    return Array.from(names)
        .filter(name => !excludedNames.has(name))
        .sort((a, b) => a.localeCompare(b));
}

function recordRef(map: Map<string, Set<string>>, candidate: string, reason: string): void {
    let set = map.get(candidate);
    if (!set) {
        set = new Set<string>();
        map.set(candidate, set);
    }
    set.add(reason);
}

function scanDirectDepForCandidates(
    depName: string,
    depDir: string,
    candidateRegexes: Map<string, RegExp>,
    matches: Map<string, Set<string>>
): void {
    const depManifest = readJsonRecord(path.join(depDir, 'package.json'));
    if (!depManifest) return;

    const ownedDeps = depManifest.dependencies ?? {};
    const peerDeps = depManifest.peerDependencies ?? {};
    const optionalDeps = depManifest.optionalDependencies ?? {};
    const entryScanCandidates: [string, RegExp][] = [];

    for (const [candidate, regex] of candidateRegexes.entries()) {
        if (candidate in ownedDeps) {
            continue;
        }
        if (candidate in peerDeps) {
            recordRef(matches, candidate, `${depName} (peerDependency)`);
            continue;
        }
        if (candidate in optionalDeps) {
            recordRef(matches, candidate, `${depName} (optionalDependency)`);
            continue;
        }
        entryScanCandidates.push([candidate, regex]);
    }

    if (entryScanCandidates.length === 0) return;

    const entryFiles = collectPackageEntryFiles(depDir, depManifest);
    for (const entryFile of entryFiles) {
        let content: string;
        try {
            content = readFileSync(entryFile, 'utf8');
        } catch {
            continue;
        }
        const relEntry = path.relative(depDir, entryFile).replace(/\\/g, '/');
        for (const [candidate, regex] of entryScanCandidates) {
            if (regex.test(content)) {
                recordRef(matches, candidate, `${depName} (${relEntry})`);
            }
        }
    }
}

function findIndirectReferencesForPackageFile(
    packageFile: string,
    findings: DeadCodeDependencyFinding[],
    rootCwd: string
): Map<string, string[]> {
    const pkgJsonPath = path.resolve(rootCwd, packageFile);
    const pkgDir = path.dirname(pkgJsonPath);
    const excludedNames = new Set(findings.map(f => f.name));
    const directDeps = findDirectDepsForPackage(pkgJsonPath, excludedNames);

    const candidateRegexes = new Map<string, RegExp>();
    for (const finding of findings) {
        if (!candidateRegexes.has(finding.name)) {
            candidateRegexes.set(finding.name, buildReferenceRegex(finding.name));
        }
    }

    const matches = new Map<string, Set<string>>();
    for (const depName of directDeps) {
        const depDir = resolveInstalledDepDir(depName, pkgDir, rootCwd);
        if (!depDir) continue;
        scanDirectDepForCandidates(depName, depDir, candidateRegexes, matches);
    }

    const result = new Map<string, string[]>();
    for (const [candidate, refs] of matches.entries()) {
        result.set(candidate, Array.from(refs).sort((a, b) => a.localeCompare(b)));
    }
    return result;
}

export function filterIndirectlyReferencedDependencies(
    report: DeadCodeReport,
    cwd: string = process.cwd()
): DeadCodeReport {
    if (report.unusedDependencies.length === 0) {
        return report;
    }

    const absCwd = path.resolve(cwd);
    const byPackageFile = new Map<string, DeadCodeDependencyFinding[]>();
    for (const finding of report.unusedDependencies) {
        const list = byPackageFile.get(finding.packageFile) ?? [];
        list.push(finding);
        byPackageFile.set(finding.packageFile, list);
    }

    const remainingUnused: DeadCodeDependencyFinding[] = [];
    const indirect: DeadCodeIndirectDependencyFinding[] = [...(report.indirectlyReferencedDependencies ?? [])];

    for (const [packageFile, findings] of byPackageFile.entries()) {
        const refsByCandidate = findIndirectReferencesForPackageFile(packageFile, findings, absCwd);
        for (const finding of findings) {
            const referencedBy = refsByCandidate.get(finding.name);
            if (referencedBy && referencedBy.length > 0) {
                indirect.push({ ...finding, referencedBy });
            } else {
                remainingUnused.push(finding);
            }
        }
    }

    if (indirect.length === (report.indirectlyReferencedDependencies?.length ?? 0)) {
        return report;
    }

    remainingUnused.sort((a, b) => a.packageFile.localeCompare(b.packageFile) || a.name.localeCompare(b.name));
    indirect.sort((a, b) => a.packageFile.localeCompare(b.packageFile) || a.name.localeCompare(b.name));

    return DeadCodeReportSchema.parse({
        ...report,
        summary: {
            ...report.summary,
            unusedDependencies: remainingUnused.length,
        },
        unusedDependencies: remainingUnused,
        indirectlyReferencedDependencies: indirect,
    });
}
