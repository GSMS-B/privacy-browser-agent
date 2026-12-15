import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  collectRegexFindings,
  hasContextKeyword,
  hasElementLabelContext,
  hasNonDigitBoundaries,
  passesLuhn,
} from './utils';

const CARD_PATTERN = /(?<![A-Za-z0-9])(?:\d[ -]?){12,18}\d/g;
const CARD_CONTEXT_PATTERN = /\b(?:card|credit|debit|cvv2?|cvc|cc|visa|mastercard|rupay|amex)\b/i;

/**
 * Regex + Luhn checksum detector for payment card numbers.
 * Requires a plausible IIN prefix (`2-6` or `8`) for bare Luhn matches, or
 * a card keyword within 40 chars / labelled field for near-miss card typos.
 */
export const cardDetector: PrivacyDetector = {
  id: 'card',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'card',
      piiClass: 'CARD',
      confidence: (raw) => (passesLuhn(raw.replace(/\D/g, '')) ? 0.95 : 0.82),
      pattern: CARD_PATTERN,
      validate(rawMatch, fullText, start, end, el) {
        if (!hasNonDigitBoundaries(fullText, start, end)) {
          return false;
        }
        const digits = rawMatch.replace(/\D/g, '');
        if (digits.length < 13 || digits.length > 19 || /^(\d)\1+$/.test(digits)) {
          return false;
        }
        if (/^[2-6]|^8/.test(digits) && passesLuhn(digits)) {
          return true;
        }
        if (el.autocomplete?.toLowerCase().includes('cc-number')) {
          return true;
        }
        if (hasElementLabelContext(el, /\bcard\b/i)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, CARD_CONTEXT_PATTERN, 40);
      },
    });
  },
};
