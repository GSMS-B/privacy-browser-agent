import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { INDIAN_STATE_CODE_PATTERN, collectRegexFindings } from './utils';

const VEHICLE_PATTERN = new RegExp(
  `\\b(?:${INDIAN_STATE_CODE_PATTERN}[-\\s]?\\d{1,2}[-\\s]?[A-Z]{1,3}[-\\s]?\\d{4}|\\d{2}[-\\s]?BH[-\\s]?\\d{4}[-\\s]?[A-Z]{1,2})\\b`,
  'g',
);

/** Regex detector for Indian vehicle registration numbers across all 36 State/UT codes and BH series. */
export const vehicleDetector: PrivacyDetector = {
  id: 'vehicle',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'vehicle',
      piiClass: 'VEHICLE',
      confidence: 0.92,
      pattern: VEHICLE_PATTERN,
    });
  },
};
