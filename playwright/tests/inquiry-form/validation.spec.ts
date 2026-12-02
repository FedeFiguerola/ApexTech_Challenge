import type { Page, Response } from '@playwright/test';
import { expect, test } from '../../fixtures/inquiry-fixtures.js';
import {
  emojiNameCharacterizationCases,
  invalidLongPhone,
  nameOfLength,
  syntheticInquiry,
  validNameInputCases,
} from '../../data/inquiry-data.js';
import { expectNoInquirySubmission } from '../../helpers/inquiry-requests.js';
import {
  MOCK_SUCCESSFUL_SUBMISSION,
  type InquiryNetworkMock,
  type CapturedEmailValidationRequest,
} from '../../network/inquiry-network-mock.js';
import type { InquiryPage } from '../../pages/inquiry-page.js';

const requiredFieldCases = [
  { field: 'firstName', label: 'First Name' },
  { field: 'lastName', label: 'Last Name' },
  { field: 'email', label: 'Email' },
  { field: 'postalCode', label: 'Postal Code' },
  { field: 'phone', label: 'Phone' },
  { field: 'contactMethod', label: 'Preferred Contact Method' },
] as const;

type RequiredFieldCase = typeof requiredFieldCases[number];

async function expectRequiredFieldsIdentified(
  inquiryPage: InquiryPage,
  missing: readonly RequiredFieldCase[],
): Promise<void> {
  for (const { field } of missing) {
    if (field === 'contactMethod') {
      for (const method of ['Phone', 'Text', 'Email'] as const) {
        await expect(inquiryPage.contactMethod(method)).not.toBeChecked();
      }
    } else {
      await expect(inquiryPage[field]).toHaveValue('');
    }
  }

  const action = await inquiryPage.attemptInvalidSubmit();
  for (const { field, label } of missing) {
    if (action === 'disabled') {
      const control = field === 'contactMethod' ? inquiryPage.contactMethod('Phone') : inquiryPage[field];
      await inquiryPage.blur(control);
    }
    await expect(
      inquiryPage.requiredFieldFeedback(field).first(),
      `Missing ${label} must be identified (${action === 'disabled' ? 'Submit disabled' : 'after submit attempt'})`,
    ).toBeVisible();
  }
}

function assertEmailRequest(
  baseURL: string | undefined,
  request: CapturedEmailValidationRequest,
  expectedEmail: string,
): void {
  if (!baseURL) throw new Error('The approved baseURL is required.');
  if (request.parseError || !request.body) {
    throw new Error(
      `Could not parse email-validation request: ${request.parseError ?? 'missing body'}`,
    );
  }
  expect(request.method).toBe('POST');
  expect(request.url).toBe(new URL('/validate-email/', baseURL).href);
  expect(request.contentType).toBe('text/plain;charset=UTF-8');
  expect(request.body).toEqual({ email: expectedEmail });
}

async function enterEmail(form: InquiryPage, value: string): Promise<void> {
  await form.email.fill(value);
  await form.blur(form.email);
}

async function enterEmailAndWait(
  page: Page,
  form: InquiryPage,
  network: InquiryNetworkMock,
  value: string,
): Promise<Response> {
  const [response] = await Promise.all([
    page.waitForResponse((response) => network.isEmailValidation(response.request()), {
      timeout: 7_000,
    }),
    enterEmail(form, value),
  ]);
  return response;
}

test('TC-03 empty form submission is blocked', {
  tag: ['@regression', '@negative'],
}, async ({ inquiryPage, inquiryNetwork }) => {
  await expectRequiredFieldsIdentified(inquiryPage, requiredFieldCases);
  await expectNoInquirySubmission(inquiryNetwork);
});

