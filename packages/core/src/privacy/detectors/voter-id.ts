import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings } from './utils';

const VOTER_ID_PATTERN = /(?:\b[A-Z]{3}\d{7}\b|\b[A-Z]{2,3}\/\d{2}\/\d{3}\/\d{6}\b)/g;

/** Regex detector for Indian Voter ID / EPIC numbers (modern 10-char EPIC and legacy slash codes). */
export const voterIdDetector: PrivacyDetector = {
  id: 'voter-id',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'voter-id',
      piiClass: 'VOTER_ID',
      confidence: 0.88,
      pattern: VOTER_ID_PATTERN,
    });
  },
};
