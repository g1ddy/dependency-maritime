import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyDeadCodeReport } from './knip-adapter';
import { filterIndirectlyReferencedDependencies } from './indirect-dependencies';

const tempDirs: string[] = [];

function createTempRepo(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maritime-indirect-deps-'));
    tempDirs.push(dir);
    return dir;
}

function writeJson(filePath: string, data: unknown): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function writeText(filePath: string, content: string): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, 'utf8');
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop();
        if (dir) {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }
});

describe('filterIndirectlyReferencedDependencies', () => {
    it('returns the report unchanged when unusedDependencies is empty', () => {
        const report = createEmptyDeadCodeReport({ version: '6.59.0', status: 'measured', configSource: 'discovered' });
        const filtered = filterIndirectlyReferencedDependencies(report, process.cwd());
        expect(filtered).toBe(report);
    });

    it('demotes undeclared entry-file references and peer/optional deps while keeping truly unused and owned deps', () => {
        const repo = createTempRepo();
        writeJson(path.join(repo, 'package.json'), {
            name: 'consumer-fixture',
            dependencies: {
                elkjs: '^0.11.1',
                'peer-host': '^1.0.0',
                'opt-host': '^1.0.0',
                vite: '^7.0.0',
            },
            devDependencies: {
                'web-worker': '^1.5.0',
                'peer-pkg': '^1.0.0',
                'opt-pkg': '^1.0.0',
                postcss: '^8.5.0',
                autoprefixer: '^10.4.0',
            },
        });

        // elkjs: undeclared require('web-worker') in lib/main.js
        writeJson(path.join(repo, 'node_modules/elkjs/package.json'), {
            name: 'elkjs',
            main: 'lib/main',
        });
        writeText(
            path.join(repo, 'node_modules/elkjs/lib/main.js'),
            `const Worker = require('web-worker'); module.exports = Worker;`
        );

        // peer-host: declares peer-pkg in peerDependencies
        writeJson(path.join(repo, 'node_modules/peer-host/package.json'), {
            name: 'peer-host',
            peerDependencies: { 'peer-pkg': '^1.0.0' },
        });

        // opt-host: declares opt-pkg in optionalDependencies
        writeJson(path.join(repo, 'node_modules/opt-host/package.json'), {
            name: 'opt-host',
            optionalDependencies: { 'opt-pkg': '^1.0.0' },
        });

        // vite: owns postcss in its own dependencies -> root postcss should STAY unused
        writeJson(path.join(repo, 'node_modules/vite/package.json'), {
            name: 'vite',
            main: 'dist/index.js',
            dependencies: { postcss: '^8.5.0' },
        });
        writeText(
            path.join(repo, 'node_modules/vite/dist/index.js'),
            `import postcss from 'postcss'; export default postcss;`
        );

        const report = createEmptyDeadCodeReport({ version: '6.59.0', status: 'measured', configSource: 'discovered' });
        report.unusedDependencies = [
            { name: 'autoprefixer', packageFile: 'package.json', isDev: true },
            { name: 'opt-pkg', packageFile: 'package.json', isDev: true },
            { name: 'peer-pkg', packageFile: 'package.json', isDev: true },
            { name: 'postcss', packageFile: 'package.json', isDev: true },
            { name: 'web-worker', packageFile: 'package.json', isDev: true },
        ];
        report.summary.unusedDependencies = report.unusedDependencies.length;

        const filtered = filterIndirectlyReferencedDependencies(report, repo);

        expect(filtered.summary.unusedDependencies).toBe(2);
        expect(filtered.unusedDependencies.map(d => d.name)).toEqual(['autoprefixer', 'postcss']);
        expect(filtered.indirectlyReferencedDependencies).toEqual([
            {
                name: 'opt-pkg',
                packageFile: 'package.json',
                isDev: true,
                referencedBy: ['opt-host (optionalDependency)'],
            },
            {
                name: 'peer-pkg',
                packageFile: 'package.json',
                isDev: true,
                referencedBy: ['peer-host (peerDependency)'],
            },
            {
                name: 'web-worker',
                packageFile: 'package.json',
                isDev: true,
                referencedBy: ['elkjs (lib/main.js)'],
            },
        ]);
    });
});
