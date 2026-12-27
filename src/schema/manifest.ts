import { z } from 'zod';
import { DeadCodeAnalyzerStatusSchema, DeadCodeConfigSourceSchema } from './dead-code';

export const MANIFEST_SCHEMA_VERSION = '1.0.0';

export const ArtifactManifestArtifactsSchema = z.object({
  graph: z.string().min(1),
  metrics: z.string().min(1),
  report: z.string().min(1),
  deadCode: z.string().min(1).optional(),
});

export const ArchitectureDebtSummarySchema = z.object({
  baselineCount: z.number().int().nonnegative(),
  existingDebtCount: z.number().int().nonnegative(),
  newViolationCount: z.number().int().nonnegative(),
  resolvedCount: z.number().int().nonnegative(),
});

export const ChangeImpactSummarySchema = z.object({
  baseRevision: z.string().nullable(),
  /** @deprecated Compatibility alias for directlyChangedGraphCount in schema 1.0.0. */
  directlyChangedCount: z.number().int().nonnegative(),
  gitChangedCount: z.number().int().nonnegative().optional(),
  directlyChangedGraphCount: z.number().int().nonnegative().optional(),
  transitiveImpactCount: z.number().int().nonnegative(),
  affectedFolderCount: z.number().int().nonnegative(),
  impactRatio: z.number().min(0).max(1),
});

export const NamespaceMetricSchema = z.object({
  folder: z.string(),
  moduleCount: z.number().int().nonnegative(),
  afferentCoupling: z.number().int().nonnegative(),
  efferentCoupling: z.number().int().nonnegative(),
  instability: z.number().min(0).max(1),
});

export const ArchitectureSummarySchema = z.object({
  namespaces: z.array(NamespaceMetricSchema).optional(),
});

export const DeadCodeManifestSummarySchema = z.object({
  status: DeadCodeAnalyzerStatusSchema,
  analyzer: z.string().min(1),
  version: z.string().nullable(),
  configSource: DeadCodeConfigSourceSchema.optional(),
  unusedFiles: z.number().int().nonnegative(),
  unusedExports: z.number().int().nonnegative(),
  unusedTypes: z.number().int().nonnegative(),
  unusedDependencies: z.number().int().nonnegative(),
  unlistedDependencies: z.number().int().nonnegative(),
  unresolvedImports: z.number().int().nonnegative(),
  newFindingsCount: z.number().int().nonnegative().optional(),
  error: z.string().optional(),
});

export const MaintainabilityDimensionsSchema = z.object({
  complexitySeverity: z.number().min(0),
  locSeverity: z.number().min(0),
  couplingSeverity: z.number().min(0),
  deadCodeRatio: z.number().min(0).max(1).optional(),
  architectureDebtCount: z.number().int().nonnegative().optional(),
});

export const MaintainabilitySummarySchema = z.object({
  score: z.number().min(0).max(100),
  dimensions: MaintainabilityDimensionsSchema,
  counts: z.object({
    activeHotspots: z.number().int().nonnegative(),
    deletionCandidates: z.number().int().nonnegative(),
    stabilityHubs: z.number().int().nonnegative(),
  }),
});

export const ArtifactManifestSummarySchema = z.object({
  totalFiles: z.number().int().nonnegative(),
  healthScore: z.number(),
  scannedCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative(),
  architectureDebt: ArchitectureDebtSummarySchema.optional(),
  changeImpact: ChangeImpactSummarySchema.optional(),
  architecture: ArchitectureSummarySchema.optional(),
  deadCode: DeadCodeManifestSummarySchema.optional(),
  maintainability: MaintainabilitySummarySchema.optional(),
});

export const ArtifactManifestSchema = z.object({
  schemaVersion: z.literal(MANIFEST_SCHEMA_VERSION),
  toolVersion: z.string().min(1),
  generatedAt: z.string(),
  sourceRoots: z.array(z.string()).min(1),
  artifacts: ArtifactManifestArtifactsSchema,
  summary: ArtifactManifestSummarySchema,
});

export type MaintainabilityDimensions = z.infer<typeof MaintainabilityDimensionsSchema>;
export type MaintainabilitySummary = z.infer<typeof MaintainabilitySummarySchema>;
export type DeadCodeManifestSummary = z.infer<typeof DeadCodeManifestSummarySchema>;
export type ArtifactManifestArtifacts = z.infer<typeof ArtifactManifestArtifactsSchema>;
export type ArtifactManifestSummary = z.infer<typeof ArtifactManifestSummarySchema>;
export type ArtifactManifest = z.infer<typeof ArtifactManifestSchema>;
