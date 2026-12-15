import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings } from './utils';

const UDYAM_PATTERN = /\bUDYAM-[A-Z]{2}-\d{2}-\d{7}\b/g;

/** Regex detector for Indian MSME Udyam registration numbers (UDYAM-XX-00-0000000). */
export const udyamDetector: PrivacyDetector = {
  id: 'udyam',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'udyam',
      piiClass: 'UDYAM',
      confidence: 0.96,
      pattern: UDYAM_PATTERN,
    });
  },
};
