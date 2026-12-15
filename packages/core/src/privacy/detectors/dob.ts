import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings, hasContextKeyword, hasElementLabelContext } from './utils';

const DOB_DATE_PATTERN =
  /(?:\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b|\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{2,4}\b)/gi;
const DOB_CONTEXT_PATTERN =
  /(?:\b(?:dob|d\.o\.b|date[\s_-]*of[\s_-]*birth|birth[\s_-]*date|born|birthday|bday)\b|जन्म)/i;

/** Context-only detector for dates of birth (English + Hindi cues; never masks article dates). */
export const dobDetector: PrivacyDetector = {
  id: 'dob',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'dob',
      piiClass: 'DOB',
      confidence: 0.91,
      pattern: DOB_DATE_PATTERN,
      validate(_raw, fullText, start, end, el) {
        if (el.autocomplete?.toLowerCase().includes('bday')) {
          return true;
        }
        if (hasElementLabelContext(el, DOB_CONTEXT_PATTERN)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, DOB_CONTEXT_PATTERN, 40);
      },
    });
  },
};
