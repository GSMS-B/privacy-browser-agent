import { z } from 'zod';

/**
 * Minimal Phase 0 boundary schema proving Zod + Vitest + strict TS work.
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

export {
  BBoxSchema,
  CaptureAxTreeRequestSchema,
  CaptureAxTreeResponseSchema,
  CapturePageRequestSchema,
  CapturePageResponseSchema,
  ElementSchema,
  ElementStateSchema,
  FrameInfoSchema,
  PageSnapshotSchema,
  SnapshotDiffSchema,
  ViewportSchema,
  parseCaptureAxTreeRequest,
  parseCaptureAxTreeResponse,
  parseCapturePageRequest,
  parseCapturePageResponse,
  parsePageSnapshot,
  type BBox,
  type CaptureAxTreeRequest,
  type CaptureAxTreeResponse,
  type CapturePageRequest,
  type CapturePageResponse,
  type Element,
  type ElementState,
  type FrameInfo,
  type PageSnapshot,
  type SnapshotDiff,
  type Viewport,
} from './contracts/snapshot';

export { compressSnapshot, type CompressSnapshotOptions } from './snapshot/compress';
export { diffSnapshots } from './snapshot/diff';
export { hashSnapshot } from './snapshot/hash';
export { mergeFrameSnapshots } from './snapshot/merge';
export {
  estimatePromptTokens,
  estimateTextTokens,
  estimateTokens,
  formatElementLine,
  formatSnapshotForPrompt,
} from './snapshot/tokens';
