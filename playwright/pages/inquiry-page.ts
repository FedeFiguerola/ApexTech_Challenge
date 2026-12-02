import { expect, type Locator, type Page } from '@playwright/test';
import type { InquiryData } from '../data/inquiry-data.js';

export type InquiryField =
  | 'firstName' | 'lastName' | 'email' | 'postalCode' | 'phone'
  | 'contactMethod' | 'privacyConsent' | 'smsOptIn';

interface PhoneDropdownProbe {
  readonly observer: MutationObserver;
  readonly transitions: string[];
}

type PhoneDropdownProbeWindow = Window & {
  __phoneDropdownProbe?: PhoneDropdownProbe;
};

interface NuxtRoot extends HTMLElement {
  __vue_app__?: {
    config: { globalProperties: { $nuxt?: { isHydrating?: boolean } } };
  };
}

export class InquiryPage {
  readonly form: Locator;
  readonly firstName: Locator;
  readonly lastName: Locator;
  readonly email: Locator;
  readonly postalCode: Locator;
  readonly phone: Locator;
  readonly phoneLabel: Locator;
  readonly phoneCountrySelector: Locator;
  readonly phoneCountryList: Locator;
  private readonly phoneCountryWidgets: Locator;
  readonly contactMethodGroup: Locator;
  readonly privacyConsent: Locator;
  readonly smsOptIn: Locator;
  readonly preferredTime: Locator;
  readonly preferredDays: Locator;
  readonly submitButton: Locator;
  readonly emailValidationError: Locator;
  readonly phoneValidationMessage: Locator;
  readonly successConfirmation: Locator;
  readonly submissionFailure: Locator;
  readonly validationSummary: Locator;

  constructor(private readonly page: Page) {
    this.form = page.locator('#pardot-short-form');
    this.firstName = page.getByLabel('Name*', { exact: true });
    this.lastName = page.getByLabel(/last name/i).or(page.getByPlaceholder('Last', { exact: true }));
    this.email = page.getByRole('textbox', { name: /email/i });
    this.postalCode = page.getByRole('textbox', { name: /postal|zip/i });
    this.phone = page.getByRole('textbox', { name: /phone/i });
    this.phoneLabel = this.fieldContainer('phone').getByText(/^Phone\s*\*?$/i);
    this.phoneCountrySelector = page.getByRole('button', {
      name: 'Country Code Selector',
    });
    this.phoneCountryWidgets = this.form.locator('.vti__dropdown');
    this.phoneCountryList = this.phoneCountryWidgets.locator('.vti__dropdown-list');
    this.contactMethodGroup = page.getByRole('group', {
      name: /preferred contact method|contact method/i,
    });
    this.privacyConsent = page.getByRole('checkbox', {
      name: /I expressly consent to receive emails from Exclusive Resorts/i,
    });
    this.smsOptIn = page.getByRole('checkbox', { name: /sms/i });
    this.preferredTime = this.preferenceControl('Preferred Time of Day');
    this.preferredDays = this.preferenceControl('Preferred Days');
    this.submitButton = this.form.getByRole('button', {
      name: /^(?:submit|sending|submitting)\b/i,
    });
    this.emailValidationError = this.validationMessages('email').first();
    this.phoneValidationMessage = this.validationMessages('phone').filter({
      hasText: /valid phone number/i,
    });
    this.successConfirmation = page.getByText(
      'Thank you for inquiring about Club Membership.',
      { exact: true },
    );
    this.submissionFailure = page.getByText(
      /error 500/i,
    );
    this.validationSummary = this.form.getByText(/There was a problem with your submission/i);
  }

  get primaryControls(): Readonly<Record<string, Locator>> {
    return {
      firstName: this.firstName,
      lastName: this.lastName,
      email: this.email,
      postalCode: this.postalCode,
      phone: this.phone,
      contactPhone: this.contactMethod('Phone'),
      contactText: this.contactMethod('Text'),
      contactEmail: this.contactMethod('Email'),
      privacyConsent: this.privacyConsent,
      smsOptIn: this.smsOptIn,
      submit: this.submitButton,
    };
  }

