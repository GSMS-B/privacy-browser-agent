import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import {
  collectRegexFindings,
  hasContextKeyword,
  hasElementLabelContext,
  hasNonDigitBoundaries,
} from './utils';

const MAC_PATTERN = /(?<![0-9A-Fa-f:-])(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}(?![0-9A-Fa-f:-])/g;
const IMEI_PATTERN = /\b\d{15}\b/g;
const IMEI_CONTEXT_PATTERN = /\bimei\b/i;

/** Detector for hardware device identifiers (MAC addresses and context-gated 15-digit IMEI). */
export const deviceIdDetector: PrivacyDetector = {
  id: 'device-id',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    const macs = collectRegexFindings(snapshot, {
      detector: 'device-id',
      piiClass: 'DEVICE_ID',
      confidence: 0.85,
      pattern: MAC_PATTERN,
    });

    const imeis = collectRegexFindings(snapshot, {
      detector: 'device-id',
      piiClass: 'DEVICE_ID',
      confidence: 0.9,
      pattern: IMEI_PATTERN,
      validate(_rawMatch, fullText, start, end, el) {
        if (!hasNonDigitBoundaries(fullText, start, end)) {
          return false;
        }
        if (hasElementLabelContext(el, IMEI_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, IMEI_CONTEXT_PATTERN, 30);
      },
    });

    return [...macs, ...imeis];
  },
};
