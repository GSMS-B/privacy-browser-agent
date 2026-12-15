import type { Finding } from '../../contracts/privacy';
import type { PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { collectRegexFindings, hasContextKeyword, hasElementLabelContext } from './utils';

const TOKEN_PATTERN =
  /(?:-----BEGIN\s+(?:RSA\s+|EC\s+|DSA\s+|OPENSSH\s+|PGP\s+)?PRIVATE\s+KEY(?:\s+BLOCK)?-----|\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b|\bgh[pousr]_[A-Za-z0-9]{16,}\b|\bgithub_pat_[A-Za-z0-9_]{22,}\b|\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{20,}\b|\bxox[baprs]-[A-Za-z0-9-]{10,}\b|\b(?:sk|rk)_(?:live|test)_[0-9a-zA-Z]{16,}\b|\bsk-(?:proj-|ant-|or-v1-)?[A-Za-z0-9_-]{16,}\b|\bgsk_[A-Za-z0-9]{20,}\b|\bhf_[A-Za-z0-9]{20,}\b|\bnvapi-[A-Za-z0-9_-]{20,}\b|\bglpat-[A-Za-z0-9_-]{16,}\b|\b[A-Za-z0-9_=-]{24,}\b)/g;

const KNOWN_PREFIX_RX =
  /^(?:-----BEGIN|eyJ|gh[pousr]_|github_pat_|AKIA|ASIA|AIza|xox[baprs]-|(?:sk|rk)_(?:live|test)_|sk-|gsk_|hf_|nvapi-|glpat-)/;
const TOKEN_CONTEXT_RX =
  /\b(?:token|api[\s_-]*key|secret|bearer|authorization|auth[\s_-]*key|password)\b/i;
const INLINE_KEY_ASSIGNMENT_RX =
  /(?:api[_-]?key|secret|token|passw(?:or)?d|pwd|bearer)\W{1,4}([A-Za-z0-9_\-./+=]{16,})/gi;

/**
 * Regex detector for PEM private keys, provider API tokens, JWTs, and
 * keyword-prefixed high-entropy secret assignments (`api_key = ...`).
 */
export const tokensDetector: PrivacyDetector = {
  id: 'tokens',
  layer: 'regex',
  detect(snapshot: PageSnapshot): Finding[] {
    const directTokens = collectRegexFindings(snapshot, {
      detector: 'tokens',
      piiClass: 'TOKEN',
      confidence: 0.96,
      pattern: TOKEN_PATTERN,
      validate(rawMatch, fullText, start, end, el) {
        if (KNOWN_PREFIX_RX.test(rawMatch)) {
          return true;
        }
        if (/^[0-9a-f]{32,}$/i.test(rawMatch)) {
          return false;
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

    const assignedTokens = collectRegexFindings(snapshot, {
      detector: 'tokens',
      piiClass: 'TOKEN',
      confidence: 0.88,
      pattern: INLINE_KEY_ASSIGNMENT_RX,
      captureGroup: 1,
      validate(rawMatch) {
        return !KNOWN_PREFIX_RX.test(rawMatch) && !/^[0-9a-f-]{32,}$/i.test(rawMatch);
      },
    });

    return [...directTokens, ...assignedTokens];
  },
};
