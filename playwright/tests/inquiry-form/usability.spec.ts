import { expect, test } from '../../fixtures/inquiry-fixtures.js';
import { invalidLongPhone, syntheticInquiry } from '../../data/inquiry-data.js';
import type { Locator } from '@playwright/test';

const documentedTimeOptions = [
  'Morning',
  'Afternoon',
  'Evening',
  "I'm Flexible",
];
const documentedDayOptions = [
  'Monday-Friday',
  'Saturday-Sunday',
  "I'm Flexible",
];

test('TC-11 contact preferences and visible dropdown options are documented', {
  tag: ['@regression', '@characterization'],
}, async ({ inquiryPage }, testInfo) => {
  const visibilityByMethod: Record<
    'Phone' | 'Text' | 'Email',
    { time: boolean; days: boolean }
  > = {
    Phone: { time: false, days: false },
    Text: { time: false, days: false },
    Email: { time: false, days: false },
  };

  for (const method of ['Phone', 'Text', 'Email'] as const) {
    await test.step(`Select ${method} and inspect preferences`, async () => {
      await inquiryPage.selectContactMethod(method);
      await expect(inquiryPage.contactMethod(method)).toBeChecked();
      await inquiryPage.waitForContactPreferences();
      for (const otherMethod of ['Phone', 'Text', 'Email'] as const) {
        if (otherMethod !== method) {
          await expect(inquiryPage.contactMethod(otherMethod)).not.toBeChecked();
        }
      }

      visibilityByMethod[method] = {
        time: await inquiryPage.preferredTime.isVisible(),
        days: await inquiryPage.preferredDays.isVisible(),
      };
      if (visibilityByMethod[method].time) {
        expect((await inquiryPage.optionLabels(inquiryPage.preferredTime)).sort())
          .toEqual([...documentedTimeOptions].sort());
      }
      if (visibilityByMethod[method].days) {
        expect((await inquiryPage.optionLabels(inquiryPage.preferredDays)).sort())
          .toEqual([...documentedDayOptions].sort());
      }
      await inquiryPage.fill({
        preferredTime: visibilityByMethod[method].time ? 'Morning' : undefined,
        preferredDays: visibilityByMethod[method].days ? 'Monday-Friday' : undefined,
      });
    });
  }

  testInfo.annotations.push({
    type: 'conditional-preference-observation',
    description: JSON.stringify(visibilityByMethod),
  });
});

test('TC-13 keyboard traversal follows the inquiry form control sequence', {
  tag: ['@regression', '@accessibility'],
}, async ({ page, inquiryPage }) => {
  const { focusVisible: initiallyFocused, ...unfocusedAppearance } =
    await inquiryPage.focusAppearance(inquiryPage.firstName);
  expect(initiallyFocused).toBe(false);
  for (let tab = 0; tab < 60; tab++) {
    await page.keyboard.press('Tab');
    if (await inquiryPage.firstName.evaluate((input) => input === document.activeElement)) break;
  }
  await expect(inquiryPage.firstName).toBeFocused();
  const { focusVisible, ...focusedAppearance } = await inquiryPage.focusAppearance(inquiryPage.firstName);
  expect(focusVisible).toBe(true);
  expect(focusedAppearance, 'Keyboard focus should visibly change the field').not.toEqual(unfocusedAppearance);

  const forwardSequence = [
    inquiryPage.lastName,
    inquiryPage.email,
    inquiryPage.postalCode,
    inquiryPage.phoneCountrySelector,
    inquiryPage.phone,
    inquiryPage.contactMethod('Phone'),
  ];
  for (const control of forwardSequence) {
    await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
  }

  for (const [method, key] of [['Phone', 'Space'], ['Text', 'ArrowRight'], ['Email', 'ArrowRight']] as const) {
    await page.keyboard.press(key);
    const radio = inquiryPage.contactMethod(method);
    await expect(radio).toBeFocused();
    await expect(radio).toBeChecked();
    await inquiryPage.waitForContactPreferences();
    const preferences = [];
    for (const control of [inquiryPage.preferredTime, inquiryPage.preferredDays]) {
      if (await control.isVisible()) preferences.push(control);
    }

    for (const control of [...preferences, inquiryPage.privacyConsent]) {
      await page.keyboard.press('Tab');
      await expect(control).toBeFocused();
    }
    if (method !== 'Email') {
      for (const control of [...preferences.reverse(), radio]) {
        await page.keyboard.press('Shift+Tab');
        await expect(control).toBeFocused();
      }
    }
  }
  await page.keyboard.press('Tab');
  await expect(inquiryPage.smsOptIn).toBeFocused();
  if (await inquiryPage.submitButton.isEnabled()) {
    await page.keyboard.press('Tab');
    await expect(inquiryPage.submitButton).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(inquiryPage.smsOptIn).toBeFocused();
  }

  await page.keyboard.press('Shift+Tab');
  await expect(inquiryPage.privacyConsent).toBeFocused();
  for (const control of [inquiryPage.preferredDays, inquiryPage.preferredTime, inquiryPage.contactMethod('Email')]) {
    if (await control.isVisible()) {
      await page.keyboard.press('Shift+Tab');
      await expect(control).toBeFocused();
    }
  }
});