  async goto(baseURL: string): Promise<void> {
    const url = new URL('/inquire/', baseURL);
    const response = await this.page.goto(url.href, {
      waitUntil: 'domcontentloaded',
    });
    if (!response) throw new Error('No response for the main inquiry document.');
    if (!response.ok()) {
      throw new Error(
        `Main inquiry document returned HTTP ${response.status()}.`,
      );
    }

    await expect(this.page).toHaveURL(url.href);
    await expect(this.page).toHaveTitle(/Request More Information/i);
    // SSR controls can be visible and clickable before their Vue handlers are attached.
    await expect.poll(() => this.page.evaluate(() =>
      document.querySelector<NuxtRoot>('#__nuxt')
        ?.__vue_app__?.config.globalProperties.$nuxt?.isHydrating,
    ), {
      message: 'The inquiry application did not finish Nuxt hydration',
      timeout: 12_000,
    }).toBe(false);
    await Promise.all([
      expect(this.form).toBeVisible(),
      ...Object.entries(this.primaryControls).map(([field, control]) =>
        expect(control, `${field} was not available on the inquiry form`).toBeVisible(),
      ),
    ]);
  }

  async fill(data: Partial<InquiryData>): Promise<void> {
    if (data.firstName !== undefined) await this.firstName.fill(data.firstName);
    if (data.lastName !== undefined) await this.lastName.fill(data.lastName);
    if (data.email !== undefined) await this.email.fill(data.email);
    if (data.postalCode !== undefined) await this.postalCode.fill(data.postalCode);
    if (data.phone !== undefined || data.phoneCountry !== undefined) {
      await this.waitForPhoneCountryInitialization();
    }
    if (data.phoneCountry !== undefined) {
      await this.selectPhoneCountry(data.phoneCountry);
    }
    if (data.phone !== undefined) await this.phone.fill(data.phone);
    if (data.contactMethod !== undefined) {
      await this.selectContactMethod(data.contactMethod);
    }
    if (data.preferredTime !== undefined || data.preferredDays !== undefined) {
      await this.waitForContactPreferences();
    }
    if (data.preferredTime !== undefined) {
      await this.selectPreference(this.preferredTime, 'Preferred Time of Day', data.preferredTime);
    }
    if (data.preferredDays !== undefined) {
      await this.selectPreference(this.preferredDays, 'Preferred Days', data.preferredDays);
    }
    if (data.privacyConsent !== undefined) {
      await this.setChecked(this.privacyConsent, data.privacyConsent);
    }
    if (data.smsOptIn !== undefined) {
      await this.setChecked(this.smsOptIn, data.smsOptIn);
    }
  }

  async selectContactMethod(method: InquiryData['contactMethod']): Promise<void> {
    await this.setChecked(this.contactMethod(method), true);
  }

