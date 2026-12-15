import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings, hasNonDigitBoundaries, passesLuhn } from './utils';

// Matches +91 / Indian 10-digit mobile numbers and international/US formatted phone numbers.
const PHONE_PATTERN =
  /(?:\+91[\s.-]?[6-9]\d{4}[\s.-]?\d{5}|\+\d{1,3}[\s.-]?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{2,4}|\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b|\b[6-9]\d{9}\b|\b[6-9]\d{4}[\s.-]\d{5}\b)/g;

/** Regex detector for phone numbers including Indian +91 and 10-digit formats. */
export const phoneDetector: PrivacyDetector = {
  id: 'phone',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'phone',
      piiClass: 'PHONE',
      confidence: 0.88,
      pattern: PHONE_PATTERN,
      validate(rawMatch, fullText, start, end) {
        if (!hasNonDigitBoundaries(fullText, start, end)) {
          return false;
        }
        // Reject substrings that are actually embedded inside a grouped card/Aadhaar number.
        const prevSlice = fullText.slice(Math.max(0, start - 5), start);
        if (!rawMatch.startsWith('+') && /\d[\s-]$/.test(prevSlice)) {
          return false;
        }
        const digits = rawMatch.replace(/\D/g, '');
        if (digits.length < 10 || digits.length > 13) {
          return false;
        }
        if (digits.length >= 13 && passesLuhn(digits)) {
          return false;
        }
        return true;
      },
    });
  },
};
