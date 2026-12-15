import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  collectRegexFindings,
  hasContextKeyword,
  hasElementLabelContext,
  hasNonDigitBoundaries,
} from './utils';

const UAN_PATTERN = /(?:\d[ -]?){11}\d/g;
const UAN_CONTEXT_PATTERN = /\b(?:uan|epf|epfo|pf[\s_-]*(?:no|number|account)|provident)\b/i;

/** Context-only detector for 12-digit EPFO Universal Account Numbers (UAN). */
export const uanDetector: PrivacyDetector = {
  id: 'uan',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'uan',
      piiClass: 'UAN',
      confidence: 0.91,
      pattern: UAN_PATTERN,
      validate(_raw, fullText, start, end, el) {
        if (!hasNonDigitBoundaries(fullText, start, end)) {
          return false;
        }
        if (hasElementLabelContext(el, UAN_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, UAN_CONTEXT_PATTERN, 40);
      },
    });
  },
};