interface NamedControl {
  readonly control: Locator;
  readonly expectedName: string | RegExp;
}

test('TC-13 visible labels and accessible names identify inquiry controls', {
  tag: ['@regression', '@accessibility'],
}, async ({ inquiryPage }) => {
  const controls: readonly NamedControl[] = [
    { control: inquiryPage.firstName, expectedName: 'Name*' },
    { control: inquiryPage.email, expectedName: /email/i },
    { control: inquiryPage.postalCode, expectedName: /postal|zip/i },
    { control: inquiryPage.contactMethod('Phone'), expectedName: 'Phone' },
    { control: inquiryPage.contactMethod('Text'), expectedName: 'Text' },
    { control: inquiryPage.contactMethod('Email'), expectedName: 'Email' },
    {
      control: inquiryPage.privacyConsent,
      expectedName: /I expressly consent to receive emails/i,
    },
    { control: inquiryPage.smsOptIn, expectedName: /sms/i },
  ];

  await expect(inquiryPage.lastName).toHaveAccessibleName(/\blast\b/i);
  await expect(inquiryPage.phone).toHaveAccessibleName(/phone/i);
  for (const { control, expectedName } of controls) {
    await expect.soft(control).toHaveAccessibleName(expectedName);
    expect.soft(
      await inquiryPage.visibleLabelTexts(control),
      `No persistent visible label is associated with ${String(expectedName)}.`,
    ).not.toHaveLength(0);
  }

  await expect.soft(inquiryPage.contactMethodGroup).toHaveAccessibleName(
    /preferred contact method/i,
  );
  expect.soft(
    await inquiryPage.visibleLabelTexts(inquiryPage.contactMethodGroup),
    'No persistent visible group label is associated with Contact Method.',
  ).not.toHaveLength(0);
  await expect.soft(inquiryPage.contactMethodGroup).toContainText(
    /Preferred Contact Method/i,
  );

});

test('TC-13 / AUTO-04 visible preference controls expose an accessible label and role', {
  tag: ['@regression', '@accessibility', '@known-issue'],
}, async ({ page, inquiryPage }) => {
  const observed = new Set<string>();
  const missingSemantics = new Set<string>();
  for (const method of ['Phone', 'Text', 'Email'] as const) {
    await inquiryPage.selectContactMethod(method);
    await inquiryPage.waitForContactPreferences();
    for (const [control, expectedName] of [
      [inquiryPage.preferredTime, 'Preferred Time of Day'],
      [inquiryPage.preferredDays, 'Preferred Days'],
    ] as const) {
      if (await control.isVisible()) {
        await expect(inquiryPage.form.getByText(expectedName, { exact: true })).toBeVisible();
        observed.add(expectedName);
        const namedCombobox = page.getByRole('combobox', { name: expectedName, exact: true });
        if (await control.and(namedCombobox).count() !== 1 ||
          (await inquiryPage.visibleLabelTexts(control)).length === 0) {
          missingSemantics.add(expectedName);
        }
      }
    }
  }
  expect(observed.size, 'At least one visible preference is needed to evaluate its semantics.').toBeGreaterThan(0);
  test.fail(missingSemantics.size > 0, '[AUTO-04] Visible preferences lack associated combobox semantics.');
  expect([...missingSemantics]).toEqual([]);
});

test('BUG-01 Last Name has a persistent associated visible label', {
  tag: ['@known-issue', '@regression', '@accessibility'],
}, async ({ inquiryPage }) => {
  await expect(inquiryPage.lastName).toBeVisible();
  await inquiryPage.lastName.fill('Taylor');
  await expect(inquiryPage.lastName).toHaveValue('Taylor');
  const hasAssociatedLabel =
    (await inquiryPage.lastNameByLabel.count()) === 1 &&
    (await inquiryPage.visibleLabelTexts(inquiryPage.lastName)).length > 0;
  const accessibleSnapshot = await inquiryPage.lastName.ariaSnapshot();
  if (
    !hasAssociatedLabel ||
    !/textbox "last name/i.test(accessibleSnapshot)
  ) {
    test.fail(
      true,
      '[BUG-01] Last Name has only a placeholder-derived accessible name.',
    );
  }
  await expect(inquiryPage.lastNameByLabel).toHaveCount(1);
  await expect(inquiryPage.lastName).toHaveAccessibleName(/last name/i);
  expect(
    await inquiryPage.visibleLabelTexts(inquiryPage.lastName),
  ).not.toHaveLength(0);
});

