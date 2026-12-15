import { z } from 'zod';

/** Axis-aligned bounding box in CSS pixels relative to the frame viewport. */
export const BBoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
});

export type BBox = z.infer<typeof BBoxSchema>;

/** Interactive state flags captured from DOM attributes and properties. */
export const ElementStateSchema = z.object({
  disabled: z.boolean().optional(),
  checked: z.boolean().optional(),
  selected: z.boolean().optional(),
  expanded: z.boolean().optional(),
  required: z.boolean().optional(),
  readonly: z.boolean().optional(),
  focused: z.boolean().optional(),
});

export type ElementState = z.infer<typeof ElementStateSchema>;

/** Single interactive or informative element extracted from DOM (or vision in later phases). */
export const ElementSchema = z.object({
  id: z.string().min(1),
  frameId: z.number().int().nonnegative(),
  role: z.string().min(1),
  tag: z.string().min(1),
  name: z.string(),
  label: z.string().optional(),
  text: z.string().optional(),
  value: z.string().optional(),
  placeholder: z.string().optional(),
  inputType: z.string().optional(),
  autocomplete: z.string().optional(),
  fieldName: z.string().optional(),
  state: ElementStateSchema,
  bbox: BBoxSchema,
  visible: z.boolean(),
  interactive: z.boolean(),
  fingerprint: z.string().min(1),
  source: z.enum(['dom', 'vision']),
});

export type Element = z.infer<typeof ElementSchema>;

/** Metadata for each frame included in a PageSnapshot. */
export const FrameInfoSchema = z.object({
  frameId: z.number().int().nonnegative(),
  parentFrameId: z.number().int().nonnegative().optional(),
  url: z.string(),
  title: z.string().optional(),
  origin: z.string(),
  isTop: z.boolean(),
});

export type FrameInfo = z.infer<typeof FrameInfoSchema>;

/** Viewport dimensions, scroll offset, and optional DPR at snapshot time. */
export const ViewportSchema = z.object({
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
  scrollX: z.number(),
  scrollY: z.number(),
  devicePixelRatio: z.number().positive().optional(),
});

export type Viewport = z.infer<typeof ViewportSchema>;

/** Metric quantifying DOM viewport coverage and canvas presence. */
export const DomQualitySchema = z.object({
  visibleAreaCoverage: z.number().min(0).max(1),
  canvasCount: z.number().int().nonnegative(),
  canvasAreaCoverage: z.number().min(0).max(1),
  likelyCanvasPage: z.boolean(),
  reason: z.string().optional(),
});

export type DomQuality = z.infer<typeof DomQualitySchema>;

/** Capture timing breakdown in milliseconds. */
export const CaptureTimingsSchema = z.object({
  domMs: z.number().nonnegative(),
  screenshotMs: z.number().nonnegative(),
  totalMs: z.number().nonnegative(),
});

export type CaptureTimings = z.infer<typeof CaptureTimingsSchema>;

/** Structured observation of a web page returned by perception. */
export const PageSnapshotSchema = z.object({
  url: z.string(),
  title: z.string(),
  timestamp: z.number().nonnegative(),
  viewport: ViewportSchema,
  frames: z.array(FrameInfoSchema),
  elements: z.array(ElementSchema),
  hash: z.string(),
  domQuality: DomQualitySchema.optional(),
  truncated: z.boolean().optional(),
  totalElementsBeforeBudget: z.number().int().nonnegative().optional(),
  estimatedTokens: z.number().int().nonnegative().optional(),
});

export type PageSnapshot = z.infer<typeof PageSnapshotSchema>;

/** Element-level difference between two consecutive PageSnapshots. */
export const SnapshotDiffSchema = z.object({
  previousHash: z.string(),
  currentHash: z.string(),
  unchangedCount: z.number().int().nonnegative(),
  added: z.array(ElementSchema),
  changed: z.array(ElementSchema),
  removedIds: z.array(z.string()),
});

export type SnapshotDiff = z.infer<typeof SnapshotDiffSchema>;

export function parsePageSnapshot(input: unknown): PageSnapshot {
  return PageSnapshotSchema.parse(input);
}
