import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings, hasContextKeyword, hasNonDigitBoundaries } from './utils';

const SSN_PATTERN = /(?:\b\d{3}-\d{2}-\d{4}\b|\b\d{9}\b)/g;
const SSN_CONTEXT_PATTERN = /\b(?:ssn|social[\s_-]*security)\b/i;

function isValidSsnDigits(digits: string): boolean {
  if (!/^\d{9}$/.test(digits)) {
    return false;
  }
  const area = Number(digits.slice(0, 3));
  const group = Number(digits.slice(3, 5));
  const serial = Number(digits.slice(5));
  if (area === 0 || area === 666 || area >= 900) return false;
  if (group === 0 || serial === 0) return false;
  return true;
}

/** Detector for US Social Security Numbers (hyphenated or context-cued 9-digit). */
export const ssnDetector: PrivacyDetector = {
  id: 'ssn',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'ssn',
      piiClass: 'SSN',
      confidence: 0.92,
      pattern: SSN_PATTERN,
      validate(rawMatch, fullText, start, end, el) {
        if (!hasNonDigitBoundaries(fullText, start, end)) {
          return false;
        }
        const digits = rawMatch.replace(/\D/g, '');
        if (!isValidSsnDigits(digits)) {
          return false;
        }
        if (rawMatch.includes('-')) {
          return true;
        }
        const label = [el.fieldName, el.name].filter(Boolean).join(' ');
        if (SSN_CONTEXT_PATTERN.test(label)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, SSN_CONTEXT_PATTERN, 40);
      },
    });
  },
};
