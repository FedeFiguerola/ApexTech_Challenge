import { setTimeout as observeFor } from 'node:timers/promises';
import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/inquiry-fixtures.js';
import { syntheticInquiry } from '../../data/inquiry-data.js';
import type { InquiryPage } from '../../pages/inquiry-page.js';
import {
  MOCK_SUCCESSFUL_SUBMISSION,
  type CapturedInquiryRequest,
  type InquiryNetworkMock,
} from '../../network/inquiry-network-mock.js';

const DUPLICATE_REQUEST_OBSERVATION_MS = 500;
const AUTOMATIC_RETRY_OBSERVATION_MS = 1_000;

function submittedFields(request: CapturedInquiryRequest, inquiryURL: string): URLSearchParams {
  if (request.parseError || !request.body) {
    throw new Error(
      `Could not parse the intercepted inquiry request: ${request.parseError ?? 'missing body'}`,
    );
  }
  if (
    request.body.form !== 'SHORT_FORM' ||
    typeof request.body.values !== 'string'
  ) {
    throw new Error('Inquiry request did not match the observed JSON envelope.');
  }

  expect(request.method).toBe('POST');
  expect(request.url).toBe(new URL('/submit-form/', inquiryURL).href);
  expect(request.contentType).toBe('application/x-www-form-urlencoded');
  return new URLSearchParams(request.body.values);
}

async function fillValidInquiry(inquiryPage: InquiryPage, smsOptIn = false): Promise<string> {
  await inquiryPage.fill({ ...syntheticInquiry, smsOptIn });
  for (const field of ['firstName', 'lastName', 'email', 'postalCode'] as const) {
    await expect(inquiryPage[field]).toHaveValue(syntheticInquiry[field]);
  }
  await expect(inquiryPage.phone).toHaveValue('+1 202 555 0123');
  await expect(inquiryPage.validationMessages('phone')).toHaveCount(0);
  await expect(inquiryPage.contactMethod('Email')).toBeChecked();
  await expect(inquiryPage.privacyConsent).toBeChecked();
  await expect(inquiryPage.smsOptIn).toBeChecked({ checked: smsOptIn });
  await expect(inquiryPage.submitButton).toBeEnabled();
  return inquiryPage.phone.inputValue();
}

async function submitAndWait(page: Page, inquiryPage: InquiryPage, network: InquiryNetworkMock) {
  const [response] = await Promise.all([
    page.waitForResponse((response) => network.isInquirySubmission(response.request()), {
      timeout: 10_000,
    }),
    inquiryPage.submit(),
  ]);
  const responseError = await response.finished();
  if (responseError) throw responseError;
  return response;
}

function expectInquiryValues(
  fields: URLSearchParams,
  smsOptIn: boolean,
  expectedPhone: string,
): void {
  expect(fields.get('FirstName')).toBe(syntheticInquiry.firstName);
  expect(fields.get('LastName')).toBe(syntheticInquiry.lastName);
  expect(fields.get('Email')).toBe(syntheticInquiry.email);
  expect(fields.get('ZIP')).toBe(syntheticInquiry.postalCode);
  expect(fields.get('Phone')).toBe(expectedPhone);
  expect(fields.get('termsAgreement')).toBe('true');
  expect(fields.get('smsOptIn')).toBe(smsOptIn ? 'true' : '');
  expect(fields.get('preferredContactType')).toBe('Email');
}

test('TC-02 valid inquiry reaches the observed success confirmation', {
  tag: ['@smoke', '@regression'],
}, async ({ page, inquiryPage, inquiryNetwork }) => {
  const inquiryURL = page.url();
  const expectedPhone = await fillValidInquiry(inquiryPage, true);
  const response = await submitAndWait(page, inquiryPage, inquiryNetwork);
  expect(response.status()).toBe(200);
  expect(inquiryNetwork.submissionRequests.length).toBe(1);
  expectInquiryValues(
    submittedFields(inquiryNetwork.submissionRequests[0], inquiryURL),
    true,
    expectedPhone,
  );
  await inquiryPage.expectSubmissionConfirmed(inquiryURL);
});

test('TC-02 mocked HTTP 500 keeps the form available for a manual retry', {
  tag: ['@regression', '@negative'],
}, async ({ page, inquiryPage, inquiryNetwork }) => {
  inquiryNetwork.setSubmissionResponse({ status: 500, body: '' });
  const inquiryURL = page.url();
  const expectedPhone = await fillValidInquiry(inquiryPage, true);
  const firstResponse = await submitAndWait(page, inquiryPage, inquiryNetwork);
  expect(firstResponse.status()).toBe(500);
  await expect(inquiryPage.submissionFailure).toBeVisible();
  await expect(inquiryPage.successConfirmation).toBeHidden();
  await expect(inquiryPage.form).toBeVisible();
  await expect(inquiryPage.submitButton).toBeEnabled();
  await expect(page).toHaveURL(inquiryURL);
  expect(inquiryNetwork.submissionRequests.length).toBe(1);
  expectInquiryValues(
    submittedFields(inquiryNetwork.submissionRequests[0], inquiryURL),
    true,
    expectedPhone,
  );

  await observeFor(AUTOMATIC_RETRY_OBSERVATION_MS);
  expect(inquiryNetwork.submissionRequests.length).toBe(1);
  const retryResponse = await submitAndWait(page, inquiryPage, inquiryNetwork);
  expect(retryResponse.status()).toBe(500);
  expect(inquiryNetwork.submissionRequests.length).toBe(2);
  expectInquiryValues(
    submittedFields(inquiryNetwork.submissionRequests[1], inquiryURL),
    true,
    expectedPhone,
  );
});

