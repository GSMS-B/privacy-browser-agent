import type { Finding, PiiClass } from '../../contracts/privacy';
import type { Element, PageSnapshot } from '../../contracts/snapshot';
import type { PrivacyDetector } from '../types';
import { SENSITIVE_LABEL_CUE_PATTERN, isFormValueControl } from './utils';

const PASSWORD_INPUT_TYPES = new Set(['password']);
const EMAIL_INPUT_TYPES = new Set(['email']);
const PHONE_INPUT_TYPES = new Set(['tel']);

const AUTOCOMPLETE_MAP: Record<string, PiiClass> = {
  'current-password': 'PASSWORD',
  'new-password': 'PASSWORD',
  'one-time-code': 'OTP',
  'cc-number': 'CARD',
  'cc-csc': 'CVV',
  'cc-exp': 'CARD_EXPIRY',
  'cc-exp-month': 'CARD_EXPIRY',
  'cc-exp-year': 'CARD_EXPIRY',
  'cc-name': 'NAME',
  email: 'EMAIL',
  tel: 'PHONE',
  'tel-national': 'PHONE',
  'tel-country-code': 'PHONE',
  'tel-local': 'PHONE',
  name: 'NAME',
  'given-name': 'NAME',
  'family-name': 'NAME',
  'additional-name': 'NAME',
  nickname: 'NAME',
  'street-address': 'ADDRESS',
  'address-line1': 'ADDRESS',
  'address-line2': 'ADDRESS',
  'address-line3': 'ADDRESS',
  'postal-code': 'ADDRESS',
  bday: 'DOB',
  'bday-day': 'DOB',
  'bday-month': 'DOB',
  'bday-year': 'DOB',
};

const FIELD_CUE_RULES: readonly { pattern: RegExp; class: PiiClass }[] = [
  { pattern: /\b(password|passwd|pwd|passphrase)\b/i, class: 'PASSWORD' },
  {
    pattern: /\b(cvv2?|cvc2?|cid|card[\s_-]*(?:security|verification)[\s_-]*(?:code|number))\b/i,
    class: 'CVV',
  },
  {
    pattern:
      /\b(valid[\s_-]*(?:thru|through|from)|expir(?:y|ation)(?:[\s_-]*(?:date|month|year))?|mm\s*\/\s*yy(?:yy)?)\b/i,
    class: 'CARD_EXPIRY',
  },
  {
    pattern:
      /\b(api[\s_-]*key|access[\s_-]*token|refresh[\s_-]*token|auth[\s_-]*token|bearer[\s_-]*token|secret[\s_-]*key|jwt)\b/i,
    class: 'TOKEN',
  },
  {
    pattern: /\b(pin[\s_-]*number|passcode|security[\s_-]*(?:code|answer)|secret)\b/i,
    class: 'SECRET',
  },
  {
    pattern: /\b(otp|one[\s_-]*time[\s_-]*(?:code|password)|verification[\s_-]*code|2fa|totp)\b/i,
    class: 'OTP',
  },
  {
    pattern:
      /\b(card[\s_-]*(?:number|no)|cc[\s_-]*num(?:ber)?|credit[\s_-]*card|debit[\s_-]*card|iban|routing[\s_-]*number)\b/i,
    class: 'CARD',
  },
  { pattern: /(?:\b(?:aadhaar|aadhar|uidai)\b|आधार|ఆధార్)/i, class: 'AADHAAR' },
  { pattern: /\b(virtual[\s_-]*id|aadhaar[\s_-]*vid)\b/i, class: 'AADHAAR_VID' },
  {
    pattern:
      /\b(apaar(?:[\s_-]*id)?|academic[\s_-]*bank(?:[\s_-]*of[\s_-]*credits)?|abc[\s_-]*id)\b/i,
    class: 'APAAR',
  },
  { pattern: /\b(udyam)\b/i, class: 'UDYAM' },
  { pattern: /\b(esic|esi[\s_-]*(?:no|number))\b/i, class: 'ESIC' },
  { pattern: /\b(ckyc|central[\s_-]*kyc)\b/i, class: 'CKYC' },
  { pattern: /\b(abha|health[\s_-]*id)\b/i, class: 'ABHA' },
  { pattern: /\b(uan|epfo?[\s_-]*no)\b/i, class: 'UAN' },
  { pattern: /\b(pran|nps[\s_-]*no)\b/i, class: 'PRAN' },
  { pattern: /\b(ssn|social[\s_-]*security)\b/i, class: 'SSN' },
  {
    pattern: /\b(pan(?:[\s_-]*(?:card|number|no))?|permanent[\s_-]*account[\s_-]*number)\b/i,
    class: 'PAN',
  },
  { pattern: /\b(gstin|gst[\s_-]*(?:no|number))\b/i, class: 'GSTIN' },
  { pattern: /\b(tan[\s_-]*(?:no|number))\b/i, class: 'TAN' },
  { pattern: /\b(passport[\s_-]*(?:no|number|id)?)\b/i, class: 'PASSPORT' },
  { pattern: /\b(driving[\s_-]*licen[cs]e|dl[\s_-]*(?:no|number))\b/i, class: 'DL' },
  { pattern: /\b(voter[\s_-]*id|epic[\s_-]*(?:no|number)?)\b/i, class: 'VOTER_ID' },
  {
    pattern: /\b(vehicle[\s_-]*(?:no|number|reg(?:istration)?)|rc[\s_-]*(?:no|number))\b/i,
    class: 'VEHICLE',
  },
  { pattern: /\b(bank[\s_-]*account|account[\s_-]*(?:no|number)|a\/c)\b/i, class: 'BANK_ACCOUNT' },
  { pattern: /\b(ifsc[\s_-]*(?:code)?)\b/i, class: 'IFSC' },
  { pattern: /\b(upi[\s_-]*(?:id)?|vpa)\b/i, class: 'UPI' },
  {
    pattern: /(?:\b(?:dob|d\.o\.b|date[\s_-]*of[\s_-]*birth|birth[\s_-]*date)\b|जन्म)/i,
    class: 'DOB',
  },
  { pattern: /\b(e-?mail)\b/i, class: 'EMAIL' },
  { pattern: /\b(phone|mobile|telephone|whatsapp|contact[\s_-]*(?:no|number))\b/i, class: 'PHONE' },
  {
    pattern:
      /\b(full[\s_-]*name|first[\s_-]*name|last[\s_-]*name|given[\s_-]*name|family[\s_-]*name|candidate[\s_-]*name|applicant[\s_-]*name|customer[\s_-]*name|card[\s_-]*holder[\s_-]*name|father(?:'s)?[\s_-]*name|mother(?:'s)?[\s_-]*name|spouse[\s_-]*name|your[\s_-]*name)\b/i,
    class: 'NAME',
  },
  {
    pattern:
      /\b((?:home|street|mailing|billing|shipping|permanent|residential|correspondence)[\s_-]*address|address|residence|pincode|pin[\s_-]*code|postal[\s_-]*code|zip[\s_-]*code|city|state)\b/i,
    class: 'ADDRESS',
  },
  { pattern: SENSITIVE_LABEL_CUE_PATTERN, class: 'FIELD_VALUE' },
];

