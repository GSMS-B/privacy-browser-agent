import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings } from './utils';

const IFSC_PATTERN = /\b[A-Z]{4}0[A-Z0-9]{6}\b/g;

/** Regex detector for Indian bank IFSC branch codes (e.g. SBIN0001234). */
export const ifscDetector: PrivacyDetector = {
  id: 'ifsc',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'ifsc',
      piiClass: 'IFSC',
      confidence: 0.95,
      pattern: IFSC_PATTERN,
    });
  },
};
