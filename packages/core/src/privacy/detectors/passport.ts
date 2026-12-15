import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings, hasContextKeyword, hasElementLabelContext } from './utils';

const PASSPORT_PATTERN = /\b[A-Z]\d{7}\b/g;
const PASSPORT_CONTEXT_PATTERN = /\bpassport\b/i;

/** Context-gated detector for Indian Passport numbers (1 uppercase letter + 7 digits). */
export const passportDetector: PrivacyDetector = {
  id: 'passport',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'passport',
      piiClass: 'PASSPORT',
      confidence: 0.9,
      pattern: PASSPORT_PATTERN,
      validate(_raw, fullText, start, end, el) {
        if (hasElementLabelContext(el, PASSPORT_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, PASSPORT_CONTEXT_PATTERN, 40);
      },
    });
  },
};
