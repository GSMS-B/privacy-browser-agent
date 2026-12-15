import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  collectRegexFindings,
  hasContextKeyword,
  hasElementLabelContext,
  hasNonDigitBoundaries,
} from './utils';

const ESIC_PATTERN = /\b\d{17}\b/g;
const ESIC_CONTEXT_PATTERN = /\b(?:esic|esi|insurance[\s_-]*(?:no|number))\b/i;

/** Context-gated detector for 17-digit Indian ESIC employee insurance numbers. */
export const esicDetector: PrivacyDetector = {
  id: 'esic',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'esic',
      piiClass: 'ESIC',
      confidence: 0.9,
      pattern: ESIC_PATTERN,
      validate(_rawMatch, fullText, start, end, el) {
        if (!hasNonDigitBoundaries(fullText, start, end)) {
          return false;
        }
        if (hasElementLabelContext(el, ESIC_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, ESIC_CONTEXT_PATTERN, 40);
      },
    });
  },
};
