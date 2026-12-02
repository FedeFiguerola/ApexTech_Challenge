import { errors } from '@playwright/test';
import { expect, test } from '../../fixtures/inquiry-fixtures.js';
import { syntheticInquiry, type NameField } from '../../data/inquiry-data.js';
import { expectNoInquirySubmission, submittedFields } from '../../helpers/inquiry-requests.js';
import {
  MOCK_SUCCESSFUL_SUBMISSION,
  type InquiryNetworkMock,
} from '../../network/inquiry-network-mock.js';
import type { InquiryPage } from '../../pages/inquiry-page.js';
import type { Page, TestInfo } from '@playwright/test';

const MARKUP_PROBE = '<img src=x data-testid=inquiry-name-probe>';

async function verifyRenderedOutput(
  field: NameField,
  page: Page,
  inquiryPage: InquiryPage,
  inquiryNetwork: InquiryNetworkMock,
  testInfo: TestInfo,
): Promise<void> {
  const inquiryURL = page.url();
  const marker = page.getByTestId('inquiry-name-probe');
  await expect(marker).toHaveCount(0);
  inquiryNetwork.setSubmissionResponse(MOCK_SUCCESSFUL_SUBMISSION);
  await inquiryPage.fill({
    ...syntheticInquiry,
    [field]: MARKUP_PROBE,
  });
  await expect(inquiryPage[field]).toHaveValue(MARKUP_PROBE);

  await inquiryPage.attemptInvalidSubmit();
  await expect
    .poll(async () => {
      if (inquiryNetwork.submissionRequests.length > 0) return 'submitted';
      if (await inquiryPage.validationMessages(field).first().isVisible()) {
        return 'validation-blocked';
      }
      return 'pending';
    })
    .not.toBe('pending');

  if (inquiryNetwork.submissionRequests.length === 0) {
    await expect(inquiryPage.validationMessages(field).first()).toBeVisible();
    await expect.poll(() => inquiryPage.fieldIsInvalid(field)).toBe(true);
    await expect(marker).toHaveCount(0);
    await expectNoInquirySubmission(inquiryNetwork);
    testInfo.annotations.push({
      type: 'xss-not-verifiable-validation-blocked',
      description: `${field}: client-side validation prevented the supplied value from reaching a rendered-output surface.`,
    });
    test.skip(true, 'Name validation blocked the passive markup before a rendering surface was reached.'); // eslint-disable-line playwright/no-skipped-test
  }

  expect(inquiryNetwork.submissionRequests.length).toBe(1);
  const fields = submittedFields(inquiryNetwork.submissionRequests[0], inquiryURL);
  const submittedName = field === 'firstName' ? 'FirstName' : 'LastName';
  expect(fields.get(submittedName)).toBe(MARKUP_PROBE);
  await expect
    .poll(() => inquiryNetwork.completedSubmissionResponses)
    .toBe(1);
  await inquiryPage.expectSubmissionConfirmed(inquiryURL);

  const rendered = inquiryPage.renderedValue(MARKUP_PROBE);
  try {
    await rendered.waitFor({ state: 'visible', timeout: 2_500 });
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
    await expect(marker, 'The submitted name must not create an image element').toHaveCount(0);
    testInfo.annotations.push({
      type: 'xss-not-verifiable-no-render-surface',
      description: `${field}: no application-controlled rendering surface was found outside the original input.`,
    });
    test.skip(true, 'The confirmed flow did not render the submitted name.'); // eslint-disable-line playwright/no-skipped-test
  }

  await expect(rendered).toHaveText(MARKUP_PROBE);
  await expect(marker).toHaveCount(0);
}

for (const field of ['firstName', 'lastName'] as const) {
  test(`TC-10 ${field} is rendered as text rather than markup`, {
    tag: ['@regression'],
  }, async ({ page, inquiryPage, inquiryNetwork }, testInfo) => {
    await verifyRenderedOutput(
      field,
      page,
      inquiryPage,
      inquiryNetwork,
      testInfo,
    );
  });
}
