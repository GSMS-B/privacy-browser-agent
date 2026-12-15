import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings } from './utils';

const GSTIN_PATTERN = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g;

/** Regex detector for 15-character Indian GSTIN tax registration numbers. */
export const gstinDetector: PrivacyDetector = {
  id: 'gstin',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'gstin',
      piiClass: 'GSTIN',
      confidence: 0.96,
      pattern: GSTIN_PATTERN,
    });
  },
};
