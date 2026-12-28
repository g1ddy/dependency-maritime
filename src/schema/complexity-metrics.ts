import { z } from 'zod';

const HotspotCategorySchema = z.enum([
  'active-hotspot',
  'deletion-candidate',
  'stability-hub',
  'normal',
]);

const ComplexityMetricSchema = z.object({
  complexity: z.number(),
  loc: z.number(),
  instability: z.number().optional(),
  fanIn: z.number().optional(),
  fanOut: z.number().optional(),
  centrality: z.number().min(0).max(1).optional(),
  deadCodeFindings: z.number().int().nonnegative().optional(),
  isDeadFile: z.boolean().optional(),
  hotspotCategory: HotspotCategorySchema.optional(),
  scanned: z.boolean().optional(),
});

export const ComplexityMetricsMapSchema = z.record(z.string(), ComplexityMetricSchema);

export type HotspotCategory = z.infer<typeof HotspotCategorySchema>;
