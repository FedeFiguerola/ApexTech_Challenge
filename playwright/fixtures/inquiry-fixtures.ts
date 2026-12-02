import { expect, test as base } from '@playwright/test';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { InquiryPage } from '../pages/inquiry-page.js';
import { diagnosticURL, InquiryNetworkMock } from '../network/inquiry-network-mock.js';

interface InquiryFixtures {
  formMountDiagnostics: FormMountDiagnostics;
  inquiryNetwork: InquiryNetworkMock;
  inquiryPage: InquiryPage;
}

interface FailedResource {
  readonly method: string;
  readonly url: string;
  readonly resourceType: string;
  readonly reason: string;
}

export function safeDiagnosticText(value: string): string {
  return value
    .replace(/https?:\/\/[^\s"'<>]+/g, (url) => diagnosticURL(url))
    .replace(
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
      '[redacted-email]',
    )
    .replace(
      /\b(?:bearer\s+)?[A-Za-z0-9_-]{32,}\b/gi,
      '[redacted-token]',
    )
    .replace(/\+?\d(?:[\s().-]*\d){7,}/g, '[redacted-phone]')
    .replace(/([?&][^=\s]+)=([^&\s]*)/g, '$1=[redacted]');
}

class FormMountDiagnostics {
  private mainDocument: {
    status: number;
    url: string;
    edge: string | null;
    cache: string | null;
  } | null = null;
  private readonly consoleErrors: string[] = [];
  private readonly pageErrors: string[] = [];
  private readonly failedRequests: FailedResource[] = [];
  private readonly failedAssets: FailedResource[] = [];
  private readonly navigationEvents: string[] = [];

  constructor(private readonly page: Page) {
    page.on('response', (response) => {
      const request = response.request();
      const resourceType = request.resourceType();
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        const headers = response.headers();
        const cache = headers['x-cache'] ?? '';
        this.mainDocument = {
          status: response.status(),
          url: diagnosticURL(response.url()),
          edge: /^cloudfront$/i.test(headers.server ?? '') ? 'CloudFront' : null,
          cache: /^(?:error|hit|miss|refreshhit) from cloudfront$/i.test(cache) ? cache : null,
        };
      }
      if (
        response.status() >= 400 &&
        (resourceType === 'script' || resourceType === 'stylesheet')
      ) {
        this.failedAssets.push({
          method: request.method(),
          url: diagnosticURL(response.url()),
          resourceType,
          reason: `HTTP ${response.status()}`,
        });
      }
    });
    page.on('requestfailed', (request) => {
      this.failedRequests.push({
        method: request.method(),
        url: diagnosticURL(request.url()),
        resourceType: request.resourceType(),
        reason: safeDiagnosticText(
          request.failure()?.errorText ?? 'Request failed without a reason.',
        ),
      });
    });
    page.on('console', (message) => {
      if (message.type() === 'error') {
        this.consoleErrors.push(safeDiagnosticText(message.text()));
      }
    });
    page.on('pageerror', (error) => {
      this.pageErrors.push(safeDiagnosticText(error.message));
    });
    page.on('framenavigated', (frame) => {
      this.navigationEvents.push(diagnosticURL(frame.url()));
    });
  }

  async report(
    form: Locator,
    controls: Readonly<Record<string, Locator>>,
    mountError?: unknown,
  ): Promise<Record<string, unknown>> {
    const present = (await form.count()) > 0;
    const visible = present ? await form.isVisible() : false;
    const primaryControls: Record<
      string,
      { present: boolean; visible: boolean }
    > = {};
    for (const [name, control] of Object.entries(controls)) {
      const controlPresent = (await control.count()) > 0;
      primaryControls[name] = {
        present: controlPresent,
        visible: controlPresent && await control.first().isVisible(),
      };
    }

    const categories: string[] = [];
    if (this.mainDocument && this.mainDocument.status >= 400) {
      categories.push('upstream-document-rejection');
    }
    if (!present) categories.push('form-not-mounted');
    else if (!visible) categories.push('form-not-visible');
    if (
      Object.values(primaryControls).some(
        (control) => !control.present || !control.visible,
      )
    ) {
      categories.push('primary-controls-unavailable');
    }
    if (this.failedAssets.length > 0) {
      categories.push('script-or-stylesheet-load-failures');
    }
    if (this.pageErrors.length > 0) categories.push('javascript-errors');
    if (mountError && categories.length === 0) {
      categories.push('unclassified-mount-failure');
    }

    return {
      categories,
      mountFailure:
        mountError instanceof Error
          ? safeDiagnosticText(`${mountError.name}: ${mountError.message.split('\n')[0]}`)
          : mountError === undefined
            ? null
            : 'Unknown mount failure.',
      mainDocument: this.mainDocument,
      finalURL: diagnosticURL(this.page.url()),
      title: safeDiagnosticText(await this.page.title()),
      ...this.activity(),
      navigationEvents: this.navigationEvents.slice(0, 25),
      frames: this.page.frames().map((frame) => ({
        name: safeDiagnosticText(frame.name()),
        url: diagnosticURL(frame.url()),
      })),
      form: {
        present,
        visible,
      },
      primaryControls,
    };
  }

  activity() {
    return {
      consoleErrors: this.consoleErrors.slice(0, 50),
      pageErrors: this.pageErrors.slice(0, 50),
      failedRequests: this.failedRequests.slice(0, 100),
      failedAssets: this.failedAssets.slice(0, 50),
    };
  }
}

async function attachFormMountFailure(
  page: Page,
  form: Locator,
  controls: Readonly<Record<string, Locator>>,
  diagnostics: FormMountDiagnostics,
  testInfo: TestInfo,
  mountError: unknown,
): Promise<void> {
  const attachmentErrors: Error[] = [];
  let report: Record<string, unknown>;
  try {
    report = await diagnostics.report(form, controls, mountError);
  } catch (error) {
    report = {
      diagnosticCollectionError: safeDiagnosticText(
        error instanceof Error ? error.message : 'Unknown diagnostic error.',
      ),
    };
  }

  try {
    await testInfo.attach('form-mount-diagnostics.json', {
      body: JSON.stringify(report, null, 2),
      contentType: 'application/json',
    });
  } catch (error) {
    attachmentErrors.push(
      error instanceof Error ? error : new Error('Could not attach diagnostics.'),
    );
  }

  try {
    await testInfo.attach('form-mount-failure.png', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  } catch (error) {
    attachmentErrors.push(
      error instanceof Error ? error : new Error('Could not attach screenshot.'),
    );
  }

  if (attachmentErrors.length > 0) {
    throw new AggregateError(
      [mountError, ...attachmentErrors],
      'Form mount failed; some diagnostic attachments also failed.',
    );
  }
  throw mountError;
}

export const test = base.extend<InquiryFixtures>({
  inquiryNetwork: [
    async ({ page, baseURL }, use) => {
      if (!baseURL) {
        throw new Error('Playwright baseURL is required for inquiry tests.');
      }

      const network = new InquiryNetworkMock(page, baseURL);
      await network.install();
      await use(network);
    },
    { auto: true },
  ],
  formMountDiagnostics: async ({ page }, use) => {
    const diagnostics = new FormMountDiagnostics(page);
    await use(diagnostics);
  },
  inquiryPage: async (
    { page, baseURL, inquiryNetwork, formMountDiagnostics },
    use,
    testInfo,
  ) => {
    if (!baseURL || !inquiryNetwork.isInstalled) {
      throw new Error('The approved baseURL and network interception are required before navigation.');
    }

    const inquiryPage = new InquiryPage(page);
    try {
      await inquiryPage.goto(baseURL);
    } catch (error) {
      await attachFormMountFailure(
        page,
        inquiryPage.form,
        inquiryPage.primaryControls,
        formMountDiagnostics,
        testInfo,
        error,
      );
    }
    await use(inquiryPage);
  },
});

export { expect };

test.afterEach(async ({ inquiryNetwork }, testInfo) => {
  if (inquiryNetwork.blockedWrites.length > 0) {
    // A known UI failure or skip must not mask a violation of the network policy.
    testInfo.expectedStatus = 'passed';
    await testInfo.attach('blocked-state-changing-requests.json', {
      body: JSON.stringify(inquiryNetwork.blockedWrites, null, 2),
      contentType: 'application/json',
    });
    inquiryNetwork.assertNoUnexpectedWrites();
  }
});
