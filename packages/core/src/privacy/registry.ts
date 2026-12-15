import { aadhaarDetector } from './detectors/aadhaar';
import { aadhaarVidDetector } from './detectors/aadhaar-vid';
import { abhaDetector } from './detectors/abha';
import { apaarDetector } from './detectors/apaar';
import { bankAccountDetector } from './detectors/bank-account';
import { cardDetector } from './detectors/card';
import { ckycDetector } from './detectors/ckyc';
import { customPatternDetector } from './detectors/custom';
import { deviceIdDetector } from './detectors/device-id';
import { dobDetector } from './detectors/dob';
import { drivingLicenseDetector } from './detectors/driving-license';
import { emailDetector } from './detectors/email';
import { esicDetector } from './detectors/esic';
import { gstinDetector } from './detectors/gstin';
import { ifscDetector } from './detectors/ifsc';
import { ipv4Detector } from './detectors/ipv4';
import { panDetector } from './detectors/pan';
import { passportDetector } from './detectors/passport';
import { personNameDetector } from './detectors/person-name';
import { phoneDetector } from './detectors/phone';
import { pranDetector } from './detectors/pran';
import { ssnDetector } from './detectors/ssn';
import { structureDetector } from './detectors/structure';
import { tanDetector } from './detectors/tan';
import { tokensDetector } from './detectors/tokens';
import { uanDetector } from './detectors/uan';
import { udyamDetector } from './detectors/udyam';
import { upiDetector } from './detectors/upi';
import { vehicleDetector } from './detectors/vehicle';
import { voterIdDetector } from './detectors/voter-id';
import type { PrivacyDetector } from './types';

/** Central ordered registry of privacy detectors (one file = one registry line; STOP LINE). */
export const PRIVACY_DETECTORS: readonly PrivacyDetector[] = [
  structureDetector,
  emailDetector,
  phoneDetector,
  cardDetector,
  aadhaarDetector,
  aadhaarVidDetector,
  apaarDetector,
  panDetector,
  gstinDetector,
  udyamDetector,
  tanDetector,
  upiDetector,
  ifscDetector,
  bankAccountDetector,
  vehicleDetector,
  drivingLicenseDetector,
  voterIdDetector,
  passportDetector,
  dobDetector,
  tokensDetector,
  ipv4Detector,
  deviceIdDetector,
  abhaDetector,
  uanDetector,
  pranDetector,
  esicDetector,
  ckycDetector,
  ssnDetector,
  personNameDetector,
  customPatternDetector,
];
