import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../fixtures/inquiry-fixtures.js';
import { invalidLongPhone, syntheticInquiry } from '../../data/inquiry-data.js';
import { expectNoInquirySubmission } from '../../helpers/inquiry-requests.js';
import { InquiryPage } from '../../pages/inquiry-page.js';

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

interface PreferenceCheck {
  readonly field: 'preferredTime' | 'preferredDays';
  readonly label: string;
  readonly options: readonly string[];
}

interface PreferenceAccessibility {
  readonly label: string;
  readonly role: 'combobox' | 'button' | 'listbox' | null;
  readonly named: boolean;
  readonly unlabeledGenericTrigger: boolean;
  readonly exposesChoices: boolean;
  readonly openedWithKeyboard: boolean | null;
  readonly selectedWithKeyboard: boolean;
}

async function observePreference(
  page: Page,
  inquiryPage: InquiryPage,
  { field, label, options }: PreferenceCheck,
): Promise<PreferenceAccessibility> {
  const control = inquiryPage[field];
  await expect(control, `${label} must be available to evaluate its accessibility`).toBeVisible();
  await expect(inquiryPage.form.getByText(label, { exact: true })).toBeVisible();

  const selection = inquiryPage.preferenceSelection(control);
  const native = await control.evaluate((element) => element instanceof HTMLSelectElement
    ? { value: element.value, atEnd: element.selectedIndex === element.options.length - 1 }
    : null);
  const form = inquiryPage.form;
  const button = form.getByRole('button');
  const trigger = await selection.and(button).isVisible() ? selection : control;
  const role = await trigger.and(form.getByRole('combobox')).count() === 1 ? 'combobox'
    : await trigger.and(button).count() === 1 ? 'button'
    : native && await trigger.and(form.getByRole('listbox')).count() === 1 ? 'listbox'
    : null;
  const named = role !== null && await trigger.and(form.getByRole(role, {
    name: new RegExp(`\\b${label}\\b`, 'i'),
  })).count() === 1;
  const unlabeledGenericTrigger = role === null && await trigger.evaluate((element) =>
    element instanceof HTMLDivElement &&
    !element.matches('[role], [aria-label], [aria-labelledby], [title]'));

  await trigger.focus();
  await expect(trigger).toBeFocused();
  if (native) {
    await page.keyboard.press(native.atEnd ? 'ArrowUp' : 'ArrowDown');
    return {
      label, role, named, unlabeledGenericTrigger,
      exposesChoices: role === 'combobox' || role === 'listbox',
      openedWithKeyboard: null,
      selectedWithKeyboard: await control.inputValue() !== native.value,
    };
  }

  const popup = inquiryPage.preferenceOptions(control);
  await expect(popup).toBeHidden();
  const before = (await selection.innerText()).trim();
  const startedCollapsed = await trigger.getAttribute('aria-expanded') === 'false';
  let openedWithKeyboard = false;
  for (const key of ['Enter', 'Space', 'ArrowDown']) {
    await page.keyboard.press(key);
    if (await popup.isVisible()) {
      openedWithKeyboard = true;
      break;
    }
  }
  if (openedWithKeyboard) {
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
  }
  const after = (await selection.innerText()).trim();
  const selectedWithKeyboard =
    openedWithKeyboard && after !== before && options.includes(after) && !(await popup.isVisible());

  // Confirm the same widget can open and select by pointer before classifying a keyboard failure.
  await inquiryPage.openPreferenceOptions(control);
  const listbox = popup.and(form.getByRole('listbox')).or(popup.getByRole('listbox'));
  const hasNamedOptions = (await Promise.all(options.map(async (option) =>
    await listbox.getByRole('option', { name: option, exact: true }).count() === 1,
  ))).every(Boolean);
  const popupTrigger = role === 'combobox' ||
    (role === 'button' && await trigger.getAttribute('aria-haspopup') === 'listbox');
  const expanded = await trigger.getAttribute('aria-expanded') === 'true';
  const pointerChoice = options.find((option) => option !== after);
  if (!pointerChoice) throw new Error(`No alternate ${label} option for the pointer check.`);
  await inquiryPage.fill({ [field]: pointerChoice });
  await expect(popup).toBeHidden();
  const collapsed = await trigger.getAttribute('aria-expanded') === 'false';

  return {
    label, role, named, unlabeledGenericTrigger,
    exposesChoices: popupTrigger && startedCollapsed && expanded && collapsed && hasNamedOptions,
    openedWithKeyboard,
    selectedWithKeyboard,
  };
}

