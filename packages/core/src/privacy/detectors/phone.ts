import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings, hasNonDigitBoundaries, passesLuhn } from './utils';

// Matches +91 / 0-prefixed Indian 10-digit mobile, STD landlines, NANP, and E.164 formats.
const PHONE_PATTERN =
  /(?<![\d+])(?:\+91[\s.-]?[6-9]\d{4}[\s.-]?\d{5}|0[6-9]\d{4}[\s.-]?\d{5}|0\d{2,4}[\s-]\d{6,8}|\+\d{1,3}[\s.-]?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{2,4}|\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b|\b[6-9]\d{9}\b|\b[6-9]\d{4}[\s.-]\d{5}\b)/g;

/** Regex detector for Indian mobile/landline numbers and international phones. */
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
        // Reject substrings that sit inside a grouped card, ISBN, or Aadhaar number.
        const prevSlice = fullText.slice(Math.max(0, start - 5), start);
        if (!rawMatch.startsWith('+') && /\d[\s.-]$/.test(prevSlice)) {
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