function classifyLabelCue(cueText: string, isKeyValueLabel = false): PiiClass | undefined {
  if (isKeyValueLabel && /^name$/i.test(cueText.trim())) {
    return 'NAME';
  }
  for (const rule of FIELD_CUE_RULES) {
    if (rule.pattern.test(cueText)) {
      return rule.class;
    }
  }
  return undefined;
}

function classifyByStructure(el: Element): PiiClass | undefined {
  if (el.autocomplete) {
    const tokens = el.autocomplete.toLowerCase().split(/\s+/).filter(Boolean);
    for (const token of tokens) {
      const mapped = AUTOCOMPLETE_MAP[token];
      if (mapped) {
        return mapped;
      }
      if (token.startsWith('cc-exp')) return 'CARD_EXPIRY';
      if (token.startsWith('cc-')) return 'CARD';
      if (token.startsWith('tel')) return 'PHONE';
      if (token.startsWith('bday')) return 'DOB';
      if (token.startsWith('address-line')) return 'ADDRESS';
    }
  }

  // Evaluate semantic field cues (e.g. CVV, OTP, PIN) BEFORE generic password input fallback.
  const cueText = [el.fieldName, el.name, el.placeholder, el.label].filter(Boolean).join(' ');
  const labelClass = cueText ? classifyLabelCue(cueText) : undefined;
  if (labelClass) {
    return labelClass;
  }

  const inputType = el.inputType?.toLowerCase();
  if (inputType) {
    if (PASSWORD_INPUT_TYPES.has(inputType)) return 'PASSWORD';
    if (EMAIL_INPUT_TYPES.has(inputType)) return 'EMAIL';
    if (PHONE_INPUT_TYPES.has(inputType)) return 'PHONE';
  }

  return undefined;
}

