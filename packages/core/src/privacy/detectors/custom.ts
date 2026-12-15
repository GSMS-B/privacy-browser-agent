import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector, RunDetectorsOptions } from '../types';
import { collectRegexFindings } from './utils';

/** User-defined custom regex pattern detector (configured in extension options/policy input). */
export const customPatternDetector: PrivacyDetector = {
  id: 'custom',
  layer: 'regex',
  detect(snapshot: PageSnapshot, options?: RunDetectorsOptions): Finding[] {
    const rules = options?.customPatterns ?? [];
    if (rules.length === 0) {
      return [];
    }
    const findings: Finding[] = [];
    for (const rule of rules) {
      let rx: RegExp;
      try {
        rx = new RegExp(rule.pattern, 'g');
      } catch {
        continue;
      }
      findings.push(
        ...collectRegexFindings(snapshot, {
          detector: `custom:${rule.label}`,
          piiClass: 'CUSTOM',
          confidence: 0.9,
          pattern: rx,
        }),
      );
    }
    return findings;
  },
};