for (const missing of requiredFieldCases) {
  test(`TC-03 missing ${missing.label} is blocked independently`, {
    tag: ['@regression', '@negative'],
  }, async ({ inquiryPage, inquiryNetwork }) => {
    await inquiryPage.fill({ ...syntheticInquiry, [missing.field]: undefined });

    for (const { field } of requiredFieldCases) {
      if (field === missing.field) continue;

      if (field === 'contactMethod') {
        for (const method of ['Phone', 'Text', 'Email'] as const) {
          await expect(inquiryPage.contactMethod(method)).toBeChecked({
            checked: method === syntheticInquiry.contactMethod,
          });
        }
      } else {
        const expected = field === 'phone' ? '+1 202 555 0123' : syntheticInquiry[field];
        await expect(inquiryPage[field]).toHaveValue(expected);
      }
    }

    await expect(inquiryPage.privacyConsent).toBeChecked();
    await expect(inquiryPage.smsOptIn).not.toBeChecked();
    await expectRequiredFieldsIdentified(inquiryPage, [missing]);
    await expectNoInquirySubmission(inquiryNetwork);
  });
}

test('TC-04 / AUTO-03 missing Privacy/Email Consent blocks submission and is identified', {
  tag: ['@regression', '@negative', '@known-issue'],
}, async ({ inquiryPage, inquiryNetwork }) => {
  await inquiryPage.fill({
    ...syntheticInquiry,
    privacyConsent: false,
    smsOptIn: false,
  });
  await expect(inquiryPage.privacyConsent).not.toBeChecked();
  const activation = await inquiryPage.attemptInvalidSubmit();
  await expect(inquiryPage.smsOptIn).not.toBeChecked();
  await expect(inquiryPage.validationMessages('smsOptIn')).toHaveCount(0);

  if (activation === 'disabled') {
    await inquiryPage.blur(inquiryPage.privacyConsent);
    await expect(inquiryPage.requiredFieldFeedback('privacyConsent').first()).toBeVisible();
    await expectNoInquirySubmission(inquiryNetwork);
    return;
  }

  const consentError = inquiryPage.validationMessages('privacyConsent', { includeHidden: true })
    .filter({ hasText: /\brequired\b/i }).first();
  await expect(consentError).toBeAttached();
  await expect.poll(() => inquiryPage.fieldIsInvalid('privacyConsent')).toBe(true);
  await expectNoInquirySubmission(inquiryNetwork);
  const isVisible = await consentError.isVisible();
  if (!isVisible) await expect(inquiryPage.validationSummary).toBeVisible();
  test.fail(!isVisible, '[AUTO-03] Missing consent blocks submission but its required-field message is hidden.');
  expect(isVisible).toBe(true);
});

for (const email of ['foo@', 'foo.com', '@example.com']) {
  test(`TC-05 malformed email ${email} gets field-specific feedback`, {
    tag: ['@regression', '@negative'],
  }, async ({ inquiryPage, inquiryNetwork }, testInfo) => {
    await inquiryPage.email.fill(email);
    const beforeBlur = await inquiryPage.emailValidationError.isVisible();
    await inquiryPage.blur(inquiryPage.email);
    await expect(inquiryPage.emailValidationError).toContainText(/valid email/i);
    testInfo.annotations.push({
      type: 'email-format-observation',
      description: `Validation feedback visible immediately before blur: ${beforeBlur}.`,
    });
    expect(inquiryNetwork.emailValidationRequests.length).toBe(0);
    expect(inquiryNetwork.submissionRequests.length).toBe(0);
  });
}

test('TC-05 / AUTO-02 held email validation blocks submission until rejection', {
  tag: ['@regression', '@characterization'],
}, async ({ baseURL, inquiryPage, inquiryNetwork }, testInfo) => {
  await inquiryPage.fill({ ...syntheticInquiry, email: undefined });
  const heldValidation = inquiryNetwork.holdNextEmailValidation({ valid: false });
  let state: Awaited<ReturnType<typeof inquiryPage.emailPendingState>>;
  try {
    await enterEmail(inquiryPage, syntheticInquiry.email);
    await expect.poll(() => inquiryNetwork.emailValidationRequests.length).toBe(1);
    expect(heldValidation.isPending).toBe(true);
    assertEmailRequest(
      baseURL,
      inquiryNetwork.emailValidationRequests[0],
      syntheticInquiry.email,
    );
    await expect(inquiryPage.email).toHaveValue(syntheticInquiry.email);
    await expect(inquiryPage.emailValidationError).toHaveCount(0);
    state = await inquiryPage.emailPendingState();
    await inquiryPage.attemptInvalidSubmit();
    await expectNoInquirySubmission(inquiryNetwork);
    expect(heldValidation.isPending).toBe(true);
    expect(inquiryNetwork.emailValidationResponses).toHaveLength(0);
  } finally {
    await heldValidation.release();
  }

  expect(inquiryNetwork.emailValidationResponses).toEqual([{ valid: false }]);
  await expect(inquiryPage.emailValidationError).toHaveText(/email is not valid/i);
  await expectNoInquirySubmission(inquiryNetwork);
  await testInfo.attach('email-pending-state.json', {
    body: JSON.stringify(state, null, 2),
    contentType: 'application/json',
  });
  const pendingFeedback = state.fieldBusy || state.busyDescendants > 0 || state.visibleStatuses > 0;
  testInfo.annotations.push({
    type: 'ux-observation',
    description: `AUTO-02: Field-local pending feedback was ${pendingFeedback ? 'detected' : 'not detected'}.`,
  });
});