const INLINE_KV_PATTERN = /^([A-Za-z][A-Za-z0-9\s/.'-]{1,36}):\s+([^|;\n]+)$/;
const DELIVERY_HEADER_PATTERN =
  /^(?:deliver\s*to|delivery\s*address|ship(?:ping)?\s*to|shipping\s*address|billing\s*(?:to|address)|recipient)\s*:?$/i;
const ADDRESS_TAG_BADGES = new Set(['home', 'work', 'office', 'other', 'default']);
const POSTAL_PIN_PATTERN = /\b[1-9]\d{5}\b/;
const STREET_LOCALITY_PATTERN =
  /\b(?:road|rd|street|st|nagar|vihar|colony|lane|line|sector|phase|block|floor|flat|apt|apartment|building|house|village|mandal|dist|district|taluk|avenue|marg|enclave|layout|park|office)\b/i;

function looksLikePostalAddress(text: string): boolean {
  const commaCount = (text.match(/,/g) ?? []).length;
  return commaCount >= 2 && POSTAL_PIN_PATTERN.test(text) && STREET_LOCALITY_PATTERN.test(text);
}

/**
 * Structure-rule detector:
 * - Form input types, autocomplete tokens, and sensitive field cues
 * - Adjacent key->value pairs (`th->td`, `dt->dd`, `label->value`)
 * - Inline `"Label: value"` text pairs
 */
export const structureDetector: PrivacyDetector = {
  id: 'structure',
  layer: 'structure',
  detect(snapshot: PageSnapshot): Finding[] {
    const findings: Finding[] = [];
    let deliverySlotsRemaining = 0;
    let deliveryNameMasked = false;

    for (let i = 0; i < snapshot.elements.length; i += 1) {
      const el = snapshot.elements[i]!;

      if (isFormValueControl(el)) {
        deliverySlotsRemaining = 0;
        const piiClass = classifyByStructure(el);
        if (piiClass) {
          findings.push({
            elementId: el.id,
            field: 'value',
            class: piiClass,
            confidence: 0.98,
            detector: 'structure',
            layer: 'structure',
          });
        }
        continue;
      }

      if (el.interactive) {
        deliverySlotsRemaining = 0;
        continue;
      }

      // Adjacent key-value table/definition/label pairs (th->td, dt->dd, label->text).
      if (i > 0) {
        const prev = snapshot.elements[i - 1]!;
        const isAdjacentPair =
          (prev.tag === 'th' && el.tag === 'td') ||
          (prev.tag === 'dt' && el.tag === 'dd') ||
          (prev.tag === 'label' && !isFormValueControl(el));
        if (isAdjacentPair) {
          const keyLabel = (prev.text ?? prev.name).trim();
          const matchedClass = keyLabel ? classifyLabelCue(keyLabel, true) : undefined;
          const targetField = el.text && el.text.length > 0 ? 'text' : 'name';
          const targetText = el[targetField];
          if (matchedClass && targetText && targetText.length > 0) {
            findings.push({
              elementId: el.id,
              field: targetField,
              class: matchedClass,
              confidence: 0.92,
              detector: 'structure',
              layer: 'structure',
            });
            continue;
          }
        }
      }

      const canonicalField = el.text && el.text.length > 0 ? 'text' : 'name';
      const canonicalText = el[canonicalField];
      if (!canonicalText || canonicalText.length === 0) {
        continue;
      }

      if (DELIVERY_HEADER_PATTERN.test(canonicalText.trim())) {
        deliverySlotsRemaining = 4;
        deliveryNameMasked = false;
        continue;
      }

      if (deliverySlotsRemaining > 0) {
        deliverySlotsRemaining -= 1;
        const trimmed = canonicalText.trim();
        if (ADDRESS_TAG_BADGES.has(trimmed.toLowerCase())) {
          continue;
        }
        const looksLikePhoneOrEmail = /^[\d+\s()-]{7,16}$/.test(trimmed) || trimmed.includes('@');
        if (!looksLikePhoneOrEmail) {
          const isAddrShape =
            looksLikePostalAddress(trimmed) ||
            trimmed.includes(',') ||
            POSTAL_PIN_PATTERN.test(trimmed) ||
            STREET_LOCALITY_PATTERN.test(trimmed);
          if (isAddrShape) {
            findings.push({
              elementId: el.id,
              field: canonicalField,
              class: 'ADDRESS',
              confidence: 0.9,
              detector: 'structure',
              layer: 'structure',
            });
            continue;
          }
          if (
            !deliveryNameMasked &&
            !/[₹$€£\d@]/.test(trimmed) &&
            trimmed.length >= 2 &&
            trimmed.length <= 50
          ) {
            deliveryNameMasked = true;
            findings.push({
              elementId: el.id,
              field: canonicalField,
              class: 'NAME',
              confidence: 0.88,
              detector: 'structure',
              layer: 'structure',
            });
            continue;
          }
        }
      }

      if (looksLikePostalAddress(canonicalText)) {
        findings.push({
          elementId: el.id,
          field: canonicalField,
          class: 'ADDRESS',
          confidence: 0.9,
          detector: 'structure',
          layer: 'structure',
        });
        continue;
      }

      // Inline "Label: value" text elements (e.g. "Applicant Name: Ramesh Rao").
      const kvMatch = INLINE_KV_PATTERN.exec(canonicalText);
      if (kvMatch && kvMatch[1] && kvMatch[2]) {
        const matchedClass = classifyLabelCue(kvMatch[1].trim(), true);
        if (matchedClass) {
          const start = canonicalText.indexOf(kvMatch[2], kvMatch[1].length);
          const end = start + kvMatch[2].length;
          if (start >= 0 && end > start) {
            findings.push({
              elementId: el.id,
              field: canonicalField,
              start,
              end,
              class: matchedClass,
              confidence: 0.9,
              detector: 'structure',
              layer: 'structure',
            });
          }
        }
      }
    }

    return findings;
  },
};