test('TC-13 / BUG-08 visible preference controls expose a named, keyboard-operable choice', {
  tag: ['@regression', '@accessibility', '@known-issue'],
}, async ({ page, inquiryPage, inquiryNetwork }, testInfo) => {
  test.fail(true, '[BUG-08] Preferred Time and Preferred Days lack accessible choice semantics and keyboard operation.');
  const preferences: readonly PreferenceCheck[] = [
    { field: 'preferredTime', label: 'Preferred Time of Day', options: documentedTimeOptions },
    { field: 'preferredDays', label: 'Preferred Days', options: documentedDayOptions },
  ];
  const observed: PreferenceAccessibility[] = [];
  for (const method of ['Phone', 'Text', 'Email'] as const) {
    await inquiryPage.selectContactMethod(method);
    await inquiryPage.waitForContactPreferences();
    for (const preference of preferences) {
      if (!observed.some(({ label }) => label === preference.label) &&
        await inquiryPage[preference.field].isVisible()) {
        observed.push(await observePreference(page, inquiryPage, preference));
      }
    }
  }
  expect(observed, 'At least one visible preference is needed to evaluate its semantics').not.toHaveLength(0);
  await expectNoInquirySubmission(inquiryNetwork);
  await testInfo.attach('preference-accessibility.json', {
    body: JSON.stringify(observed, null, 2),
    contentType: 'application/json',
  });

  const inaccessible = observed.filter(({ named, exposesChoices, selectedWithKeyboard }) =>
    !named || !exposesChoices || !selectedWithKeyboard);
  expect(inaccessible, 'Each visible preference should be named and operable by keyboard').toEqual([]);
});

test('BUG-01 Last Name has a persistent associated visible label', {
  tag: ['@known-issue', '@regression', '@accessibility'],
}, async ({ inquiryPage }) => {
  test.fail(true, '[BUG-01] Populated Last Name has no associated visible label.');
  await expect(inquiryPage.lastName).toBeVisible();
  await inquiryPage.lastName.fill('Taylor');
  await expect(inquiryPage.lastName).toHaveValue('Taylor');
  await expect(inquiryPage.lastName).toHaveAccessibleName(/\blast\b/i);
  const labels = await inquiryPage.visibleLabelTexts(inquiryPage.lastName);
  expect(labels).not.toHaveLength(0);
});

test('BUG-05 Phone has a persistent visible label associated with its input', {
  tag: ['@known-issue', '@regression', '@accessibility'],
}, async ({ inquiryPage }) => {
  test.fail(true, '[BUG-05] Phone has visible adjacent text but no persistent label association.');
  await expect(inquiryPage.phoneLabel).toBeVisible();
  await expect(inquiryPage.phone).toHaveAccessibleName(/phone/i);
  const labels = await inquiryPage.visibleLabelTexts(inquiryPage.phone);
  expect(labels).not.toHaveLength(0);
});