test('TC-05 controlled email success clears stale invalid feedback', {
  tag: ['@regression'],
}, async ({ baseURL, page, inquiryPage, inquiryNetwork }) => {
  await inquiryPage.fill({ ...syntheticInquiry, email: 'foo@' });
  await inquiryPage.blur(inquiryPage.email);
  await expect(inquiryPage.emailValidationError).toBeVisible();

  const corrected = 'first.last+tag@example.test';
  inquiryNetwork.setEmailValidationResponse({ valid: true });
  const heldSubmission = inquiryNetwork.holdNextSubmission(MOCK_SUCCESSFUL_SUBMISSION);
  try {
    const validationResponse = await enterEmailAndWait(page, inquiryPage, inquiryNetwork, corrected);
    expect(validationResponse.status()).toBe(200);
    expect(await validationResponse.json()).toEqual({ valid: true });
    expect(inquiryNetwork.emailValidationRequests.length).toBe(1);
    assertEmailRequest(baseURL, inquiryNetwork.emailValidationRequests[0], corrected);
    await expect(inquiryPage.emailValidationError).toHaveCount(0);
    await expect.poll(() => inquiryPage.fieldIsInvalid('email')).toBe(false);
    await inquiryPage.submit();
    await expect.poll(() => inquiryNetwork.submissionRequests.length).toBe(1);
    expect(heldSubmission.isPending).toBe(true);
  } finally {
    await heldSubmission.release();
  }
});

test('TC-05 controlled email rejection is captured and shown to the user', {
  tag: ['@regression', '@negative'],
}, async ({ baseURL, page, inquiryPage, inquiryNetwork }) => {
  inquiryNetwork.setEmailValidationResponse({ valid: false });
  await inquiryPage.fill({ ...syntheticInquiry, email: undefined });
  const validationResponse = await enterEmailAndWait(
    page, inquiryPage, inquiryNetwork, syntheticInquiry.email,
  );
  expect(validationResponse.status()).toBe(200);
  expect(await validationResponse.json()).toEqual({ valid: false });
  expect(inquiryNetwork.emailValidationRequests.length).toBe(1);
  assertEmailRequest(
    baseURL,
    inquiryNetwork.emailValidationRequests[0],
    syntheticInquiry.email,
  );
  await expect(inquiryPage.emailValidationError).toHaveText(/email is not valid/i);
  await inquiryPage.attemptInvalidSubmit();
  expect(inquiryNetwork.submissionRequests.length).toBe(0);
});

test('TC-06 the valid baseline Phone needs no manual country selection', {
  tag: ['@regression'],
}, async ({ inquiryPage }) => {
  await inquiryPage.fill({ phone: syntheticInquiry.phone });
  await inquiryPage.blur(inquiryPage.phone);
  await expect(inquiryPage.phone).toHaveValue('+1 202 555 0123');
  await expect(inquiryPage.validationMessages('phone')).toHaveCount(0);
  await expect(inquiryPage.phone).not.toHaveAttribute('aria-invalid', 'true');
});

test('TC-06 Phone accepts keyboard-by-keyboard US number entry', {
  tag: ['@regression'],
}, async ({ inquiryPage }) => {
  await inquiryPage.waitForPhoneCountryInitialization();
  await inquiryPage.phone.pressSequentially(syntheticInquiry.phone);
  await inquiryPage.blur(inquiryPage.phone);
  await expect(inquiryPage.phone).toHaveValue('+1 202 555 0123');
  await expect(inquiryPage.validationMessages('phone')).toHaveCount(0);
});

