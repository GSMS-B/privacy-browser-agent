import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { INDIAN_STATE_CODE_PATTERN, collectRegexFindings } from './utils';

const DL_PATTERN = new RegExp(
  `\\b${INDIAN_STATE_CODE_PATTERN}\\d{2}[-\\s]?(?:19\\d{2}|20[0-3]\\d)[-\\s]?\\d{7}\\b`,
  'g',
);

/** Regex detector for Indian Driving Licence numbers (state RTO + issue year + 7 digits). */
export const drivingLicenseDetector: PrivacyDetector = {
  id: 'driving-license',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'driving-license',
      piiClass: 'DL',
      confidence: 0.93,
      pattern: DL_PATTERN,
    });
  },
};
