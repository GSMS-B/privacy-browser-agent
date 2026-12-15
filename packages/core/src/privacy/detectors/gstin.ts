import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings, passesGstinChecksum } from './utils';

const GSTIN_PATTERN = /\b(?:0[1-9]|[12]\d|3[0-8]|97|99)[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g;

/** Regex + mod-36 checksum detector for 15-character Indian GSTIN tax registration numbers. */
export const gstinDetector: PrivacyDetector = {
  id: 'gstin',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'gstin',
      piiClass: 'GSTIN',
      confidence: (raw) => (passesGstinChecksum(raw) ? 0.97 : 0.82),
      pattern: GSTIN_PATTERN,
    });
  },
};
