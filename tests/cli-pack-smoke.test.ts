import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import * as yaml from 'js-yaml';

type ExecFailure = {
    status?: number;
    stdout?: string;
    stderr?: string;
};

type ActionStep = {
    run?: string;
};

type CompositeAction = {
    runs: {
        steps: ActionStep[];
    };
};

function captureFailure(command: string, cwd: string): { exitCode: number; output: string } {
    try {
        execSync(command, { cwd, encoding: 'utf8', stdio: 'pipe' });
        return { exitCode: 0, output: '' };
    } catch (error) {
        const failure = error as ExecFailure;
        return {
            exitCode: failure.status ?? 1,
            output: `${failure.stdout ?? ''}${failure.stderr ?? ''}`
        };
    }
}

describe('CLI npm pack clean-install smoke tests', () => {
    const tmpRoot = path.join(process.cwd(), 'temp-pack-smoke');
    let tarballPath = '';

    beforeAll(() => {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
        fs.mkdirSync(tmpRoot, { recursive: true });
        execSync('npm run build:cli', { cwd: process.cwd(), stdio: 'pipe' });

        const packOutput = execSync('npm pack', {
            cwd: process.cwd(),
            encoding: 'utf8'
        }).trim();
        const tarballName = packOutput
            .split('\n')
            .map(line => line.trim())
            .filter(Boolean)
            .at(-1) ?? '';
        tarballPath = path.resolve(process.cwd(), tarballName);

        expect(fs.existsSync(tarballPath)).toBe(true);
    }, 60000);

    afterAll(() => {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
        if (tarballPath && fs.existsSync(tarballPath)) {
            fs.unlinkSync(tarballPath);
        }
    });

    const writePackage = (dir: string, name: string): void => {
        fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
            name,
            version: '1.0.0',
            type: 'module',
            devDependencies: {
                eslint: '^9.0.0'
            }
        }, null, 2));
        fs.writeFileSync(
            path.join(dir, 'eslint.config.js'),
            'export default [{ files: ["**/*.ts", "**/*.tsx"] }];\n'
        );
    };

    const installPacked = (dir: string): void => {
        execSync(`npm install "${tarballPath}" eslint@^9.0.0 --no-save`, {
            cwd: dir,
            stdio: 'pipe'
        });
    };

    it('package inspection contains compiled CLI and excludes source, tests, and UI bundles', () => {
        const files = execSync(`tar -tzf "${tarballPath}"`, { encoding: 'utf8' })
            .split('\n')
            .map(file => file.trim())
            .filter(Boolean);

        expect(files).toContain('package/dist/cli/main.js');
        expect(files).toContain('package/dist/cli/index.js');
        expect(files).toContain('package/dist/cli/index.d.ts');
        expect(files).toContain('package/package.json');

        const forbidden = files.filter(file =>
            file.startsWith('package/src/')
            || file.startsWith('package/tests/')
            || file.startsWith('package/.github/')
            || file.includes('index.html')
            || file.includes('vite.config')
            || file.endsWith('.test.ts')
            || file.endsWith('.test.tsx')
        );
        expect(forbidden).toEqual([]);
    });

    it('clean-install Catan fixture exposes standardized profiles and renders compact vs overview distinctly', () => {
        const dir = path.join(tmpRoot, 'catan');
        fs.mkdirSync(path.join(dir, 'src', 'board'), { recursive: true });
        fs.mkdirSync(path.join(dir, 'src', 'game'), { recursive: true });
        writePackage(dir, 'catan-hex-mastery');

        fs.writeFileSync(path.join(dir, 'src', 'board', 'hex.ts'), 'export const hex = 1;\n');
        fs.writeFileSync(
            path.join(dir, 'src', 'game', 'engine.ts'),
            'import { hex } from "../board/hex"; export const engine = hex;\n'
        );

        const graph = {
            modules: [
                {
                    source: 'src/board/hex.ts',
                    valid: true,
                    dependencies: [],
                    dependents: ['src/game/engine.ts']
                },
                {
                    source: 'src/game/engine.ts',
                    valid: true,
                    dependencies: [{
                        circular: false,
                        coreModule: false,
                        couldNotResolve: false,
                        dependencyTypes: ['local'],
                        dynamic: false,
                        exoticallyRequired: false,
                        followable: true,
                        moduleSystem: 'es6',
                        module: '../board/hex',
                        resolved: 'src/board/hex.ts',
                        valid: true
                    }],
                    dependents: []
                }
            ],
            summary: {
                error: 0,
                ignore: 0,
                info: 0,
                totalCruised: 2,
                violations: [],
                warn: 0,
                optionsUsed: { args: ['src'] }
            }
        };

        fs.writeFileSync(path.join(dir, 'dependency-graph.json'), JSON.stringify(graph));
        installPacked(dir);

        expect(fs.existsSync(path.join(dir, 'node_modules', 'zod'))).toBe(true);
        for (const uiDependency of [
            'react',
            'react-dom',
            'vite',
            'd3',
            '@xyflow/react',
            'tailwindcss',
            'lucide-react'
        ]) {
            expect(fs.existsSync(path.join(dir, 'node_modules', uiDependency))).toBe(false);
        }

        const exported = execSync(
            `node --input-type=module -e "import { GRAPH_PROFILE_MODES,VISUAL_THEME_MODES,SOURCE_ROOT_GROUPING_MODES,EDGE_PRESENTATION_MODES,CLUSTER_RANKING_MODES,OUTPUT_ORDER_MODES } from '@dependency-maritime/cli'; console.log([GRAPH_PROFILE_MODES.join(','),VISUAL_THEME_MODES.join(','),SOURCE_ROOT_GROUPING_MODES.join(','),EDGE_PRESENTATION_MODES.join(','),CLUSTER_RANKING_MODES.join(','),OUTPUT_ORDER_MODES.join(',')].join('|'))"`,
            { cwd: dir, encoding: 'utf8' }
        ).trim();
        expect(exported).toBe(
            'default,local-architecture,compact-architecture,architecture-overview|standard,architecture|preserve,elide-single|relations,semantic-pairs|global,local|default,edges-first,nodes-first'
        );

        const graphHelp = execSync('npx maritime graph --help', { cwd: dir, encoding: 'utf8' });
        expect(graphHelp).toContain('Renders existing canonical Maritime dependency evidence');
        expect(graphHelp).toContain('-i, --input <path>');
        expect(graphHelp).toContain('-o, --output <path>');
        expect(graphHelp).toContain('--output-order <default|edges-first|nodes-first>');

        execSync(
            'npx maritime graph --input dependency-graph.json --output compact.dot --graph-profile compact-architecture',
            { cwd: dir }
        );
        const compact = fs.readFileSync(path.join(dir, 'compact.dot'), 'utf8');
        expect(compact).toContain('local:src/game/engine.ts');
        expect(compact).not.toContain('folder:src/game');
        expect(compact).not.toContain('subgraph "cluster:src"');
        expect(compact).toContain('rankdir="LR"');
        expect(compact).toContain('ranksep="0.12", nodesep="0.10"');
        expect(compact).toContain('outputorder="edgesfirst"');

        execSync(
            'npx maritime graph --input dependency-graph.json --output overview.dot --graph-profile architecture-overview',
            { cwd: dir }
        );
        const overview = fs.readFileSync(path.join(dir, 'overview.dot'), 'utf8');
        expect(overview).toContain('folder:src/board');
        expect(overview).toContain('folder:src/game');
        expect(overview).not.toContain('local:src/game/engine.ts');
        expect(overview).toContain('rankdir="TB"');
        expect(overview).toContain('newrank="true"');
    }, 60000);

    it('clean-install Crawler fixture verifies fallback/config-discovery and validates generated .maritime evidence', () => {
        const dir = path.join(tmpRoot, 'crawler');
        fs.mkdirSync(path.join(dir, 'src', 'cli'), { recursive: true });
        fs.mkdirSync(path.join(dir, 'src', 'crawler'), { recursive: true });
        writePackage(dir, 'crawler-command-interface');

        fs.writeFileSync(
            path.join(dir, 'src', 'crawler', 'engine.ts'),
            'export const runCrawler = () => "crawling";\n'
        );
        fs.writeFileSync(
            path.join(dir, 'src', 'cli', 'index.ts'),
            'import { runCrawler } from "../crawler/engine"; console.log(runCrawler());\n'
        );

        installPacked(dir);

        // Run analysis using automatic portable fallback/config discovery
        const analyzeOutput = execSync('npx maritime analyze --source src --output .maritime', {
            cwd: dir,
            encoding: 'utf8'
        });

        expect(analyzeOutput).toContain('Generating Dependency Graph with dependency-cruiser');
        expect(analyzeOutput).toContain('Complexity Report Updated and Metrics Exported');

        for (const file of [
            'dependency-graph.json',
            'complexity-metrics.json',
            'complexity-report.md',
            'manifest.json'
        ]) {
            expect(fs.existsSync(path.join(dir, '.maritime', file))).toBe(true);
        }

        const validateOutput = execSync('npx maritime validate .maritime', {
            cwd: dir,
            encoding: 'utf8'
        });
        expect(validateOutput).toContain('Artifact Directory Contract Validated!');
        expect(validateOutput).toContain('Schema Version: 1.0.0');
    }, 60000);

    it('runs analyze, validate, and DOT graph generation with their documented permissions', () => {
        const dir = path.join(tmpRoot, 'permissions');
        fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
        writePackage(dir, 'permission-model-smoke');
        fs.writeFileSync(path.join(dir, 'src', 'index.ts'), 'export const safe = true;\n');
        installPacked(dir);
        const toolDir = path.join(dir, 'tools');
        const graphvizExecutable = path.join(toolDir, 'dot');
        fs.mkdirSync(toolDir);
        fs.writeFileSync(
            graphvizExecutable,
            '#!/bin/sh\ncat >/dev/null\nprintf \'<svg xmlns="http://www.w3.org/2000/svg"><title>permission smoke</title></svg>\\n\'\n'
        );
        fs.chmodSync(graphvizExecutable, 0o755);

        const cli = path.join(dir, 'node_modules', '@dependency-maritime', 'cli', 'dist', 'cli', 'main.js');
        const run = (
            args: string[],
            read: string[],
            write: string[] = [],
            allowChildProcess = false
        ): string => execFileSync(
            process.execPath,
            [
                '--permission',
                ...read.map(value => `--allow-fs-read=${value}`),
                ...write.map(value => `--allow-fs-write=${value}`),
                ...(allowChildProcess ? ['--allow-child-process'] : []),
                cli,
                ...args
            ],
            {
                cwd: dir,
                encoding: 'utf8',
                env: { ...process.env, PATH: `${toolDir}${path.delimiter}${process.env.PATH ?? ''}` }
            }
        );

        const outputDir = path.join(dir, '.maritime');
        fs.mkdirSync(outputDir);
        const derivedDir = path.join(dir, 'derived');
        fs.mkdirSync(derivedDir);
        const analyze = run(
            ['analyze', '--source', 'src', '--output', '.maritime', '--fail-on-unmeasured'],
            [dir],
            [outputDir]
        );
        expect(analyze).toContain('Complexity Report Updated and Metrics Exported');

        const dependencyDir = path.join(dir, 'node_modules');
        const validate = run(['validate', '.maritime'], [outputDir, dependencyDir]);
        expect(validate).toContain('Artifact Directory Contract Validated!');

        const graph = run(
            ['graph', '--input', '.maritime', '--output', 'derived/graph.dot'],
            [outputDir, dependencyDir],
            [derivedDir]
        );
        expect(graph).toContain('Dependency graph rendered');
        expect(fs.existsSync(path.join(dir, 'derived', 'graph.dot'))).toBe(true);

        const svgFailure = captureFailure(
            `"${process.execPath}" --permission --allow-fs-read="${outputDir}" --allow-fs-read="${dependencyDir}" --allow-fs-write="${derivedDir}" "${cli}" graph --input .maritime --output derived/graph.svg`,
            dir
        );
        expect(svgFailure.exitCode).toBe(2);
        expect(svgFailure.output).toContain('ERR_ACCESS_DENIED');
        expect(svgFailure.output).toContain('ChildProcess');

        const svgOutput = run(
            ['graph', '--input', '.maritime', '--output', 'derived/permitted-graph.svg'],
            [outputDir, dependencyDir, graphvizExecutable],
            [derivedDir],
            true
        );
        const svgPath = path.join(derivedDir, 'permitted-graph.svg');
        expect(svgOutput).toContain('Dependency graph rendered');
        expect(fs.existsSync(svgPath)).toBe(true);
        expect(fs.readFileSync(svgPath, 'utf8')).toContain('<svg');
    }, 60000);

    it('packed executable rejects unsupported Node versions with the package engine range', () => {
        const dir = path.join(tmpRoot, 'unsupported-runtime');
        fs.mkdirSync(dir, { recursive: true });
        writePackage(dir, 'unsupported-runtime');
        installPacked(dir);
        fs.writeFileSync(
            path.join(dir, 'mock-node-version.mjs'),
            "Object.defineProperty(process.versions, 'node', { value: '23.0.0' });\n"
        );

        const cli = path.join(dir, 'node_modules', '@dependency-maritime', 'cli', 'dist', 'cli', 'main.js');
        const failure = captureFailure(
            `"${process.execPath}" --import ./mock-node-version.mjs "${cli}" validate .maritime`,
            dir
        );
        expect(failure.exitCode).toBe(1);
        expect(failure.output).toContain('Maritime runtime error:');
        expect(failure.output).toContain('requires Node.js ^22.13.0 || ^24.0.0');
        expect(failure.output).toContain('current version: v23.0.0');
    }, 60000);

    it('generated-graph fallback creates, measures, reports, and validates the canonical artifact bundle', () => {
        const dir = path.join(tmpRoot, 'fallback');
        fs.mkdirSync(path.join(dir, 'app', 'domain'), { recursive: true });
        writePackage(dir, 'fallback-smoke');
        fs.writeFileSync(path.join(dir, 'app', 'domain', 'model.ts'), 'export const model = 1;\n');
        fs.writeFileSync(
            path.join(dir, 'app', 'main.ts'),
            'import { model } from "./domain/model"; export const main = model;\n'
        );
        installPacked(dir);

        const output = execSync('npx maritime analyze --source app --output .maritime', {
            cwd: dir,
            encoding: 'utf8'
        });
        expect(output).toContain('Generating Dependency Graph with dependency-cruiser');
        expect(output).toContain('Dependency-Cruiser Config Source: fallback');
        expect(output).toContain('Complexity Report Updated and Metrics Exported');

        for (const file of [
            'dependency-graph.json',
            'complexity-metrics.json',
            'complexity-report.md',
            'manifest.json'
        ]) {
            expect(fs.existsSync(path.join(dir, '.maritime', file))).toBe(true);
        }

        const metrics = JSON.parse(
            fs.readFileSync(path.join(dir, '.maritime', 'complexity-metrics.json'), 'utf8')
        ) as Record<string, { scanned: boolean }>;
        expect(metrics['app/domain/model.ts']?.scanned).toBe(true);
        expect(metrics['app/main.ts']?.scanned).toBe(true);

        const report = fs.readFileSync(path.join(dir, '.maritime', 'complexity-report.md'), 'utf8');
        expect(report).toContain('Automated Complexity Report');
        expect(report).toContain('Total Graph Files**: 2');
        expect(report).toContain('Measured Files**: 2');
        expect(report).toContain('Unmeasured Files**: 0');

        const validateOutput = execSync('npx maritime validate .maritime', {
            cwd: dir,
            encoding: 'utf8'
        });
        expect(validateOutput).toContain('Artifact Directory Contract Validated!');
        expect(validateOutput).toContain('Schema Version: 1.0.0');
    }, 60000);

    it.each([
        [
            'CJS',
            'config/dependency-cruiser.cjs',
            'module.exports = { options: { doNotFollow: { path: "node_modules" }, tsPreCompilationDeps: true } };\n'
        ],
        [
            'ESM',
            'dependency-cruiser.config.mjs',
            'export default { options: { doNotFollow: { path: "node_modules" }, tsPreCompilationDeps: true } };\n'
        ]
    ])('explicit %s dependency-cruiser config remains consumer-controlled', (_kind, configPath, configSource) => {
        const dir = path.join(tmpRoot, `explicit-${_kind.toLowerCase()}`);
        fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
        fs.mkdirSync(path.dirname(path.join(dir, configPath)), { recursive: true });
        writePackage(dir, `explicit-${_kind.toLowerCase()}`);
        fs.writeFileSync(path.join(dir, configPath), configSource);
        fs.writeFileSync(path.join(dir, 'src', 'util.ts'), 'export const util = 1;\n');
        fs.writeFileSync(
            path.join(dir, 'src', 'index.ts'),
            'import { util } from "./util"; export const index = util;\n'
        );
        installPacked(dir);

        const output = execSync(
            `npx maritime analyze --source src --output .maritime --depcruise-config ${configPath}`,
            { cwd: dir, encoding: 'utf8' }
        );
        expect(output).toContain('Dependency-Cruiser Config Source: explicit');
        expect(fs.existsSync(path.join(dir, '.maritime', 'dependency-graph.json'))).toBe(true);
    }, 60000);

    it('generated multi-root analysis includes every selected root and excludes unrelated trees', () => {
        const dir = path.join(tmpRoot, 'multi-root');
        for (const root of ['app', 'components', 'lib', 'outside']) {
            fs.mkdirSync(path.join(dir, root), { recursive: true });
        }
        fs.mkdirSync(path.join(dir, 'config'), { recursive: true });
        writePackage(dir, 'multi-root');
        fs.writeFileSync(
            path.join(dir, 'config', 'dependency-cruiser.cjs'),
            'module.exports = { options: { doNotFollow: { path: "node_modules" } } };\n'
        );
        fs.writeFileSync(path.join(dir, 'lib', 'math.ts'), 'export const math = 1;\n');
        fs.writeFileSync(
            path.join(dir, 'components', 'card.tsx'),
            'import { math } from "../lib/math"; export const card = math;\n'
        );
        fs.writeFileSync(
            path.join(dir, 'app', 'page.tsx'),
            'import { card } from "../components/card"; export const page = card;\n'
        );
        fs.writeFileSync(path.join(dir, 'components', 'standalone.tsx'), 'export const standalone = 1;\n');
        fs.writeFileSync(path.join(dir, 'lib', 'standalone.ts'), 'export const standalone = 1;\n');
        fs.writeFileSync(path.join(dir, 'outside', 'ignored.ts'), 'export const ignored = 1;\n');
        installPacked(dir);

        const analyzeOutput = execSync(
            'npx maritime analyze --source app --source components --source lib --output .maritime --depcruise-config config/dependency-cruiser.cjs --fail-on-unmeasured',
            { cwd: dir, encoding: 'utf8' }
        );
        expect(analyzeOutput).toContain('Source Root (raw): app, components, lib');

        const metrics = JSON.parse(
            fs.readFileSync(path.join(dir, '.maritime', 'complexity-metrics.json'), 'utf8')
        ) as Record<string, { scanned?: boolean }>;
        for (const file of [
            'app/page.tsx',
            'components/card.tsx',
            'components/standalone.tsx',
            'lib/math.ts',
            'lib/standalone.ts'
        ]) {
            expect(metrics[file]?.scanned).toBe(true);
        }
        expect(metrics['outside/ignored.ts']).toBeUndefined();

        const report = fs.readFileSync(path.join(dir, '.maritime', 'complexity-report.md'), 'utf8');
        expect(report).toContain('Total Graph Files**: 5');
        expect(report).toContain('Measured Files**: 5');
        expect(report).toContain('Unmeasured Files**: 0');
    }, 60000);

    it('stages a supplied graph into output without mutating the original', () => {
        const dir = path.join(tmpRoot, 'supplied');
        fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
        fs.mkdirSync(path.join(dir, 'outside'), { recursive: true });
        writePackage(dir, 'supplied');
        fs.writeFileSync(path.join(dir, 'src', 'index.ts'), 'export const x = 1;\n');

        const original = JSON.stringify({
            modules: [{ source: 'src/index.ts', valid: true, dependencies: [], dependents: [] }],
            summary: {
                error: 0,
                ignore: 0,
                info: 0,
                totalCruised: 1,
                violations: [],
                warn: 0,
                optionsUsed: {}
            }
        }, null, 2);
        const graphPath = path.join(dir, 'outside', 'graph.json');
        fs.writeFileSync(graphPath, original);
        installPacked(dir);

        const output = execSync(
            'npx maritime analyze --graph outside/graph.json --output .maritime',
            { cwd: dir, encoding: 'utf8' }
        );
        expect(output).toContain('Staging supplied graph into artifact directory');
        expect(fs.readFileSync(graphPath, 'utf8')).toBe(original);
        expect(fs.existsSync(path.join(dir, '.maritime', 'dependency-graph.json'))).toBe(true);

        const validateOutput = execSync('npx maritime validate .maritime', {
            cwd: dir,
            encoding: 'utf8'
        });
        expect(validateOutput).toContain('Artifact Directory Contract Validated!');

        const insideGraphPath = path.join(dir, '.maritime', 'caller-graph.json');
        fs.writeFileSync(insideGraphPath, original);
        execSync(
            'npx maritime analyze --graph .maritime/caller-graph.json --output .maritime',
            { cwd: dir, encoding: 'utf8' }
        );
        expect(fs.readFileSync(insideGraphPath, 'utf8')).toBe(original);
        expect(fs.readFileSync(path.join(dir, '.maritime', 'dependency-graph.json'), 'utf8'))
            .toBe(JSON.stringify(JSON.parse(original), null, 2));
    }, 60000);

    it('validate rejects manifest path traversal with exit code 2', () => {
        const dir = path.join(tmpRoot, 'escape');
        const maritime = path.join(dir, '.maritime');
        fs.mkdirSync(maritime, { recursive: true });
        writePackage(dir, 'escape');
        fs.writeFileSync(path.join(maritime, 'complexity-metrics.json'), '{}');
        fs.writeFileSync(path.join(maritime, 'complexity-report.md'), '# Report');
        fs.writeFileSync(path.join(dir, 'outside.json'), JSON.stringify({
            modules: [],
            summary: {
                error: 0,
                ignore: 0,
                info: 0,
                totalCruised: 0,
                violations: [],
                warn: 0,
                optionsUsed: {}
            }
        }));
        fs.writeFileSync(path.join(maritime, 'manifest.json'), JSON.stringify({
            schemaVersion: '1.0.0',
            toolVersion: '0.0.0',
            generatedAt: new Date().toISOString(),
            sourceRoots: ['src'],
            artifacts: {
                graph: '../outside.json',
                metrics: 'complexity-metrics.json',
                report: 'complexity-report.md'
            },
            summary: {
                totalFiles: 0,
                healthScore: 100,
                scannedCount: 0,
                skippedCount: 0
            }
        }));
        execSync(`npm install "${tarballPath}" --no-save --omit=peer`, {
            cwd: dir,
            stdio: 'pipe'
        });

        const failure = captureFailure('npx maritime validate .maritime', dir);
        expect(failure.exitCode).toBe(2);
        expect(failure.output).toContain('escapes the artifact directory');
    }, 60000);

    it('programmatic API supports multiple source roots', () => {
        const dir = path.join(tmpRoot, 'programmatic');
        fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
        fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
        writePackage(dir, 'programmatic');
        fs.writeFileSync(path.join(dir, 'src', 'a.ts'), 'export const a = 1;\n');
        fs.writeFileSync(path.join(dir, 'lib', 'b.ts'), 'export const b = 2;\n');
        fs.writeFileSync(path.join(dir, 'graph.json'), JSON.stringify({
            modules: [
                { source: 'src/a.ts', valid: true, dependencies: [], dependents: [] },
                { source: 'lib/b.ts', valid: true, dependencies: [], dependents: [] }
            ],
            summary: {
                error: 0,
                ignore: 0,
                info: 0,
                totalCruised: 2,
                violations: [],
                warn: 0,
                optionsUsed: {}
            }
        }));
        installPacked(dir);
        fs.writeFileSync(path.join(dir, 'run.js'), `
import { analyzeProject } from '@dependency-maritime/cli';
const code = await analyzeProject({
    source: ['src', 'lib'],
    graph: 'graph.json',
    metrics: 'metrics.json',
    report: 'report.md'
});
process.exit(code);
`);

        execSync('node run.js', { cwd: dir, stdio: 'pipe' });
        expect(fs.existsSync(path.join(dir, 'metrics.json'))).toBe(true);
        expect(fs.existsSync(path.join(dir, 'report.md'))).toBe(true);
    }, 60000);

    it('missing ESLint peer dependency fails with exit code 2 and actionable guidance', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maritime-no-eslint-'));
        try {
            fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
            fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
                name: 'no-eslint',
                version: '1.0.0',
                type: 'module'
            }));
            fs.writeFileSync(path.join(dir, 'src', 'index.ts'), 'export const x = 1;\n');
            fs.writeFileSync(path.join(dir, 'graph.json'), JSON.stringify({
                modules: [{ source: 'src/index.ts', valid: true, dependencies: [], dependents: [] }],
                summary: {
                    error: 0,
                    ignore: 0,
                    info: 0,
                    totalCruised: 1,
                    violations: [],
                    warn: 0,
                    optionsUsed: {}
                }
            }));
            execSync(`npm install "${tarballPath}" --no-save --omit=peer`, {
                cwd: dir,
                stdio: 'pipe'
            });
            fs.rmSync(path.join(dir, 'node_modules', 'eslint'), {
                recursive: true,
                force: true
            });

            const failure = captureFailure(
                'npx maritime analyze --graph graph.json --metrics metrics.json --report report.md',
                dir
            );
            expect(failure.exitCode).toBe(2);
            expect(failure.output).toContain('ESLint is not installed');
            expect(failure.output).toContain('requires ESLint 9+ as a peer dependency');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }, 60000);

    it('unsupported ESLint 8 peer dependency fails with exit code 2 and actionable guidance', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maritime-eslint-8-'));
        try {
            fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
            fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
                name: 'eslint-8-fixture',
                version: '1.0.0',
                type: 'module'
            }));
            fs.writeFileSync(path.join(dir, 'eslint.config.js'), 'export default [];\n');
            fs.writeFileSync(path.join(dir, 'src', 'index.ts'), 'export const x = 1;\n');
            fs.writeFileSync(path.join(dir, 'graph.json'), JSON.stringify({
                modules: [{ source: 'src/index.ts', valid: true, dependencies: [], dependents: [] }],
                summary: {
                    error: 0,
                    ignore: 0,
                    info: 0,
                    totalCruised: 1,
                    violations: [],
                    warn: 0,
                    optionsUsed: {}
                }
            }));
            execSync(`npm install "${tarballPath}" --no-save --omit=peer`, {
                cwd: dir,
                stdio: 'pipe'
            });

            const eslintDir = path.join(dir, 'node_modules', 'eslint');
            fs.rmSync(eslintDir, { recursive: true, force: true });
            fs.mkdirSync(eslintDir, { recursive: true });
            fs.writeFileSync(path.join(eslintDir, 'package.json'), JSON.stringify({
                name: 'eslint',
                version: '8.57.0',
                main: 'index.js'
            }));
            fs.writeFileSync(
                path.join(eslintDir, 'index.js'),
                'module.exports = { ESLint: class { static version = "8.57.0"; } };'
            );

            const failure = captureFailure(
                'npx maritime analyze --graph graph.json --metrics metrics.json --report report.md',
                dir
            );
            expect(failure.exitCode).toBe(2);
            expect(failure.output).toContain('Unsupported ESLint version (v8.57.0)');
            expect(failure.output).toContain('requires ESLint >=9.0.0');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }, 60000);

    it('composite action declares the full consumer and graph presentation contract', () => {
        const action = fs.readFileSync(path.join(process.cwd(), 'action.yml'), 'utf8');
        for (const input of [
            'node-version',
            'cli-source',
            'source-roots',
            'depcruise-config',
            'output-dir',
            'fail-on-unmeasured',
            'upload-artifact',
            'artifact-name',
            'render-graph',
            'graph-output',
            'graph-profile',
            'external-packages',
            'folder-grouping',
            'module-aggregation',
            'aggregation-depth',
            'edge-labels',
            'layout-direction',
            'rank-constraints',
            'layout-density',
            'visual-theme',
            'source-root-grouping',
            'edge-presentation',
            'cluster-ranking',
            'output-order'
        ]) {
            expect(action).toContain(`${input}:`);
        }

        expect(action).toContain('actions/setup-node');
        expect(action).toContain('analyze');
        expect(action).toContain('validate');
        expect(action).toContain('actions/upload-artifact');
        expect(action).toContain('architecture-overview');
        expect(action).toContain('@dependency-maritime/cli@0.1.0-beta.11');
    });

    it('executable composite action analysis path works in a clean consumer', () => {
        const dir = path.join(tmpRoot, 'action-consumer');
        fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
        fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
        writePackage(dir, 'action-consumer');
        fs.writeFileSync(
            path.join(dir, 'src', 'app.ts'),
            'import { helper } from "../lib/helper"; export const app = helper;\n'
        );
        fs.writeFileSync(path.join(dir, 'lib', 'helper.ts'), 'export const helper = 1;\n');

        const parsed = yaml.load(
            fs.readFileSync(path.join(process.cwd(), 'action.yml'), 'utf8')
        ) as CompositeAction;
        const runBlocks = parsed.runs.steps
            .map(step => step.run)
            .filter((run): run is string => Boolean(run));
        expect(runBlocks.length).toBeGreaterThanOrEqual(3);

        const envFile = path.join(dir, 'github_env');
        fs.writeFileSync(envFile, '');
        fs.writeFileSync(path.join(dir, 'run.sh'), `
set -e
export GITHUB_ENV="${envFile}"
${runBlocks[0]}
set -a; . "$GITHUB_ENV"; set +a
${runBlocks[1]}
set -a; . "$GITHUB_ENV"; set +a
${runBlocks[2]}
`);

        const output = execSync('bash run.sh', {
            cwd: dir,
            env: {
                ...process.env,
                INPUT_CLI_SOURCE: '',
                MARITIME_CLI_TEST_SOURCE: tarballPath,
                INPUT_SOURCE_ROOTS: 'src lib',
                INPUT_OUTPUT_DIR: '.maritime',
                INPUT_FAIL_ON_UNMEASURED: 'true'
            },
            encoding: 'utf8'
        });

        expect(output).toContain('Complexity Report Updated and Metrics Exported!');
        expect(output).toContain('Artifact Directory Contract Validated!');
        for (const file of [
            'manifest.json',
            'dependency-graph.json',
            'complexity-metrics.json',
            'complexity-report.md'
        ]) {
            expect(fs.existsSync(path.join(dir, '.maritime', file))).toBe(true);
        }
    }, 60000);
});
