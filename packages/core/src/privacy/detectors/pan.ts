import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings, hasContextKeyword, hasElementLabelContext } from './utils';

const PAN_PATTERN = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
const PAN_STRICT_PATTERN = /^[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]$/;
const PAN_CONTEXT_PATTERN = /\b(?:pan|permanent\s*account|income\s*tax)\b/i;

/**
 * Regex detector for Indian Permanent Account Numbers (PAN).
 * Matches valid holder-type 4th letters (`ABCFGHLJPT`) unconditionally and lenient shapes with context.
 */
export const panDetector: PrivacyDetector = {
  id: 'pan',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'pan',
      piiClass: 'PAN',
      confidence: (raw) => (PAN_STRICT_PATTERN.test(raw) ? 0.94 : 0.82),
      pattern: PAN_PATTERN,
      validate(rawMatch, fullText, start, end, el) {
        if (PAN_STRICT_PATTERN.test(rawMatch)) {
          return true;
        }
        if (hasElementLabelContext(el, PAN_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, PAN_CONTEXT_PATTERN, 40);
      },
    });
  },
};
