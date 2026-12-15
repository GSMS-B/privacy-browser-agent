import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings } from './utils';

const TAN_PATTERN = /\b[A-Z]{4}\d{5}[A-Z]\b/g;

/** Regex detector for 10-character Indian Tax Deduction Account Numbers (TAN). */
export const tanDetector: PrivacyDetector = {
  id: 'tan',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'tan',
      piiClass: 'TAN',
      confidence: 0.92,
      pattern: TAN_PATTERN,
    });
  },
};
