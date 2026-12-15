import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  collectRegexFindings,
  hasContextKeyword,
  hasNonDigitBoundaries,
  passesLuhn,
} from './utils';

const CARD_PATTERN = /(?:\d[ -]?){12,18}\d/g;
const CARD_CONTEXT_PATTERN = /\b(?:card|credit|debit|cvv|cc|pan|visa|mastercard|rupay|amex)\b/i;

/**
 * Regex + Luhn checksum detector for payment card numbers.
 * Falls back to masking near-miss numbers failing Luhn when a card keyword sits within 40 chars
 * or inside a card-labelled field.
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
        if (passesLuhn(digits)) {
          return true;
        }
        if (digits.length < 13 || digits.length > 19 || /^(\d)\1+$/.test(digits)) {
          return false;
        }
        const labelContext = [el.autocomplete, el.fieldName, el.name].filter(Boolean).join(' ');
        if (/cc-number|\bcard\b/i.test(labelContext)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, CARD_CONTEXT_PATTERN, 40);
      },
    });
  },
};