test('AUTO-01 mocked HTTP 500 feedback does not expose submitted values', {
  tag: ['@known-issue', '@regression', '@negative'],
}, async ({ page, inquiryPage, inquiryNetwork }) => {
  inquiryNetwork.setSubmissionResponse({ status: 500, body: '' });
  const inquiryURL = page.url();
  const expectedPhone = await fillValidInquiry(inquiryPage, true);
  const response = await submitAndWait(page, inquiryPage, inquiryNetwork);
  expect(response.status()).toBe(500);
  expect(inquiryNetwork.submissionRequests.length).toBe(1);
  const fields = submittedFields(inquiryNetwork.submissionRequests[0], inquiryURL);
  expectInquiryValues(fields, true, expectedPhone);
  await expect(inquiryPage.submissionFailure).toBeVisible();
  await expect(inquiryPage.successConfirmation).toBeHidden();

  const failureText = await inquiryPage.submissionFailure.innerText();
  const exposedFields = ['FirstName', 'LastName', 'Email', 'ZIP', 'Phone'].filter((field) => {
    const value = fields.get(field);
    if (!value) throw new Error(`Missing synthetic value for ${field}.`);
    const encodedPair = new URLSearchParams([[field, value]]).toString();
    return failureText.includes(value) || failureText.includes(encodedPair);
  });
  test.fail(exposedFields.length > 0, '[AUTO-01] HTTP 500 feedback exposes submitted values.');
  expect(exposedFields).toEqual([]);
});

test('TC-12 successful mocked submission does not require SMS Opt-in', {
  tag: ['@regression'],
}, async ({ page, inquiryPage, inquiryNetwork }) => {
  const inquiryURL = page.url();
  const expectedPhone = await fillValidInquiry(inquiryPage);
  const response = await submitAndWait(page, inquiryPage, inquiryNetwork);
  expect(response.status()).toBe(200);
  expect(inquiryNetwork.submissionRequests.length).toBe(1);
  expectInquiryValues(
    submittedFields(inquiryNetwork.submissionRequests[0], inquiryURL),
    false,
    expectedPhone,
  );
  await inquiryPage.expectSubmissionConfirmed(inquiryURL);
});

test('TC-15 held submission exposes an in-progress state', {
  tag: ['@regression', '@concurrency'],
}, async ({ page, inquiryPage, inquiryNetwork }, testInfo) => {
  const inquiryURL = page.url();
  const expectedPhone = await fillValidInquiry(inquiryPage);
  const heldResponse = inquiryNetwork.holdNextSubmission(
    MOCK_SUCCESSFUL_SUBMISSION,
  );
  let state: Awaited<ReturnType<typeof inquiryPage.submitProgressState>>;
  try {
    await inquiryPage.submit();
    await expect.poll(() => inquiryNetwork.submissionRequests.length).toBe(1);
    expect(heldResponse.isPending).toBe(true);
    expect(inquiryNetwork.completedSubmissionResponses).toBe(0);
    expectInquiryValues(
      submittedFields(inquiryNetwork.submissionRequests[0], inquiryURL),
      false,
      expectedPhone,
    );
    state = await inquiryPage.submitProgressState();
  } finally {
    await heldResponse.release();
  }
  expect(inquiryNetwork.completedSubmissionResponses).toBe(1);
  await testInfo.attach('submission-pending-state.json', {
    body: JSON.stringify(state, null, 2),
    contentType: 'application/json',
  });
  const isInProgress = state.disabled || state.busy || state.progressLabel;
  expect(isInProgress, 'Submit must expose an in-progress state for the held request.').toBe(true);
});

test('TC-15 repeated physical activation while the request is held sends one inquiry POST', {
  tag: ['@regression', '@concurrency'],
}, async ({ page, inquiryPage, inquiryNetwork }) => {
  const inquiryURL = page.url();
  const expectedPhone = await fillValidInquiry(inquiryPage);
  await inquiryPage.submitButton.scrollIntoViewIfNeeded();
  const bounds = await inquiryPage.submitButton.boundingBox();
  if (!bounds) throw new Error('Submit button has no bounding box.');
  const clickPoint = {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };

  const heldResponse = inquiryNetwork.holdNextSubmission(
    MOCK_SUCCESSFUL_SUBMISSION,
  );
  try {
    await inquiryPage.submit();
    await expect.poll(() => inquiryNetwork.submissionRequests.length).toBe(1);
    expect(heldResponse.isPending).toBe(true);
    await page.mouse.click(clickPoint.x, clickPoint.y);
    await observeFor(DUPLICATE_REQUEST_OBSERVATION_MS);
    expect(heldResponse.isPending).toBe(true);
    expect(inquiryNetwork.submissionRequests.length).toBe(1);
    expectInquiryValues(
      submittedFields(inquiryNetwork.submissionRequests[0], inquiryURL),
      false,
      expectedPhone,
    );
  } finally {
    await heldResponse.release();
  }
  expect(inquiryNetwork.completedSubmissionResponses).toBe(1);
});
