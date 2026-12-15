import type { Finding, PolicyDecision } from '../contracts/privacy';
import type { BBox, Element, PageSnapshot } from '../contracts/snapshot';
import { isFormValueControl } from '../privacy/detectors/utils';
import { DIRECT_SECRET_CLASSES } from '../privacy/types';
import { cssBboxToScreenshotBbox, type PixelSize } from './coordinates';

export interface ComputeRedactedRectsInput {
  snapshot: PageSnapshot;
  policyDecision: PolicyDecision;
  findings: readonly Finding[];
  screenshotSize: PixelSize;
}

function isPasswordField(el: Element): boolean {
  if (el.inputType?.toLowerCase() === 'password') {
    return true;
  }
  const ac = el.autocomplete?.toLowerCase() ?? '';
  return ac === 'current-password' || ac === 'new-password';
}

/**
 * Selects which element IDs must be blacked out on screenshots:
 * password fields ALWAYS, plus finding elements and Strict filled inputs
 * allowed under the active policy.
 */
export function getRedactedElementIds(
  snapshot: PageSnapshot,
  policyDecision: PolicyDecision,
  findings: readonly Finding[],
): Set<string> {
  const ids = new Set<string>();

  for (const el of snapshot.elements) {
    if (isPasswordField(el)) {
      ids.add(el.id);
      continue;
    }
    if (
      policyDecision.privacyLevel !== 'direct' &&
      policyDecision.maskAllInputs &&
      isFormValueControl(el) &&
      el.value !== undefined &&
      el.value.length > 0
    ) {
      ids.add(el.id);
    }
  }

  for (const finding of findings) {
    if (policyDecision.privacyLevel === 'direct') {
      if (!policyDecision.keepSecretRefs || !DIRECT_SECRET_CLASSES.has(finding.class)) {
        continue;
      }
    }
    ids.add(finding.elementId);
  }

  return ids;
}

/**
 * Maps DOM-derived sensitive element bounding boxes into physical screenshot pixel
 * rectangles, accounting for DPR, zoom scale, and scroll bounds.
 */
export function computeRedactedScreenshotRects(input: ComputeRedactedRectsInput): BBox[] {
  const { snapshot, policyDecision, findings, screenshotSize } = input;
  const targetIds = getRedactedElementIds(snapshot, policyDecision, findings);
  const rects: BBox[] = [];

  for (const el of snapshot.elements) {
    if (!targetIds.has(el.id)) {
      continue;
    }
    const box = cssBboxToScreenshotBbox(el.bbox, snapshot.viewport, screenshotSize);
    if (box) {
      rects.push(box);
    }
  }

  return rects;
}