test('BUG-09 early international Phone entry survives country initialization', {
  tag: ['@known-issue', '@regression'],
}, async ({ page, baseURL, inquiryNetwork }) => {
  if (!baseURL || !inquiryNetwork.isInstalled) {
    throw new Error('The approved baseURL and network interception are required before navigation.');
  }

  let releaseLookup!: () => void;
  const lookupGate = new Promise<void>((resolve) => {
    releaseLookup = resolve;
  });
  let lookupObserved = false;
  await page.route(/^https:\/\/ip2c\.org\/s(?:\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    lookupObserved = true;
    await lookupGate;
    await route.fulfill({
      status: 200,
      contentType: 'text/plain',
      headers: { 'access-control-allow-origin': '*' },
      body: '1;AR;ARG;Argentina',
    });
  });

  const inquiryPage = new InquiryPage(page);
  try {
    await inquiryPage.goto(baseURL);
    await expect.poll(() => lookupObserved, {
      message: 'The Phone widget did not request its default country.',
    }).toBe(true);

    const number = '+447700900123';
    await inquiryPage.phone.fill(number);
    await expect(inquiryPage.phone).toHaveValue(number);
    const before = await inquiryPage.phoneCountryWidgetDiagnostics();
    expect(before.widgetCount).toBe(1);
    expect(before.widgets[0].countryCode).toBeNull();

    const lookupResponse = page.waitForResponse((response) =>
      response.request().method() === 'GET' &&
      /^https:\/\/ip2c\.org\/s(?:\?.*)?$/.test(response.url()));
    releaseLookup();
    expect((await lookupResponse).status()).toBe(200);
    await inquiryPage.waitForPhoneCountryInitialization();
    // Capture before opening the dropdown, which moves focus away from the input.
    const phoneAfterInitialization = await inquiryPage.phone.inputValue();
    await inquiryPage.phoneCountrySelector.click();
    await expect(inquiryPage.phoneCountryList).toBeVisible();
    const after = await inquiryPage.phoneCountryWidgetDiagnostics();
    expect(after.widgetCount).toBe(1);
    expect(after.widgets[0].countryCode).toBe('AR');
    expect(after.widgets[0].dialCode).toBe('+54');
    test.fail(true, '[BUG-09] Country initialization overwrites the entered international dial code.');
    expect(phoneAfterInitialization).toBe(number);
  } finally {
    releaseLookup();
  }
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
  test.fail(true, '[BUG-02] Visibly required Phone lacks programmatic required state.');
  const required = await inquiryPage.exposesRequiredState(inquiryPage.phone);
  expect(required).toBe(true);
});

test('BUG-02 Contact Method exposes required state through group or radio semantics', {
  tag: ['@known-issue', '@regression', '@accessibility'],
}, async ({ inquiryPage }) => {
  test.fail(true, '[BUG-02] Visibly required Contact Method has no programmatic required state.');
  const groupRequired =
    (await inquiryPage.contactMethodGroup.getAttribute('aria-required')) ===
    'true';
  const radioRequired = await Promise.all(
    (['Phone', 'Text', 'Email'] as const).map((method) =>
      inquiryPage.exposesRequiredState(inquiryPage.contactMethod(method)),
    ),
  );
  const required = groupRequired || radioRequired.some(Boolean);
  expect(required).toBe(true);
});

test('BUG-02 Privacy/Email Consent exposes programmatic required state', {
  tag: ['@known-issue', '@regression', '@accessibility'],
}, async ({ inquiryPage }) => {
  test.fail(true, '[BUG-02] Visibly required Privacy/Email Consent lacks programmatic required state.');
  const required = await inquiryPage.exposesRequiredState(
    inquiryPage.privacyConsent,
  );
  expect(required).toBe(true);
});

for (const behavior of ['exposes an invalid state', 'associates the visible error'] as const) {
  test(`BUG-03 invalid Phone ${behavior}`, {
    tag: ['@known-issue', '@regression', '@accessibility', '@negative'],
  }, async ({ inquiryPage }) => {
    test.fail(true, `[BUG-03] Invalid Phone is missing the expected accessibility semantics: ${behavior}.`);
    await inquiryPage.fill({ phone: invalidLongPhone });
    await inquiryPage.blur(inquiryPage.phone);
    await expect(inquiryPage.phoneValidationMessage).toBeVisible();
    const supported = behavior === 'exposes an invalid state'
      ? (await inquiryPage.phone.getAttribute('aria-invalid')) === 'true'
      : await inquiryPage.phoneErrorIsAssociated();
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
