import { z } from 'zod';

export const DEAD_CODE_SCHEMA_VERSION = '1.0.0';

export const DeadCodeAnalyzerStatusSchema = z.enum(['measured', 'skipped', 'failed']);
export const DeadCodeConfigSourceSchema = z.enum(['explicit', 'discovered', 'fallback', 'none']);

export const DeadCodeSymbolFindingSchema = z.object({
  file: z.string().min(1),
  symbol: z.string().min(1),
  line: z.number().int().positive().optional(),
  col: z.number().int().nonnegative().optional(),
});

export const DeadCodeDependencyFindingSchema = z.object({
  name: z.string().min(1),
  packageFile: z.string().min(1),
  isDev: z.boolean(),
  line: z.number().int().positive().optional(),
});

export const DeadCodeIndirectDependencyFindingSchema = DeadCodeDependencyFindingSchema.extend({
  referencedBy: z.array(z.string().min(1)).min(1),
});

export const DeadCodeUnlistedFindingSchema = z.object({
  name: z.string().min(1),
  file: z.string().min(1),
  line: z.number().int().positive().optional(),
  col: z.number().int().nonnegative().optional(),
});

export const DeadCodeUnresolvedFindingSchema = z.object({
  specifier: z.string().min(1),
  file: z.string().min(1),
  line: z.number().int().positive().optional(),
  col: z.number().int().nonnegative().optional(),
});

export const DeadCodePerFileCountSchema = z.object({
  unusedFile: z.boolean(),
  unusedExports: z.number().int().nonnegative(),
  unusedTypes: z.number().int().nonnegative(),
  unlistedDependencies: z.number().int().nonnegative(),
  unresolvedImports: z.number().int().nonnegative(),
});

export const DeadCodeSummarySchema = z.object({
  unusedFiles: z.number().int().nonnegative(),
  unusedExports: z.number().int().nonnegative(),
  unusedTypes: z.number().int().nonnegative(),
  unusedDependencies: z.number().int().nonnegative(),
  unlistedDependencies: z.number().int().nonnegative(),
  unresolvedImports: z.number().int().nonnegative(),
  affectedFiles: z.number().int().nonnegative(),
});

export const DeadCodeReportSchema = z.object({
  schemaVersion: z.literal(DEAD_CODE_SCHEMA_VERSION),
  analyzer: z.object({
    name: z.literal('knip'),
    version: z.string().nullable(),
    status: DeadCodeAnalyzerStatusSchema,
    configSource: DeadCodeConfigSourceSchema,
    error: z.string().optional(),
  }),
  summary: DeadCodeSummarySchema,
  unusedFiles: z.array(z.string().min(1)),
  unusedExports: z.array(DeadCodeSymbolFindingSchema),
  unusedTypes: z.array(DeadCodeSymbolFindingSchema),
  unusedDependencies: z.array(DeadCodeDependencyFindingSchema),
  indirectlyReferencedDependencies: z.array(DeadCodeIndirectDependencyFindingSchema).optional(),
  unlistedDependencies: z.array(DeadCodeUnlistedFindingSchema),
  unresolvedImports: z.array(DeadCodeUnresolvedFindingSchema),
  perFileCounts: z.record(z.string(), DeadCodePerFileCountSchema),
});

export type DeadCodeAnalyzerStatus = z.infer<typeof DeadCodeAnalyzerStatusSchema>;
export type DeadCodeConfigSource = z.infer<typeof DeadCodeConfigSourceSchema>;
export type DeadCodeSymbolFinding = z.infer<typeof DeadCodeSymbolFindingSchema>;
export type DeadCodeDependencyFinding = z.infer<typeof DeadCodeDependencyFindingSchema>;
export type DeadCodeIndirectDependencyFinding = z.infer<typeof DeadCodeIndirectDependencyFindingSchema>;
export type DeadCodeUnlistedFinding = z.infer<typeof DeadCodeUnlistedFindingSchema>;
export type DeadCodeUnresolvedFinding = z.infer<typeof DeadCodeUnresolvedFindingSchema>;
export type DeadCodePerFileCount = z.infer<typeof DeadCodePerFileCountSchema>;
export type DeadCodeSummary = z.infer<typeof DeadCodeSummarySchema>;
export type DeadCodeReport = z.infer<typeof DeadCodeReportSchema>;
