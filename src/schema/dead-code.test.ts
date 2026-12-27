import { describe, expect, it } from 'vitest';
import { DEAD_CODE_SCHEMA_VERSION, DeadCodeReportSchema } from './dead-code';

describe('DeadCodeReportSchema', () => {
  it('validates a complete normalized dead-code report', () => {
    const parsed = DeadCodeReportSchema.parse({
      schemaVersion: DEAD_CODE_SCHEMA_VERSION,
      analyzer: {
        name: 'knip',
        version: '6.59.0',
        status: 'measured',
        configSource: 'fallback',
      },
      summary: {
        unusedFiles: 1,
        unusedExports: 1,
        unusedTypes: 1,
        unusedDependencies: 1,
        unlistedDependencies: 1,
        unresolvedImports: 1,
        affectedFiles: 2,
      },
      unusedFiles: ['src/legacy.ts'],
      unusedExports: [{ file: 'src/utils.ts', symbol: 'unusedHelper', line: 10, col: 14 }],
      unusedTypes: [{ file: 'src/utils.ts', symbol: 'UnusedType', line: 2, col: 13 }],
      unusedDependencies: [{ name: 'lodash', packageFile: 'package.json', isDev: false, line: 12 }],
      unlistedDependencies: [{ name: 'js-yaml', file: 'src/utils.ts', line: 1, col: 20 }],
      unresolvedImports: [{ specifier: './missing', file: 'src/utils.ts', line: 3, col: 19 }],
      perFileCounts: {
        'src/legacy.ts': {
          unusedFile: true,
          unusedExports: 0,
          unusedTypes: 0,
          unlistedDependencies: 0,
          unresolvedImports: 0,
        },
        'src/utils.ts': {
          unusedFile: false,
          unusedExports: 1,
          unusedTypes: 1,
          unlistedDependencies: 1,
          unresolvedImports: 1,
        },
      },
    });

    expect(parsed.schemaVersion).toBe('1.0.0');
    expect(parsed.summary.affectedFiles).toBe(2);
  });

  it('rejects invalid analyzer status', () => {
    const result = DeadCodeReportSchema.safeParse({
      schemaVersion: DEAD_CODE_SCHEMA_VERSION,
      analyzer: {
        name: 'knip',
        version: null,
        status: 'unknown',
        configSource: 'none',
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

    expect(result.success).toBe(false);
  });
});
