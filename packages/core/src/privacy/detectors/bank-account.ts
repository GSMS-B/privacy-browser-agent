import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  collectRegexFindings,
  hasContextKeyword,
  hasElementLabelContext,
  hasNonDigitBoundaries,
  passesLuhn,
  passesVerhoeff,
} from './utils';

const BANK_ACCOUNT_PATTERN = /(?:\d[ -]?){8,17}\d/g;
const BANK_CONTEXT_PATTERN = /\b(?:account|acct|a\/c|bank|savings|current|ifsc|iban|neft|rtgs)\b/i;
const IFSC_PRESENT_PATTERN = /\b[A-Z]{4}0[A-Z0-9]{6}\b/;

/** Context-gated detector for bank account numbers (9-18 digits near bank/account/IFSC cues). */
export const bankAccountDetector: PrivacyDetector = {
  id: 'bank-account',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    const hasIfscOnPage = snapshot.elements.some((el) =>
      IFSC_PRESENT_PATTERN.test([el.text, el.value, el.name].filter(Boolean).join(' ')),
    );

    return collectRegexFindings(snapshot, {
      detector: 'bank-account',
      piiClass: 'BANK_ACCOUNT',
      confidence: 0.87,
      pattern: BANK_ACCOUNT_PATTERN,
      validate(rawMatch, fullText, start, end, el) {
        if (!hasNonDigitBoundaries(fullText, start, end)) {
          return false;
        }
        const digits = rawMatch.replace(/\D/g, '');
        if (digits.length < 9 || digits.length > 18 || /^(\d)\1+$/.test(digits)) {
          return false;
        }
        if (passesLuhn(digits) || passesVerhoeff(digits)) {
          return false;
        }
        if (hasElementLabelContext(el, /\b(?:account|acct|a\/c|bank)\b/i)) {
          return true;
        }
        if (hasContextKeyword(fullText, start, end, BANK_CONTEXT_PATTERN, 40)) {
          return true;
        }
        return hasIfscOnPage && /\b(?:account|a\/c|acct)\b/i.test(fullText);
      },
    });
  },
};
