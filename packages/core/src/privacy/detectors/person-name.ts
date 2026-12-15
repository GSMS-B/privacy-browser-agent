import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings } from './utils';

const NAME_CHUNK = "([A-Z][A-Za-z.'-]+(?:\\s+[A-Z][A-Za-z.'-]+){0,3})";
const RELATION_NAME_PATTERN = new RegExp(
  `(?:S\\/o|D\\/o|W\\/o|C\\/o|H\\/o|Son\\s+of|Daughter\\s+of|Wife\\s+of)\\.?\\s+${NAME_CHUNK}`,
  'g',
);
const HONORIFIC_NAME_PATTERN = new RegExp(`\\b(?:Shri|Smt|Sri|Kum)\\.?\\s+${NAME_CHUNK}`, 'g');

/**
 * Low-false-positive detector for Indian relation (`S/o`, `D/o`, `W/o`) and formal KYC
 * honorific (`Shri`, `Smt`, `Sri`, `Kum`) person name spans, masking only the name span.
 */
export const personNameDetector: PrivacyDetector = {
  id: 'person-name',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    const relations = collectRegexFindings(snapshot, {
      detector: 'person-name',
      piiClass: 'NAME',
      confidence: 0.84,
      pattern: RELATION_NAME_PATTERN,
      captureGroup: 1,
    });
    const honorifics = collectRegexFindings(snapshot, {
      detector: 'person-name',
      piiClass: 'NAME',
      confidence: 0.82,
      pattern: HONORIFIC_NAME_PATTERN,
      captureGroup: 1,
    });
    return [...relations, ...honorifics];
  },
};
