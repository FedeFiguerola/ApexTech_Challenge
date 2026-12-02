import { setTimeout as observeFor } from 'node:timers/promises';
import { expect } from '@playwright/test';
import type { CapturedInquiryRequest, InquiryNetworkMock } from '../network/inquiry-network-mock.js';

const NO_SUBMISSION_OBSERVATION_MS = 500;

export function submittedFields(request: CapturedInquiryRequest, inquiryURL: string): URLSearchParams {
  if (request.parseError || !request.body) {
    throw new Error(
      `Could not parse the intercepted inquiry request: ${request.parseError ?? 'missing body'}`,
    );
  }
  if (request.body.form !== 'SHORT_FORM') {
    throw new Error('Inquiry request did not match the observed SHORT_FORM envelope.');
  }
  expect(request.method).toBe('POST');
  expect(request.url).toBe(new URL('/submit-form/', inquiryURL).href);
  expect(request.contentType).toBe('application/x-www-form-urlencoded');
  return new URLSearchParams(request.body.values);
}

export async function expectNoInquirySubmission(
  network: Pick<InquiryNetworkMock, 'submissionRequests'>,
): Promise<void> {
  await observeFor(NO_SUBMISSION_OBSERVATION_MS);
  expect(network.submissionRequests.length, 'No inquiry POST should be dispatched').toBe(0);
}
