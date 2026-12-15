import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  collectRegexFindings,
  hasContextKeyword,
  hasElementLabelContext,
  hasNonDigitBoundaries,
} from './utils';

const VID_PATTERN = /(?:\d[ -]?){15}\d/g;
const VID_CONTEXT_PATTERN = /\b(?:vid|virtual[\s_-]*id|aadhaar|aadhar)\b/i;

/** Context-only detector for 16-digit Aadhaar Virtual IDs (VID). */
export const aadhaarVidDetector: PrivacyDetector = {
  id: 'aadhaar-vid',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'aadhaar-vid',
      piiClass: 'AADHAAR_VID',
      confidence: 0.9,
      pattern: VID_PATTERN,
      validate(rawMatch, fullText, start, end, el) {
        if (!hasNonDigitBoundaries(fullText, start, end)) {
          return false;
        }
        const digits = rawMatch.replace(/\D/g, '');
        if (digits.length !== 16 || /^(\d)\1+$/.test(digits)) {
          return false;
        }
        if (hasElementLabelContext(el, VID_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, VID_CONTEXT_PATTERN, 40);
      },
    });
  },
};
