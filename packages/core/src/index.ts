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
  CaptureTimingsSchema,
  DomQualitySchema,
  ElementSchema,
  ElementStateSchema,
  ExportDebugBundleRequestSchema,
  ExportDebugBundleResponseSchema,
  FrameInfoSchema,
  PageSnapshotSchema,
  SnapshotDiffSchema,
  ViewportSchema,
  parseCaptureAxTreeRequest,
  parseCaptureAxTreeResponse,
  parseCapturePageRequest,
  parseCapturePageResponse,
  parseExportDebugBundleRequest,
  parseExportDebugBundleResponse,
  parsePageSnapshot,
  type BBox,
  type CaptureAxTreeRequest,
  type CaptureAxTreeResponse,
  type CapturePageRequest,
  type CapturePageResponse,
  type CaptureTimings,
  type DomQuality,
  type Element,
  type ElementState,
  type ExportDebugBundleRequest,
  type ExportDebugBundleResponse,
  type FrameInfo,
  type PageSnapshot,
  type SnapshotDiff,
  type Viewport,
} from './contracts/snapshot';

export { compressSnapshot, type CompressSnapshotOptions } from './snapshot/compress';
export {
  computeScreenshotScale,
  cssBboxToScreenshotBbox,
  pageBboxToViewportBbox,
  viewportBboxToPageBbox,
  type CoordinateTransformOptions,
  type PixelSize,
  type ScreenshotScale,
} from './snapshot/coordinates';
export { computeDomQuality, type ComputeDomQualityInput } from './snapshot/dom-quality';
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
