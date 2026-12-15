import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  collectRegexFindings,
  hasContextKeyword,
  hasElementLabelContext,
  hasNonDigitBoundaries,
} from './utils';

const PRAN_PATTERN = /(?:\d[ -]?){11}\d/g;
const PRAN_CONTEXT_PATTERN = /\b(?:pran|nps|pension[\s_-]*(?:id|no|number|account))\b/i;

/** Context-only detector for 12-digit NPS Permanent Retirement Account Numbers (PRAN). */
export const pranDetector: PrivacyDetector = {
  id: 'pran',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'pran',
      piiClass: 'PRAN',
      confidence: 0.91,
      pattern: PRAN_PATTERN,
      validate(_raw, fullText, start, end, el) {
        if (!hasNonDigitBoundaries(fullText, start, end)) {
          return false;
        }
        if (hasElementLabelContext(el, PRAN_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, PRAN_CONTEXT_PATTERN, 40);
      },
    });
  },
};
