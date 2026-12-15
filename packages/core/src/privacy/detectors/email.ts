import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings } from './utils';

const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

/** Regex detector for email addresses across values and visible text fields. */
export const emailDetector: PrivacyDetector = {
  id: 'email',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'email',
      piiClass: 'EMAIL',
      confidence: 0.96,
      pattern: EMAIL_PATTERN,
    });
  },
};
