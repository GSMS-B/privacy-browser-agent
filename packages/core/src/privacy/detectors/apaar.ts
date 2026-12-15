import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  collectRegexFindings,
  hasContextKeyword,
  hasElementLabelContext,
  hasNonDigitBoundaries,
} from './utils';

const APAAR_PATTERN = /(?:\d[ -]?){11}\d/g;
const APAAR_CONTEXT_PATTERN =
  /\b(?:apaar|academic[\s_-]*bank(?:[\s_-]*of[\s_-]*credits)?|abc[\s_-]*id|permanent[\s_-]*academic)\b/i;
const AADHAAR_EXCLUSION_PATTERN = /(?:\b(?:aadhaar|aadhar|uid|uidai)\b|आधार|ఆధార్)/i;

/**
 * Context-gated detector for 12-digit Indian APAAR (Academic Bank of Credits) student IDs.
 * Rejects all-zero placeholders (`000000000000`) and avoids overlapping Aadhaar-labelled fields.
 */
export const apaarDetector: PrivacyDetector = {
  id: 'apaar',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'apaar',
      piiClass: 'APAAR',
      confidence: 0.91,
      pattern: APAAR_PATTERN,
      validate(rawMatch, fullText, start, end, el) {
        if (!hasNonDigitBoundaries(fullText, start, end)) {
          return false;
        }
        const digits = rawMatch.replace(/\D/g, '');
        if (digits.length !== 12 || /^0{12}$/.test(digits) || /^(\d)\1+$/.test(digits)) {
          return false;
        }
        if (hasContextKeyword(fullText, start, end, AADHAAR_EXCLUSION_PATTERN, 40)) {
          return false;
        }
        if (hasElementLabelContext(el, APAAR_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, APAAR_CONTEXT_PATTERN, 40);
      },
    });
  },
};
