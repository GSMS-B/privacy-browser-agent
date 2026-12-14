import { z } from 'zod';

/**
 * Minimal Phase 0 boundary schema proving Zod + Vitest + strict TS work.
 * Future contracts (PageSnapshot, Action, etc.) will be added in their own phases.
 */
export const PackageHealthSchema = z.object({
  package: z.string().min(1),
  ready: z.boolean(),
});

export type PackageHealth = z.infer<typeof PackageHealthSchema>;

/** Validates an unknown payload against {@link PackageHealthSchema}. */
export function parsePackageHealth(input: unknown): PackageHealth {
  return PackageHealthSchema.parse(input);
}
