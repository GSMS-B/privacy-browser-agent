import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings } from './utils';

const PAN_PATTERN = /\b[A-Z]{5}\d{4}[A-Z]\b/g;

/** Regex detector for Indian Permanent Account Numbers (PAN). */
export const panDetector: PrivacyDetector = {
  id: 'pan',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'pan',
      piiClass: 'PAN',
      confidence: 0.94,
      pattern: PAN_PATTERN,
    });
  },
};
