import { expect, safeDiagnosticText, test } from '../../fixtures/inquiry-fixtures.js';

test('browser preflight: inquiry document and primary controls are available', {
  tag: ['@preflight'],
}, async ({ inquiryPage, formMountDiagnostics }, testInfo) => {
  const report = await formMountDiagnostics.report(inquiryPage.form, inquiryPage.primaryControls);
  await testInfo.attach('form-mount-diagnostics.json', {
    body: JSON.stringify(report, null, 2),
    contentType: 'application/json',
  });
});

test('TC-01 inquiry form loads with primary controls', {
  tag: ['@smoke'],
}, async ({ inquiryPage }) => {
  for (const [field, control] of Object.entries(inquiryPage.primaryControls)) {
    if (field !== 'submit') {
      await expect(control, `${field} cannot be operated`).toBeEnabled();
    }
  }
});

test('TC-06 Phone country dropdown opens and remains available after activation', {
  tag: ['@regression', '@characterization'],
}, async ({ page, inquiryPage, formMountDiagnostics }, testInfo) => {
  await inquiryPage.phone.scrollIntoViewIfNeeded();
  const before = await inquiryPage.phoneCountryWidgetDiagnostics();
  const beforeActivity = formMountDiagnostics.activity();
  const screenshotOptions = { mask: [inquiryPage.phone], timeout: 5_000 };
  await testInfo.attach('phone-country-before.png', {
    body: await page.screenshot(screenshotOptions),
    contentType: 'image/png',
  });

  await inquiryPage.startPhoneCountryDropdownObservation();
  let clicked = false;
  let clickError: string | null = null;
  try {
    await inquiryPage.phoneCountrySelector.click({ timeout: 3_000 });
    clicked = true;
    await inquiryPage.phoneCountryList.waitFor({ state: 'visible', timeout: 2_000 });
  } catch (error) {
    clickError = error instanceof Error
      ? safeDiagnosticText(`${error.name}: ${error.message.split('\n')[0]}`)
      : 'Unknown Phone country interaction error.';
  }

  const after = await inquiryPage.phoneCountryWidgetDiagnostics();
  const ariaExpandedTransitions = await inquiryPage.finishPhoneCountryDropdownObservation();
  await testInfo.attach('phone-country-after.png', {
    body: await page.screenshot(screenshotOptions),
    contentType: 'image/png',
  });
  await testInfo.attach('phone-country-diagnostics.json', {
    body: JSON.stringify({
      browser: testInfo.project.name,
      click: { clicked, error: clickError },
      ariaExpandedTransitions,
      before: { widget: before, activity: beforeActivity },
      after: { widget: after, activity: formMountDiagnostics.activity() },
    }, null, 2),
    contentType: 'application/json',
  });
  expect(clickError, 'The country widget could not be activated normally').toBeNull();
  expect(after.dropdownVisible, 'The country dropdown did not stay open').toBe(true);
  expect(after.visibleOptionCount).toBeGreaterThan(0);
});
