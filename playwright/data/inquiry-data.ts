export type ContactMethod = 'Phone' | 'Text' | 'Email';
export type NameField = 'firstName' | 'lastName';

export interface NameInputCase {
  readonly field: NameField;
  readonly value: string;
}

export interface InquiryData {
  readonly firstName: string;
  readonly lastName: string;
  readonly email: string;
  readonly postalCode: string;
  readonly phone: string;
  readonly phoneCountry?: string;
  readonly contactMethod: ContactMethod;
  readonly preferredTime?: string;
  readonly preferredDays?: string;
  readonly privacyConsent: boolean;
  readonly smsOptIn: boolean;
}

export const syntheticInquiry: Readonly<InquiryData> = {
  firstName: 'Alex',
  lastName: 'Taylor',
  email: 'qa.candidate@example.test',
  postalCode: '02138',
  phone: '+12025550123',
  contactMethod: 'Email',
  privacyConsent: true,
  smsOptIn: false,
};

export const invalidLongPhone = '1234567890123456789012345';

export const validNameInputCases: readonly NameInputCase[] = [
  { field: 'firstName', value: 'Ana' },
  { field: 'firstName', value: 'José' },
  { field: 'firstName', value: 'Zoë' },
  { field: 'firstName', value: 'Élodie' },
  { field: 'lastName', value: 'Smith' },
  { field: 'lastName', value: 'Álvarez' },
  { field: 'lastName', value: "O'Neill" },
  { field: 'lastName', value: "D'Amico-Gómez" },
  { field: 'lastName', value: 'Van der Waals' },
];

export const emojiNameCharacterizationCases: readonly NameInputCase[] = [
  { field: 'firstName', value: '😊' },
  { field: 'firstName', value: 'Ana 😊' },
  { field: 'firstName', value: '😊 Ana' },
  { field: 'lastName', value: '🎉' },
  { field: 'lastName', value: 'Smith 🎉' },
  { field: 'lastName', value: '🎉 Smith' },
];

export function nameOfLength(length: number): string {
  if (!Number.isInteger(length) || length < 1) {
    throw new RangeError('Name length must be a positive integer.');
  }

  return 'A'.repeat(length);
}