test('TC-06 selecting United States applies its dial code to national digits', {
  tag: ['@regression'],
}, async ({ inquiryPage }) => {
  await inquiryPage.fill({ phoneCountry: 'United States +1', phone: '2025550123' });
  await inquiryPage.blur(inquiryPage.phone);
  await expect(inquiryPage.phone).toHaveValue('+1 202 555 0123');
  await expect(inquiryPage.validationMessages('phone')).toHaveCount(0);
});

test('TC-06 Phone accepts a genuine clipboard paste', {
  tag: ['@regression'],
}, async ({ browserName, context, baseURL, inquiryPage }) => {
  if (!baseURL) throw new Error('Playwright baseURL is required for clipboard tests.');
  try {
    await context.grantPermissions(['clipboard-write'], { origin: new URL(baseURL).origin });
  } catch (error) {
    if (browserName !== 'webkit' || !(error instanceof Error) ||
      !/Unknown permission: clipboard-write/i.test(error.message)) throw error;
    test.skip(true, 'WebKit rejects the clipboard-write permission; no synthetic paste was substituted.'); // eslint-disable-line playwright/no-skipped-test
  }
  await inquiryPage.waitForPhoneCountryInitialization();
  for (const sample of ['2025550123', syntheticInquiry.phone]) {
    await test.step(`Paste ${sample.startsWith('+') ? 'international' : 'national'} US number`, async () => {
      await inquiryPage.phone.fill('');
      await inquiryPage.pasteFromClipboard(inquiryPage.phone, sample);
      await inquiryPage.blur(inquiryPage.phone);
      await expect(inquiryPage.phone).toHaveValue('+1 202 555 0123');
      await expect(inquiryPage.validationMessages('phone')).toHaveCount(0);
    });
  }
});

test('TC-06 UK phone format is recorded for product confirmation', {
  tag: ['@regression', '@characterization'],
}, async ({ inquiryPage }, testInfo) => {
  await inquiryPage.waitForPhoneCountryInitialization();
  await inquiryPage.phone.pressSequentially('+447700900123');
  await inquiryPage.blur(inquiryPage.phone);
  const retainedFormat = (await inquiryPage.phone.inputValue()).replace(/\d/g, '#');
  const validationVisible = await inquiryPage.phoneValidationMessage.isVisible();
  testInfo.annotations.push({
    type: 'phone-format-observation',
    description: JSON.stringify({
      sample: 'UK reserved mobile example',
      retainedFormat,
      validationVisible,
      note: 'Country-specific support requires product confirmation.',
    }),
  });
});

test('TC-06 / TC-13 invalid numeric Phone blocks submission and clears after correction', {
  tag: ['@regression', '@negative', '@accessibility'],
}, async ({ inquiryPage, inquiryNetwork }) => {
  await inquiryPage.fill(syntheticInquiry);
  await inquiryPage.phone.fill('');
  await inquiryPage.phone.pressSequentially(`ABC${invalidLongPhone}`);
  await inquiryPage.blur(inquiryPage.phone);
  await expect(inquiryPage.phone).not.toHaveValue(/[a-z]/i);
  await expect(inquiryPage.phoneValidationMessage).toBeVisible();
  await inquiryPage.attemptInvalidSubmit();
  expect(inquiryNetwork.submissionRequests.length).toBe(0);

  await inquiryPage.phone.fill(syntheticInquiry.phone);
  await inquiryPage.blur(inquiryPage.phone);
  await expect(inquiryPage.phone).toHaveValue('+1 202 555 0123');
  await expect.poll(() => inquiryPage.phoneErrorStateIsCleared()).toBe(true);
});

test('TC-07 Postal Code accepts representative formats without validation feedback', {
  tag: ['@regression'],
}, async ({ inquiryPage }) => {
  for (const value of ['02138', '02138-1234', 'SW1A 1AA']) {
    await test.step(`Postal Code ${value}`, async () => {
      await inquiryPage.postalCode.fill(value);
      await inquiryPage.blur(inquiryPage.postalCode);
      await expect(inquiryPage.postalCode).toHaveValue(value);
      await expect(
        inquiryPage.validationMessages('postalCode'),
      ).toHaveCount(0);
      await expect(inquiryPage.postalCode).not.toHaveAttribute('aria-invalid', 'true');
    });
  }
});

