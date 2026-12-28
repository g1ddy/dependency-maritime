import { z } from 'zod';

export const HotspotCategorySchema = z.enum([
  'active-hotspot',
  'deletion-candidate',
  'stability-hub',
  'normal',
]);

export const ComplexityMetricSchema = z.object({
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
export type ComplexityMetricsMap = z.infer<typeof ComplexityMetricsMapSchema>;
