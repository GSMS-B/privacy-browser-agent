import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings } from './utils';

const IPV4_PATTERN = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;

/** Regex detector for dotted-quad IPv4 addresses (skips `v1.2.3.4` version tags). */
export const ipv4Detector: PrivacyDetector = {
  id: 'ipv4',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'ipv4',
      piiClass: 'IPV4',
      confidence: 0.9,
      pattern: IPV4_PATTERN,
      validate(_raw, fullText, start, end) {
        const prev = start > 0 ? (fullText[start - 1] ?? '') : '';
        const next = end < fullText.length ? (fullText[end] ?? '') : '';
        if (prev === '.' || next === '.' || /[a-z]/i.test(prev)) {
          return false;
        }
        return true;
      },
    });
  },
};