  async waitForContactPreferences(): Promise<void> {
    // Let FormKit commit the radio change before waiting on Vue's preference transition.
    await this.page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    }));
    await expect(this.form.locator('.fade-med-enter-active, .fade-med-leave-active'))
      .toHaveCount(0);
  }

  async waitForPhoneCountryInitialization(): Promise<void> {
    // The widget's asynchronous default country can otherwise overwrite an entered dial code.
    const flag = this.phoneCountryWidgets.locator('.vti__selection .vti__flag');
    await expect(flag, 'The Phone widget did not initialize a default country')
      .toHaveClass(/(?:^|\s)[a-z]{2}(?:\s|$)/, { timeout: 10_000 });
  }

  async selectPhoneCountry(optionName: string): Promise<void> {
    if (!(await this.phoneCountryList.isVisible())) {
      await this.phoneCountrySelector.click();
    }
    const option = this.phoneCountryList.getByRole('option', { name: optionName, exact: true });
    await option.scrollIntoViewIfNeeded();
    await option.click();
    await expect(this.phoneCountryList).toBeHidden();
  }

  async phoneCountryWidgetDiagnostics() {
    const widgets = await this.phoneCountryWidgets.all();
    const options = this.phoneCountryWidgets.locator('.vti__dropdown-item');
    const details = await Promise.all(widgets.map(async (widget) => {
      const [snapshot, visible, enabled, boundingBox, dom] = await Promise.all([
        widget.ariaSnapshot({ timeout: 2_000 }),
        widget.isVisible(),
        widget.isEnabled(),
        widget.boundingBox({ timeout: 2_000 }),
        widget.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const pointHits = document.elementsFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          ).slice(0, 5);
          const flag = element.querySelector('.vti__flag');
          const countryTitle = element.getAttribute('title') ?? flag?.getAttribute('title');
          const countryCode = Array.from(flag?.classList ?? []).find((name) => /^[a-z]{2}$/.test(name));
          const selectedOption = countryCode
            ? element.querySelector(`.vti__dropdown-item .vti__flag.${countryCode}`)?.closest('.vti__dropdown-item')
            : null;
          return {
            tag: element.localName,
            role: element.getAttribute('role'),
            ariaLabel: element.getAttribute('aria-label'),
            ariaHasPopup: element.getAttribute('aria-haspopup'),
            ariaExpanded: element.getAttribute('aria-expanded'),
            ariaDisabled: element.getAttribute('aria-disabled'),
            countryTitle: countryTitle ?? null,
            countryCode: countryCode?.toUpperCase() ?? null,
            dialCode: countryTitle?.match(/\+\d{1,4}\b/)?.[0] ??
              element.querySelector('.vti__selection')?.textContent?.match(/\+\d{1,4}\b/)?.[0] ??
              selectedOption?.textContent?.match(/\+\d{1,4}\b/)?.[0] ??
              null,
            pointHits: pointHits.map((hit) => ({
              tag: hit.localName,
              classes: Array.from(hit.classList).slice(0, 5),
              insideWidget: element.contains(hit),
            })),
          };
        }),
      ]);
      return {
        ...dom,
        accessibleSnapshot: snapshot.split('\n')[0] || null,
        visible,
        enabled,
        boundingBox,
      };
    }));
    return {
      accessibleLocatorCount: await this.phoneCountrySelector.count(),
      widgetCount: widgets.length,
      widgets: details,
      dropdownVisible: await this.phoneCountryWidgets.locator('.vti__dropdown-list:visible').count() > 0,
      optionCount: await options.count(),
      visibleOptionCount: await options.filter({ visible: true }).count(),
    };
  }

  async startPhoneCountryDropdownObservation(): Promise<void> {
    await this.page.evaluate(() => {
      const target = document.querySelector('.vti__dropdown');
      if (!(target instanceof HTMLElement)) return;

      const probeWindow = window as PhoneDropdownProbeWindow;
      probeWindow.__phoneDropdownProbe?.observer.disconnect();
      const transitions: string[] = [];
      const observer = new MutationObserver((mutations) => {
        for (const [index, mutation] of mutations.entries()) {
          const nextValue =
            mutations[index + 1]?.oldValue ??
            target.getAttribute('aria-expanded');
          transitions.push(
            `${mutation.oldValue ?? '[missing]'} -> ${nextValue ?? '[missing]'}`,
          );
        }
      });
      observer.observe(target, {
        attributes: true,
        attributeOldValue: true,
        attributeFilter: ['aria-expanded'],
      });
      probeWindow.__phoneDropdownProbe = { observer, transitions };
    });
  }

  async finishPhoneCountryDropdownObservation(): Promise<string[]> {
    return this.page.evaluate(() => {
      const probeWindow = window as PhoneDropdownProbeWindow;
      const probe = probeWindow.__phoneDropdownProbe;
      if (!probe) return [];

      probe.observer.disconnect();
      delete probeWindow.__phoneDropdownProbe;
      return [...probe.transitions];
    });
  }

  async submit(): Promise<void> {
    await this.submitButton.click();
  }

  async attemptInvalidSubmit(): Promise<'disabled' | 'clicked'> {
    if (await this.submitButton.isDisabled()) {
      await expect(this.submitButton).toBeDisabled();
      return 'disabled';
    }
    await this.submit();
    return 'clicked';
  }

  async expectSubmissionConfirmed(inquiryURL: string): Promise<void> {
    const successPath = '/submission-success/?success';
    const skipReferral = this.page.getByRole('link', { name: 'Skip for now', exact: true });
    await expect(this.successConfirmation.or(skipReferral).filter({ visible: true }).first())
      .toBeVisible();
    if (await skipReferral.isVisible()) {
      await expect(skipReferral).toHaveAttribute('href', successPath);
      await skipReferral.click();
    }
    await expect(this.page).toHaveURL(new URL(successPath, inquiryURL).href);
    await expect(this.successConfirmation).toBeVisible();
  }

  contactMethod(method: InquiryData['contactMethod']): Locator {
    return this.page.getByRole('radio', { name: method, exact: true });
  }

  async blur(locator: Locator): Promise<void> {
    await locator.press('Tab');
  }

  validationMessages(field: InquiryField, { includeHidden = false } = {}): Locator {
    const container = this.fieldContainer(field);
    const messages = field === 'phone'
      ? container.getByText(/^(?:Please enter a valid phone number|.*required)/i)
      : container.locator('.formkit-message');
    return includeHidden ? messages : messages.filter({ visible: true });
  }

  requiredFieldFeedback(field: InquiryField): Locator {
    const message = field === 'contactMethod'
      ? /\brequired\b|(?:select|choose).*contact method/i
      : /\brequired\b/i;
    const control = this.controlFor(field);
    const targets = field === 'contactMethod' ? control.or(control.getByRole('radio')) : control;
    const invalid = targets.and(this.form.locator('[aria-invalid="true"]'));
    return this.validationMessages(field).filter({ hasText: message })
      .or(invalid)
      .filter({ visible: true });
  }

  async fieldIsInvalid(field: InquiryField): Promise<boolean> {
    const container = this.fieldContainer(field);
    const invalid = await container.getAttribute('data-invalid');
    return (
      invalid === 'true' ||
      (await this.controlFor(field).getAttribute('aria-invalid')) === 'true'
    );
  }

  async emailPendingState() {
    const container = this.fieldContainer('email');
    const [fieldBusy, busyDescendants, visibleStatuses] = await Promise.all([
      container.evaluate((field) => field.matches('[aria-busy="true"], [data-loading="true"]')),
      container.locator('[aria-busy="true"], [data-loading="true"]').filter({ visible: true }).count(),
      container.getByRole('status').filter({ hasText: /\S/, visible: true }).count(),
    ]);
    return { fieldBusy, busyDescendants, visibleStatuses };
  }

  async exposesRequiredState(control: Locator): Promise<boolean> {
    return control.evaluate(
      (element) =>
        element.matches(':required') ||
        element.getAttribute('aria-required') === 'true',
    );
  }

  async visibleLabelTexts(control: Locator): Promise<string[]> {
    return control.evaluate((element) => {
      const labels =
        element instanceof HTMLInputElement ||
        element instanceof HTMLSelectElement ||
        element instanceof HTMLTextAreaElement ||
        element instanceof HTMLButtonElement
          ? element.labels
          : null;
      const associatedLabels = labels ? Array.from(labels) : [];
      const labelledBy = (element.getAttribute('aria-labelledby') ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((id) => document.getElementById(id))
        .filter((label): label is HTMLElement => label instanceof HTMLElement);
      const fieldsetLegend =
        element instanceof HTMLFieldSetElement
          ? element.querySelector(':scope > legend')
          : null;
      const candidates = [
        ...associatedLabels,
        ...labelledBy,
        ...(fieldsetLegend ? [fieldsetLegend] : []),
      ];
      return candidates
        .filter((label) => {
          const style = window.getComputedStyle(label);
          const bounds = label.getBoundingClientRect();
          return (
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            Number.parseFloat(style.opacity) > 0 &&
            bounds.width > 0 &&
            bounds.height > 0
          );
        })
        .map((label) =>
          label instanceof HTMLElement
            ? label.innerText.trim()
            : (label.textContent ?? '').trim(),
        )
        .filter(Boolean);
    });
  }

  async focusAppearance(control: Locator) {
    return control.evaluate((element) => {
      const style = window.getComputedStyle(element);
      return {
        focusVisible: element.matches(':focus-visible'),
        outline: style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0 &&
          style.outlineColor !== 'transparent' ? style.outline : 'none',
        boxShadow: style.boxShadow,
        borderColor: style.borderColor,
        backgroundColor: style.backgroundColor,
      };
    });
  }

  async phoneErrorIsAssociated(): Promise<boolean> {
    const errorId = await this.phoneValidationMessage.getAttribute('id');
    const describedBy = await this.phone.getAttribute('aria-describedby');
    const errorMessage = await this.phone.getAttribute('aria-errormessage');
    const references = `${describedBy ?? ''} ${errorMessage ?? ''}`
      .split(/\s+/)
      .filter(Boolean);
    return errorId !== null && references.includes(errorId);
  }

  async phoneErrorStateIsCleared(): Promise<boolean> {
    const invalid = await this.phone.getAttribute('aria-invalid');
    const errorCount = await this.phoneValidationMessage.count();
    return (invalid === null || invalid === 'false') && errorCount === 0;
  }

  async submitProgressState() {
    const [disabled, busy, progressLabel] = await Promise.all([
      this.submitButton.isDisabled(),
      this.submitButton.getAttribute('aria-busy'),
      this.submitButton.and(this.form.getByRole('button', {
        name: /\b(?:sending|submitting)\b/i,
      })).count(),
    ]);
    return { disabled, busy: busy === 'true', progressLabel: progressLabel > 0 };
  }

  async pasteFromClipboard(control: Locator, value: string): Promise<void> {
    await this.page.evaluate(async (text) => {
      await navigator.clipboard.writeText(text);
    }, value);
    await control.focus();
    await this.page.keyboard.press('Control+V');
  }

  async optionLabels(control: Locator): Promise<string[]> {
    if (await control.evaluate((element) => element instanceof HTMLSelectElement)) {
      return (await control.locator('option:not([value=""])').allTextContents()).map((label) => label.trim());
    }

    const options = await this.openPreferenceOptions(control);
    const labels = await options.locator(':scope > div').allTextContents();
    await this.preferenceSelection(control).click();
    await expect(options).toBeHidden();
    return labels.map((label) => label.trim());
  }

  preferenceOptions(control: Locator): Locator {
    return control.locator('.items');
  }

  preferenceSelection(control: Locator): Locator {
    return control.locator('.selected');
  }

  async openPreferenceOptions(control: Locator): Promise<Locator> {
    const list = this.preferenceOptions(control);
    if (!(await list.isVisible())) await this.preferenceSelection(control).click();
    await expect(list).toBeVisible();
    return list;
  }

  renderedValue(value: string): Locator {
    return this.page.getByText(value, { exact: true });
  }

  async formLayout(): Promise<{
    left: number;
    right: number;
    clientWidth: number;
    scrollWidth: number;
    viewportWidth: number;
    documentWidth: number;
  }> {
    return this.form.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return {
        left: bounds.left,
        right: bounds.right,
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        viewportWidth: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
      };
    });
  }

  private controlFor(field: InquiryField): Locator {
    return field === 'contactMethod' ? this.contactMethodGroup : this[field];
  }

  private fieldContainer(field: InquiryField): Locator {
    const selector = field === 'phone' ? '.phone-group' : '.formkit-outer';
    return this.form.locator(selector).filter({ has: this.controlFor(field) }).last();
  }

  private async setChecked(control: Locator, checked: boolean): Promise<void> {
    if ((await control.isChecked()) === checked) return;

    // FormKit places its visible decorator over the native control.
    const decorator = this.form
      .locator('label.formkit-wrapper')
      .filter({ has: control })
      .locator('.formkit-decorator');
    if (await decorator.isVisible()) {
      await decorator.click();
    } else if (checked) {
      await control.check();
    } else {
      await control.uncheck();
    }
    await expect(control).toBeChecked({ checked });
  }

  private async selectPreference(control: Locator, field: string, value: string): Promise<void> {
    await expect(control, `${field} was requested but is not visible`).toBeVisible();
    await expect(control, `${field} was requested but is disabled`).toBeEnabled();
    if (await control.evaluate((element) => element instanceof HTMLSelectElement)) {
      await control.selectOption({ label: value });
      return;
    }

    const options = await this.openPreferenceOptions(control);
    await options.getByText(value, { exact: true }).click();
    await expect(this.preferenceSelection(control)).toHaveText(value);
  }

  private preferenceControl(label: string): Locator {
    const customControl = this.form.locator('.formkit-wrapper')
      .filter({ has: this.page.getByText(label, { exact: true }) })
      .locator('.custom-select');
    return this.page.getByRole('combobox', { name: label, exact: true }).or(customControl);
  }
}
