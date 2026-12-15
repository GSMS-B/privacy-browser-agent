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
  PASSWORD: 35,
  CVV: 34,
  TOKEN: 33,
  SECRET: 32,
  CARD: 31,
  CARD_EXPIRY: 30,
  AADHAAR: 29,
  AADHAAR_VID: 28,
  APAAR: 27,
  UDYAM: 26,
  PASSPORT: 25,
  DL: 24,
  PAN: 23,
  GSTIN: 22,
  TAN: 21,
  ESIC: 20,
  CKYC: 19,
  BANK_ACCOUNT: 18,
  ABHA: 17,
  UAN: 16,
  PRAN: 15,
  SSN: 14,
  VOTER_ID: 13,
  IFSC: 12,
  UPI: 11,
  VEHICLE: 10,
  OTP: 9,
  DOB: 8,
  EMAIL: 7,
  PHONE: 6,
  NAME: 5,
  ADDRESS: 4,
  DEVICE_ID: 3,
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
