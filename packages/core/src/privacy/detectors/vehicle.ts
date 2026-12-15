import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  INDIAN_STATE_CODE_PATTERN,
  collectRegexFindings,
  hasContextKeyword,
  hasElementLabelContext,
} from './utils';

const VEHICLE_STRICT_CHECK = new RegExp(
  `^(?:${INDIAN_STATE_CODE_PATTERN}[-\\s]?\\d{1,2}[-\\s]?[A-Z]{1,3}[-\\s]?\\d{4}|DL[-\\s]?\\d{1,2}[A-Z]{1,2}[-\\s]?[A-Z]{1,2}[-\\s]?\\d{4}|\\d{2}[-\\s]?BH[-\\s]?\\d{4}[-\\s]?[A-HJ-NP-Z]{1,2})$`,
);
const VEHICLE_PATTERN = new RegExp(
  `(?<![A-Z0-9])(?:DL[-\\s]?\\d{1,2}[A-Z]{1,2}[-\\s]?[A-Z]{1,2}[-\\s]?\\d{4}|${INDIAN_STATE_CODE_PATTERN}[-\\s]?\\d{1,2}[-\\s]?[A-Z]{0,3}[-\\s]?\\d{1,4}|\\d{2}[-\\s]?BH[-\\s]?\\d{4}[-\\s]?[A-HJ-NP-Z]{1,2})(?![0-9A-Z])`,
  'g',
);
const VEHICLE_CONTEXT_PATTERN =
  /\b(?:vehicle|reg(?:istration)?\.?\s*(?:no|number)|number\s*plate|rc\s*(?:no|number)?|car\s*(?:no|number)|bike\s*(?:no|number))\b/i;

/**
 * Regex detector for Indian vehicle registration numbers across all State/UT codes (incl. TG/UA),
 * Delhi 3C plates, BH series, plus context-gated short/vintage series.
 */
export const vehicleDetector: PrivacyDetector = {
  id: 'vehicle',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'vehicle',
      piiClass: 'VEHICLE',
      confidence: (raw) => (VEHICLE_STRICT_CHECK.test(raw) ? 0.92 : 0.8),
      pattern: VEHICLE_PATTERN,
      validate(rawMatch, fullText, start, end, el) {
        if (VEHICLE_STRICT_CHECK.test(rawMatch)) {
          return true;
        }
        if (hasElementLabelContext(el, VEHICLE_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, VEHICLE_CONTEXT_PATTERN, 40);
      },
    });
  },
};
