import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  collectRegexFindings,
  hasContextKeyword,
  hasElementLabelContext,
  hasNonDigitBoundaries,
  passesVerhoeff,
} from './utils';

const AADHAAR_PATTERN = /[2-9]\d{3}(?:[ -]?\d{4}){2}/g;
const AADHAAR_CONTEXT_PATTERN = /(?:\b(?:aadhaar|aadhar|uid|uidai)\b|आधार|ఆధార్)/i;

/**
 * Regex + Verhoeff checksum detector for 12-digit Indian Aadhaar numbers.
 * Also masks near-miss Aadhaar-shaped numbers when an Aadhaar/UID keyword (incl. Hindi/Telugu)
 * sits within 40 chars or inside a labelled Aadhaar field.
 */
export const aadhaarDetector: PrivacyDetector = {
  id: 'aadhaar',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'aadhaar',
      piiClass: 'AADHAAR',
      confidence: (raw) => (passesVerhoeff(raw.replace(/\D/g, '')) ? 0.95 : 0.82),
      pattern: AADHAAR_PATTERN,
      validate(rawMatch, fullText, start, end, el) {
        if (!hasNonDigitBoundaries(fullText, start, end)) {
          return false;
        }
        const digits = rawMatch.replace(/\D/g, '');
        if (passesVerhoeff(digits)) {
          return true;
        }
        if (hasElementLabelContext(el, AADHAAR_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, AADHAAR_CONTEXT_PATTERN, 40);
      },
    });
  },
};
