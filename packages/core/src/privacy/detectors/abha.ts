import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  collectRegexFindings,
  hasContextKeyword,
  hasElementLabelContext,
  hasNonDigitBoundaries,
} from './utils';

const ABHA_PATTERN = /(?:\b\d{2}-\d{4}-\d{4}-\d{4}\b|(?:\d[ -]?){13}\d)/g;
const ABHA_CONTEXT_PATTERN = /\b(?:abha|health[\s_-]*id|ayushman|ndhm)\b/i;

/** Detector for 14-digit Indian ABHA health IDs (hyphenated format or context-cued). */
export const abhaDetector: PrivacyDetector = {
  id: 'abha',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'abha',
      piiClass: 'ABHA',
      confidence: 0.92,
      pattern: ABHA_PATTERN,
      validate(rawMatch, fullText, start, end, el) {
        if (!hasNonDigitBoundaries(fullText, start, end)) {
          return false;
        }
        if (/^\d{2}-\d{4}-\d{4}-\d{4}$/.test(rawMatch)) {
          return true;
        }
        if (hasElementLabelContext(el, ABHA_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, ABHA_CONTEXT_PATTERN, 40);
      },
    });
  },
};
