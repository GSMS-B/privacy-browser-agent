import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  collectRegexFindings,
  hasContextKeyword,
  hasElementLabelContext,
  hasNonDigitBoundaries,
} from './utils';

const CKYC_PATTERN = /\b\d{14}\b/g;
const CKYC_CONTEXT_PATTERN = /\b(?:ckyc|central[\s_-]*kyc|kyc[\s_-]*(?:no|number|id))\b/i;

/** Context-gated detector for 14-digit Indian Central KYC (CKYC) numbers. */
export const ckycDetector: PrivacyDetector = {
  id: 'ckyc',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'ckyc',
      piiClass: 'CKYC',
      confidence: 0.9,
      pattern: CKYC_PATTERN,
      validate(_rawMatch, fullText, start, end, el) {
        if (!hasNonDigitBoundaries(fullText, start, end)) {
          return false;
        }
        if (hasElementLabelContext(el, CKYC_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, CKYC_CONTEXT_PATTERN, 40);
      },
    });
  },
};
