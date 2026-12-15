import type { Finding, FindingField, PiiClass } from '../../contracts/privacy';
import type { Element, PageSnapshot } from '../../contracts/snapshot';

const FORM_CONTROL_TAGS = new Set(['input', 'textarea', 'select']);
const FORM_CONTROL_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton']);
const NON_VALUE_INPUT_TYPES = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'image']);

/** Valid 2-letter Indian state and UT RTO prefixes (including TG/OR/UA) used by DL and Vehicle RC detectors. */
export const INDIAN_STATE_CODE_PATTERN =
  '(?:AN|AP|AR|AS|BR|CG|CH|DD|DL|DN|GA|GJ|HP|HR|JH|JK|KA|KL|LA|LD|MH|ML|MN|MP|MZ|NL|OD|OR|PB|PY|RJ|SK|TG|TN|TR|TS|UA|UK|UP|WB)';

/** Sensitive label/table-header cues for key-value adjacency and field masking. */
export const SENSITIVE_LABEL_CUE_PATTERN =
  /(?:\b(?:full[\s_-]*name|first[\s_-]*name|last[\s_-]*name|given[\s_-]*name|family[\s_-]*name|candidate[\s_-]*name|applicant[\s_-]*name|customer[\s_-]*name|father(?:'s)?[\s_-]*name|mother(?:'s)?[\s_-]*name|spouse[\s_-]*name|address|street|residence|city|pincode|pin[\s_-]*code|zip|dob|d\.o\.b|birth[\s_-]*date|date[\s_-]*of[\s_-]*birth|email|e-mail|phone|mobile|telephone|aadhaar|aadhar|uidai|vid|apaar|pan|passport|voter|epic|driving[\s_-]*licen[cs]e|vehicle|rc[\s_-]*no|ifsc|upi|vpa|bank|account|a\/c|salary|income|ssn|abha|uan|pran|esic|ckyc|security[\s_-]*answer)\b|आधार|ఆధార్|जन्म)/i;

const UNICODE_DIGIT_BLOCKS = [
  0x0660, // Arabic-Indic
  0x06f0, // Extended Arabic-Indic
  0x0966, // Devanagari
  0x09e6, // Bengali
  0x0a66, // Gurmukhi
  0x0ae6, // Gujarati
  0x0b66, // Oriya
  0x0be6, // Tamil
  0x0c66, // Telugu
  0x0ce6, // Kannada
  0x0d66, // Malayalam
  0xff10, // Fullwidth
] as const;

/**
 * Length-preserving (1 char -> 1 char) Unicode normalizer so regional digits, NBSP,
 * Unicode hyphens, and zero-width obfuscators map at identical offsets back to `raw`.
 */
export function normalizeForDetection(input: string): string {
  let out = '';
  for (const ch of input) {
    const c = ch.codePointAt(0) ?? 0;
    let mapped = ch;
    const block = UNICODE_DIGIT_BLOCKS.find((base) => c >= base && c <= base + 9);
    if (block !== undefined) {
      mapped = String(c - block);
    } else if (
      c === 0xa0 ||
      c === 0x2007 ||
      c === 0x202f ||
      c === 0x200b ||
      c === 0x200c ||
      c === 0x200d ||
      c === 0xfeff ||
      c === 0x2060 ||
      c === 0xad
    ) {
      mapped = ' ';
    } else if ((c >= 0x2010 && c <= 0x2015) || c === 0x2212) {
      mapped = '-';
    }
    out += mapped;
  }
  return out;
}

export interface TextFieldEntry {
  field: FindingField;
  text: string;
}

export function isFormValueControl(el: Element): boolean {
  if (FORM_CONTROL_TAGS.has(el.tag)) {
    return !NON_VALUE_INPUT_TYPES.has((el.inputType ?? '').toLowerCase());
  }
  return FORM_CONTROL_ROLES.has(el.role);
}

/**
 * Returns one canonical text field per element display surface to eliminate
 * duplicate detections between identical `name` and `text` fields on text nodes.
 */
export function collectElementTextFields(el: Element): TextFieldEntry[] {
  const entries: TextFieldEntry[] = [];
  if (isFormValueControl(el)) {
    if (typeof el.value === 'string' && el.value.length > 0) {
      entries.push({ field: 'value', text: el.value });
    }
    if (
      typeof el.placeholder === 'string' &&
      el.placeholder.length > 0 &&
      el.placeholder !== el.value
    ) {
      entries.push({ field: 'placeholder', text: el.placeholder });
    }
    return entries;
  }

  if (typeof el.text === 'string' && el.text.length > 0) {
    entries.push({ field: 'text', text: el.text });
  } else if (typeof el.name === 'string' && el.name.length > 0) {
    entries.push({ field: 'name', text: el.name });
  }

  if (
    typeof el.placeholder === 'string' &&
    el.placeholder.length > 0 &&
    el.placeholder !== el.text &&
    el.placeholder !== el.name
  ) {
    entries.push({ field: 'placeholder', text: el.placeholder });
  }

  return entries;
}

/**
 * Tests `pattern` against element-level field cues (`fieldName`, `label`, and `name` only
 * when the element has no separate `text` body, preventing whole-paragraph prose bleed).
 */
