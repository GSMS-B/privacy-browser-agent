import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  INDIAN_STATE_CODE_PATTERN,
  collectRegexFindings,
  hasContextKeyword,
  hasElementLabelContext,
} from './utils';

const DL_STRICT_PATTERN = new RegExp(
  `(?<![A-Z0-9])${INDIAN_STATE_CODE_PATTERN}[-\\s]?\\d{2}[-\\s]?(?:19\\d{2}|20[0-3]\\d)[-\\s]?\\d{7}(?![0-9])`,
);
const DL_COMBINED_PATTERN = new RegExp(
  `(?<![A-Z0-9])${INDIAN_STATE_CODE_PATTERN}[-\\s]?\\d{2}[-\\s]?(?:(?:19\\d{2}|20[0-3]\\d)[-\\s]?\\d{7}|\\d{9,13})(?![0-9])`,
  'g',
);
const DL_CONTEXT_PATTERN = /\b(?:dl|driv(?:ing|er)|licen[cs]e)\b/i;

/** Regex detector for Indian Driving Licence numbers (strict year-based + context-gated legacy serials). */
export const drivingLicenseDetector: PrivacyDetector = {
  id: 'driving-license',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'driving-license',
      piiClass: 'DL',
      confidence: (raw) => (DL_STRICT_PATTERN.test(raw) ? 0.93 : 0.82),
      pattern: DL_COMBINED_PATTERN,
      validate(rawMatch, fullText, start, end, el) {
        if (DL_STRICT_PATTERN.test(rawMatch)) {
          return true;
        }
        if (hasElementLabelContext(el, DL_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, DL_CONTEXT_PATTERN, 40);
      },
    });
  },
};
