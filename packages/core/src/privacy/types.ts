import type { CustomPatternRule, Finding, PiiClass } from '../contracts/privacy';
import type { PageSnapshot } from '../contracts/snapshot';

/** Standard interface implemented by every standalone privacy detector. */
export interface PrivacyDetector {
  readonly id: string;
  readonly layer: 'structure' | 'regex';
  detect(snapshot: PageSnapshot, options?: RunDetectorsOptions): Finding[] | Promise<Finding[]>;
}

export interface RunDetectorsOptions {
  detectors?: readonly PrivacyDetector[] | undefined;
  timeoutMs?: number | undefined;
  simulateFailure?: boolean | undefined;
  customPatterns?: readonly CustomPatternRule[] | undefined;
}

export interface RunDetectorsResult {
  findings: Finding[];
  failedDetectors: string[];
  downgradedToStructureOnly: boolean;
}

export const PII_CLASS_PRIORITY: Record<PiiClass, number> = {
  PASSWORD: 30,
  CVV: 29,
  TOKEN: 28,
  SECRET: 27,
  CARD: 26,
  CARD_EXPIRY: 25,
  AADHAAR: 24,
  AADHAAR_VID: 23,
  PASSPORT: 22,
  DL: 21,
  PAN: 20,
  GSTIN: 19,
  TAN: 18,
  BANK_ACCOUNT: 17,
  ABHA: 16,
  UAN: 15,
  PRAN: 14,
  SSN: 13,
  VOTER_ID: 12,
  IFSC: 11,
  UPI: 10,
  VEHICLE: 9,
  OTP: 8,
  DOB: 7,
  EMAIL: 6,
  PHONE: 5,
  NAME: 4,
  ADDRESS: 3,
  IPV4: 2,
  CUSTOM: 1,
  FIELD_VALUE: 0,
};

/** Classes that stay masked even in Direct mode unless KeepSecretRefs is explicitly disabled. */
export const DIRECT_SECRET_CLASSES = new Set<PiiClass>([
  'PASSWORD',
  'CVV',
  'TOKEN',
  'SECRET',
  'CARD',
  'OTP',
]);