test('BUG-05 Phone has a persistent visible label associated with its input', {
  tag: ['@known-issue', '@regression', '@accessibility'],
}, async ({ inquiryPage }) => {
  await expect(inquiryPage.phoneLabel).toBeVisible();
  await expect(inquiryPage.phone).toHaveAccessibleName(/phone/i);
  const labels = await inquiryPage.visibleLabelTexts(inquiryPage.phone);
  if (labels.length === 0) {
    test.fail(
      true,
      '[BUG-05] Phone has visible adjacent text but no persistent label association.',
    );
  }
  expect(labels).not.toHaveLength(0);
});

test('TC-13 required-state semantics cover non-defective controls and optional SMS', {
  tag: ['@regression', '@accessibility'],
}, async ({ inquiryPage }) => {
  for (const requiredControl of [
    inquiryPage.firstName,
    inquiryPage.lastName,
    inquiryPage.email,
    inquiryPage.postalCode,
  ]) {
    expect(await inquiryPage.exposesRequiredState(requiredControl)).toBe(true);
  }
  expect(await inquiryPage.exposesRequiredState(inquiryPage.smsOptIn)).toBe(
    false,
  );
});

test('BUG-02 Phone exposes programmatic required state', {
  tag: ['@known-issue', '@regression', '@accessibility'],
}, async ({ inquiryPage }) => {
  const required = await inquiryPage.exposesRequiredState(inquiryPage.phone);
  if (!required) {
    test.fail(
      true,
      '[BUG-02] Visibly required Phone lacks programmatic required state.',
    );
  }
  expect(required).toBe(true);
});

test('BUG-02 Contact Method exposes required state through group or radio semantics', {
  tag: ['@known-issue', '@regression', '@accessibility'],
}, async ({ inquiryPage }) => {
  const groupRequired =
    (await inquiryPage.contactMethodGroup.getAttribute('aria-required')) ===
    'true';
  const radioRequired = await Promise.all(
    (['Phone', 'Text', 'Email'] as const).map((method) =>
      inquiryPage.exposesRequiredState(inquiryPage.contactMethod(method)),
    ),
  );
  const required = groupRequired || radioRequired.some(Boolean);
  if (!required) {
    test.fail(
      true,
      '[BUG-02] Visibly required Contact Method has no programmatic required state.',
    );
  }
  expect(required).toBe(true);
});

test('BUG-02 Privacy/Email Consent exposes programmatic required state', {
  tag: ['@known-issue', '@regression', '@accessibility'],
}, async ({ inquiryPage }) => {
  const required = await inquiryPage.exposesRequiredState(
    inquiryPage.privacyConsent,
  );
  if (!required) {
    test.fail(
      true,
      '[BUG-02] Visibly required Privacy/Email Consent lacks programmatic required state.',
    );
  }
  expect(required).toBe(true);
});

for (const behavior of ['exposes an invalid state', 'associates the visible error'] as const) {
  test(`BUG-03 invalid Phone ${behavior}`, {
    tag: ['@known-issue', '@regression', '@accessibility', '@negative'],
  }, async ({ inquiryPage }) => {
    await inquiryPage.fill({ phone: invalidLongPhone });
    await inquiryPage.blur(inquiryPage.phone);
    await expect(inquiryPage.phoneValidationMessage).toBeVisible();
    const supported = behavior === 'exposes an invalid state'
      ? (await inquiryPage.phone.getAttribute('aria-invalid')) === 'true'
      : await inquiryPage.phoneErrorIsAssociated();
    test.fail(!supported, `[BUG-03] Invalid Phone is missing the expected accessibility semantics: ${behavior}.`);
    expect(supported).toBe(true);
  });
}

test('TC-14 inquiry form remains usable at a 375px CSS viewport', {
  tag: ['@regression', '@responsive'],
}, async ({ page, inquiryPage }) => {
  await page.setViewportSize({ width: 375, height: 812 });

  await expect(inquiryPage.form).toBeVisible();
  await inquiryPage.fill(syntheticInquiry);
  await expect(inquiryPage.contactMethod('Email')).toBeChecked();
  await expect(inquiryPage.privacyConsent).toBeChecked();
  for (const control of Object.values(inquiryPage.primaryControls)) {
    await expect(control).toBeVisible();
    await expect(control).toBeEnabled();
  }

  const layout = await inquiryPage.formLayout();
  expect(layout.left).toBeGreaterThanOrEqual(0);
  expect(layout.right).toBeLessThanOrEqual(layout.viewportWidth);
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth);
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
});