test('TC-08 international names are retained without inappropriate errors', {
  tag: ['@regression'],
}, async ({ inquiryPage }) => {
  for (const sample of validNameInputCases) {
    await test.step(`${sample.field}: ${sample.value}`, async () => {
      const control = inquiryPage[sample.field];
      await control.fill(sample.value);
      await inquiryPage.blur(control);
      await expect(control).toHaveValue(sample.value);
      await expect(inquiryPage.validationMessages(sample.field)).toHaveCount(0);
    });
  }
});

test('TC-08 emoji name behavior is characterized pending product policy', {
  tag: ['@characterization', '@regression'],
}, async ({ inquiryPage }, testInfo) => {
  const observations: {
    readonly field: 'firstName' | 'lastName';
    readonly suppliedValue: string;
    readonly retainedValue: string;
    readonly validationMessages: readonly string[];
  }[] = [];

  for (const sample of emojiNameCharacterizationCases) {
    await test.step(`${sample.field}: ${sample.value}`, async () => {
      const control = inquiryPage[sample.field];
      await control.fill(sample.value);
      await inquiryPage.blur(control);
      observations.push({
        field: sample.field,
        suppliedValue: sample.value,
        retainedValue: await control.inputValue(),
        validationMessages: await inquiryPage
          .validationMessages(sample.field)
          .allTextContents(),
      });
    });
  }

  testInfo.annotations.push({
    type: 'emoji-name-observations',
    description: JSON.stringify(observations),
  });
});

test('TC-09 name-length boundary matches observed behavior', {
  tag: ['@regression', '@negative'],
}, async ({ inquiryPage }) => {
  for (const field of ['firstName', 'lastName'] as const) {
    const control = inquiryPage[field];
    const messages = inquiryPage.validationMessages(field);
    for (const length of [49, 50]) {
      const value = nameOfLength(length);
      await control.fill(value);
      await inquiryPage.blur(control);
      await expect(control).toHaveValue(value);
      await expect(messages).toHaveCount(0);
    }

    await control.fill(nameOfLength(51));
    await inquiryPage.blur(control);
    await expect(messages.first()).toContainText(/50/);
    await control.fill('Ana');
    await inquiryPage.blur(control);
    await expect(messages).toHaveCount(0);
  }
});

test('TC-09 unsupported-name feedback clears after correction', {
  tag: ['@regression', '@negative'],
}, async ({ inquiryPage }) => {
  for (const field of ['firstName', 'lastName'] as const) {
    const control = inquiryPage[field];
    const messages = inquiryPage.validationMessages(field);
    for (const value of ['&', '€', '!@#']) {
      await control.fill(value);
      await inquiryPage.blur(control);
      await expect(messages.first()).toBeVisible();
      await control.fill('Ana');
      await inquiryPage.blur(control);
      await expect(messages).toHaveCount(0);
    }
  }
});

for (const [fieldName, controlKey] of [
  ['First Name', 'firstName'],
  ['Last Name', 'lastName'],
] as const) {
  test(`BUG-04 ${fieldName} feedback uses its natural field identifier`, {
    tag: ['@known-issue', '@regression', '@negative'],
  }, async ({ inquiryPage }) => {
    const control = inquiryPage[controlKey];
    await control.fill('&');
    await expect(control).toHaveValue('&');
    await inquiryPage.blur(control);
    const message = inquiryPage.validationMessages(controlKey)
      .filter({ hasText: /not (?:an allowed value|permitted)|invalid|unsupported|not allowed/i })
      .first();
    await expect(message).toBeVisible();
    const feedback = await message.innerText();
    const naturalLabel = new RegExp(`\\b${fieldName}\\b`, 'i');
    const knownLabel = controlKey === 'firstName' ? /^Name\s*\*/i : /^LastName\b/i;
    test.fail(knownLabel.test(feedback) && /is not an allowed value/i.test(feedback) && !naturalLabel.test(feedback),
      `[BUG-04] Feedback does not identify ${fieldName}.`);
    expect(feedback).toMatch(naturalLabel);
  });
}
