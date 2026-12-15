import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  collectRegexFindings,
  hasContextKeyword,
  hasNonDigitBoundaries,
  passesVerhoeff,
} from './utils';

const AADHAAR_PATTERN = /[2-9]\d{3}(?:[ -]?\d{4}){2}/g;
const AADHAAR_CONTEXT_PATTERN = /\b(?:aadhaar|aadhar|uid|uidai|vid)\b/i;

/**
 * Regex + Verhoeff checksum detector for 12-digit Indian Aadhaar numbers.
 * Also masks near-miss Aadhaar-shaped numbers when an Aadhaar/UID keyword is within 40 chars
 * or inside a labelled Aadhaar field.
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
        const labelContext = [el.fieldName, el.name].filter(Boolean).join(' ');
        if (AADHAAR_CONTEXT_PATTERN.test(labelContext)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, AADHAAR_CONTEXT_PATTERN, 40);
      },
    });
  },
};
