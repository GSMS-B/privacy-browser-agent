import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings, hasContextKeyword, hasElementLabelContext } from './utils';

// Known secret prefixes (JWT, OpenAI, Google API, GitHub tokens, AWS keys) + high-entropy near cues.
const TOKEN_PATTERN =
  /(?:\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b|\bsk-(?:proj-)?[A-Za-z0-9_-]{16,}\b|\bAIza[0-9A-Za-z_-]{20,}\b|\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{16,}\b|\bAKIA[0-9A-Z]{16}\b|\b[A-Za-z0-9_=-]{24,}\b)/g;

const KNOWN_PREFIX_RX = /^(?:eyJ|sk-|AIza|ghp_|gho_|ghu_|ghs_|AKIA)/;
const TOKEN_CONTEXT_RX =
  /\b(?:token|api[\s_-]*key|secret|bearer|authorization|auth[\s_-]*key|password)\b/i;

/** Regex detector for API keys, JWTs, cloud access tokens, and high-entropy secrets near key cues. */
export const tokensDetector: PrivacyDetector = {
  id: 'tokens',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    return collectRegexFindings(snapshot, {
      detector: 'tokens',
      piiClass: 'TOKEN',
      confidence: 0.96,
      pattern: TOKEN_PATTERN,
      validate(rawMatch, fullText, start, end, el) {
        if (KNOWN_PREFIX_RX.test(rawMatch)) {
          return true;
        }
        if (!(/[A-Za-z]/.test(rawMatch) && /\d/.test(rawMatch))) {
          return false;
        }
        if (hasElementLabelContext(el, TOKEN_CONTEXT_RX)) {
          return true;
        }
        return hasContextKeyword(fullText, start, end, TOKEN_CONTEXT_RX, 40);
      },
    });
  },
};
