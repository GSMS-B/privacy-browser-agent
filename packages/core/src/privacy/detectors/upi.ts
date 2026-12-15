import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings, hasContextKeyword, hasElementLabelContext } from './utils';

const KNOWN_UPI_SUFFIXES =
  '(?:okaxis|okicici|okhdfcbank|oksbi|ybl|ibl|axl|paytm|ptsbi|pthdfc|ptaxis|ptyes|upi|apl|rapl|fbl|abfspay|barodampay|cnrb|csbpay|federal|hdfcbank|hsbc|icici|idbi|indus|kotak|mahb|pingpay|pnb|rbl|sbi|sib|uco|unionbank|yesbank|waaxis|wahdfcbank|waicici|wasbi|fam|naviaxis|axisbank)';

const UPI_PATTERN = new RegExp(
  `\\b[A-Za-z0-9._-]{2,}@(?:${KNOWN_UPI_SUFFIXES}|[a-z][a-z0-9]{1,18})\\b(?!\\.)`,
  'gi',
);

const KNOWN_SUFFIX_RX = new RegExp(`@${KNOWN_UPI_SUFFIXES}$`, 'i');
const UPI_CONTEXT_RX = /\b(?:upi|vpa|virtual\s*payment|pay\s*to|gpay|phonepe|bhim)\b/i;

/**
 * Regex detector for Indian UPI VPA handles (known NPCI/PSP handles, plus context-cued
 * `@bank` handles that do not carry a dot-domain).
 */
export const upiDetector: PrivacyDetector = {
  id: 'upi',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'upi',
      piiClass: 'UPI',
      confidence: (raw) => (KNOWN_SUFFIX_RX.test(raw) ? 0.94 : 0.85),
      pattern: UPI_PATTERN,
      validate(rawMatch, fullText, start, end, el) {
        if (KNOWN_SUFFIX_RX.test(rawMatch)) {
          return true;
        }
        if (hasElementLabelContext(el, UPI_CONTEXT_RX)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, UPI_CONTEXT_RX, 40);
      },
    });
  },
};