export function hasElementLabelContext(el: Element, pattern: RegExp): boolean {
  const parts = [el.fieldName, el.label];
  if (el.text === undefined && el.name.length > 0) {
    parts.push(el.name);
  }
  const label = parts.filter(Boolean).join(' ');
  return label.length > 0 && pattern.test(label);
}

/** Checks if a keyword pattern appears within `radius` characters around `[start, end)`, stopping at clause separators. */
export function hasContextKeyword(
  text: string,
  start: number,
  end: number,
  pattern: RegExp,
  radius = 40,
): boolean {
  let windowStart = Math.max(0, start - radius);
  let windowEnd = Math.min(text.length, end + radius);
  for (let i = start - 1; i >= windowStart; i -= 1) {
    const ch = text[i];
    if (ch === '|' || ch === ';' || ch === '\n' || ch === '\r') {
      windowStart = i + 1;
      break;
    }
  }
  for (let i = end; i < windowEnd; i += 1) {
    const ch = text[i];
    if (ch === '|' || ch === ';' || ch === '\n' || ch === '\r') {
      windowEnd = i;
      break;
    }
  }
  return pattern.test(text.slice(windowStart, windowEnd));
}

/** Runs a regex pattern across normalized element text fields (preserving raw offsets). */
export function collectRegexFindings(
  snapshot: PageSnapshot,
  options: {
    detector: string;
    piiClass: PiiClass;
    confidence:
      number | ((rawMatch: string, fullText: string, start: number, end: number) => number);
    pattern: RegExp;
    captureGroup?: number;
    validate?: (
      rawMatch: string,
      fullText: string,
      start: number,
      end: number,
      el: Element,
    ) => boolean;
  },
): Finding[] {
  const findings: Finding[] = [];
  for (const el of snapshot.elements) {
    for (const { field, text } of collectElementTextFields(el)) {
      const normalized = normalizeForDetection(text);
      const rx = new RegExp(options.pattern.source, options.pattern.flags);
      let match: RegExpExecArray | null;
      while ((match = rx.exec(normalized)) !== null) {
        if (match[0].length === 0) {
          rx.lastIndex += 1;
          continue;
        }
        let rawMatch = match[0];
        let start = match.index;
        let end = start + rawMatch.length;
        if (options.captureGroup !== undefined) {
          const captured = match[options.captureGroup];
          if (!captured || captured.length === 0) {
            continue;
          }
          const relOffset = match[0].lastIndexOf(captured);
          if (relOffset < 0) {
            continue;
          }
          rawMatch = captured;
          start = match.index + relOffset;
          end = start + rawMatch.length;
        }
        if (options.validate && !options.validate(rawMatch, normalized, start, end, el)) {
          continue;
        }
        const confidence =
          typeof options.confidence === 'function'
            ? options.confidence(rawMatch, normalized, start, end)
            : options.confidence;
        findings.push({
          elementId: el.id,
          field,
          start,
          end,
          class: options.piiClass,
          confidence,
          detector: options.detector,
          layer: 'regex',
        });
      }
    }
  }
  return findings;
}

const GSTIN_B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Validates the mod-36 check character at position 14 of a 15-char Indian GSTIN. */
export function passesGstinChecksum(gstin: string): boolean {
  if (gstin.length !== 15) {
    return false;
  }
  let factor = 2;
  let sum = 0;
  for (let i = 13; i >= 0; i -= 1) {
    const val = GSTIN_B36.indexOf(gstin[i]!);
    if (val < 0) {
      return false;
    }
    let digit = factor * val;
    factor = factor === 2 ? 1 : 2;
    digit = Math.floor(digit / 36) + (digit % 36);
    sum += digit;
  }
  const expected = GSTIN_B36[(36 - (sum % 36)) % 36];
  return expected === gstin[14];
}

/** Ensures a numeric match is not sliced out of a longer contiguous or grouped digit string. */
export function hasNonDigitBoundaries(text: string, start: number, end: number): boolean {
  const before = start > 0 ? (text[start - 1] ?? '') : '';
  const after = end < text.length ? (text[end] ?? '') : '';
  if (/\d/.test(before) || /\d/.test(after)) {
    return false;
  }
  const beforeTwo = text.slice(Math.max(0, start - 2), start);
  const afterTwo = text.slice(end, Math.min(text.length, end + 2));
  return !/\d[- ]$/.test(beforeTwo) && !/^[- ]\d/.test(afterTwo);
}

/** Standard Luhn checksum for payment card numbers. */
export function passesLuhn(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits) || /^(\d)\1+$/.test(digits)) {
    return false;
  }
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
] as const;

const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
] as const;

/** Standard Verhoeff checksum used to validate 12-digit Indian Aadhaar numbers. */
export function passesVerhoeff(digits: string): boolean {
  if (!/^[2-9]\d{11}$/.test(digits) || /^(\d)\1+$/.test(digits)) {
    return false;
  }
  let c = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const digit = Number(digits[digits.length - 1 - i]);
    c = VERHOEFF_D[c]![VERHOEFF_P[i % 8]![digit]!]!;
  }
  return c === 0;
}
