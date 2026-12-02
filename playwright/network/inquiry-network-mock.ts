import type { Page, Request, Route } from '@playwright/test';

export interface CapturedInquiryRequest {
  readonly method: string;
  readonly url: string;
  readonly contentType: string | null;
  readonly body: InquiryRequestBody | null;
  readonly parseError?: string;
}

export interface CapturedEmailValidationRequest {
  readonly method: string;
  readonly url: string;
  readonly contentType: string | null;
  readonly body: EmailValidationRequestBody | null;
  readonly parseError?: string;
}

export interface InquiryRequestBody {
  readonly form: string;
  readonly values: string;
}

export interface EmailValidationRequestBody {
  readonly email: string;
}

export interface BlockedWrite {
  readonly method: string;
  readonly url: string;
  readonly contentType: string | null;
  readonly status: 403;
}

export interface MockResponse {
  readonly status: number;
  readonly body: string;
  readonly contentType?: string;
}

export interface EmailValidationResponse {
  readonly valid: boolean;
}

export interface CapturedEmailValidationResponse {
  readonly valid: boolean;
}

class HeldResponse {
  private unblock!: () => void;
  private readonly waitForRelease = new Promise<void>((resolve) => {
    this.unblock = resolve;
  });
  private completion?: Promise<void>;
  private released = false;

  get isPending(): boolean {
    return this.completion !== undefined && !this.released;
  }

  respond(fulfill: () => Promise<void>): Promise<void> {
    this.completion = this.waitForRelease.then(fulfill);
    return this.completion;
  }

  async release(): Promise<void> {
    this.released = true;
    this.unblock();
    await this.completion;
  }
}

const READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const MOCK_SUCCESSFUL_SUBMISSION: MockResponse = {
  status: 200,
  body: JSON.stringify({ data: { id: 1000001 } }),
  contentType: 'application/json',
};

export function diagnosticURL(value: string): string {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '[non-http-url]';
    const safePath = url.pathname.split('/').map((segment) => {
      if (/@|%40/i.test(segment)) return '[redacted-email]';
      if (/^\d{8,}$/.test(segment) || /^[A-Za-z0-9_~+%-]{24,}$/.test(segment)) {
        return '[redacted-token]';
      }
      return segment;
    }).join('/');
    return `${url.origin}${safePath}`;
  } catch {
    return '[invalid-url]';
  }
}

function isInquiryRequestBody(value: unknown): value is InquiryRequestBody {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'form' in value &&
    typeof value.form === 'string' &&
    'values' in value &&
    typeof value.values === 'string'
  );
}

function isEmailValidationRequestBody(
  value: unknown,
): value is EmailValidationRequestBody {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'email' in value &&
    typeof value.email === 'string'
  );
}

function captureJSONRequest<T>(
  request: Request,
  isExpectedBody: (value: unknown) => value is T,
  expectedShape: string,
):
  | { readonly body: T }
  | { readonly body: null; readonly parseError: string } {
  const body = request.postData();
  if (!body) {
    return { body: null, parseError: 'Request body is empty.' };
  }

  try {
    const parsed: unknown = JSON.parse(body);
    if (!isExpectedBody(parsed)) {
      return {
        body: null,
        parseError: `Request JSON does not match the expected ${expectedShape} shape.`,
      };
    }

    return { body: parsed };
  } catch {
    return {
      body: null,
      parseError: 'Request body is not valid JSON.',
    };
  }
}

function captureMetadata(
  request: Request,
): Pick<BlockedWrite, 'method' | 'url' | 'contentType'> {
  const headers = request.headers();
  return {
    method: request.method().toUpperCase(),
    url: diagnosticURL(request.url()),
    contentType: headers['content-type'] ?? null,
  };
}

function captureInquiryRequest(request: Request): CapturedInquiryRequest {
  return {
    ...captureMetadata(request),
    ...captureJSONRequest(
      request,
      isInquiryRequestBody,
      'inquiry request',
    ),
  };
}

function captureEmailValidationRequest(
  request: Request,
): CapturedEmailValidationRequest {
  return {
    ...captureMetadata(request),
    ...captureJSONRequest(
      request,
      isEmailValidationRequestBody,
      'email-validation request',
    ),
  };
}

export class InquiryNetworkMock {
  readonly submissionRequests: CapturedInquiryRequest[] = [];
  readonly emailValidationRequests: CapturedEmailValidationRequest[] = [];
  readonly emailValidationResponses: CapturedEmailValidationResponse[] = [];
  readonly blockedWrites: BlockedWrite[] = [];
  completedSubmissionResponses = 0;

  private readonly submissionURL: URL;
  private readonly emailValidationURL: URL;
  private submissionResponse: MockResponse = MOCK_SUCCESSFUL_SUBMISSION;
  private emailResponse: EmailValidationResponse = { valid: true };
  private submissionGate?: HeldResponse;
  private emailValidationGate?: HeldResponse;
  private installed = false;

  constructor(
    private readonly page: Page,
    baseURL: string,
  ) {
    this.submissionURL = new URL('/submit-form/', baseURL);
    this.emailValidationURL = new URL('/validate-email/', baseURL);
  }

  get isInstalled(): boolean {
    return this.installed;
  }

  async install(): Promise<void> {
    if (this.installed) {
      throw new Error('Inquiry network interception is already installed.');
    }

    await this.page.route('**/*', (route) => this.intercept(route));
    this.installed = true;
  }

  setSubmissionResponse(response: MockResponse): void {
    this.submissionResponse = response;
  }

  setEmailValidationResponse(response: EmailValidationResponse): void {
    this.emailResponse = response;
  }

  holdNextEmailValidation(response: EmailValidationResponse): HeldResponse {
    if (this.emailValidationGate) {
      throw new Error('An email-validation response is already being held.');
    }
    this.setEmailValidationResponse(response);
    this.emailValidationGate = new HeldResponse();
    return this.emailValidationGate;
  }

  holdNextSubmission(response: MockResponse): HeldResponse {
    if (this.submissionGate) {
      throw new Error('A submission response is already being held.');
    }
    this.setSubmissionResponse(response);
    this.submissionGate = new HeldResponse();
    return this.submissionGate;
  }

  assertNoUnexpectedWrites(): void {
    if (this.blockedWrites.length === 0) return;

    const requests = this.blockedWrites
      .map(({ method, url }) => `${method} ${url}`)
      .join('\n');
    throw new Error(`Unexpected state-changing requests were blocked:\n${requests}`);
  }

  isInquirySubmission(request: Request): boolean {
    return this.matchesEndpoint(request, this.submissionURL);
  }

  isEmailValidation(request: Request): boolean {
    return this.matchesEndpoint(request, this.emailValidationURL);
  }

  private matchesEndpoint(request: Request, endpoint: URL): boolean {
    const url = new URL(request.url());
    return (
      request.method().toUpperCase() === 'POST' &&
      url.origin === endpoint.origin &&
      url.pathname === endpoint.pathname &&
      url.search === ''
    );
  }

  private isPayloadImageRequest(request: Request, url: URL): boolean {
    if (request.resourceType() !== 'image') return false;

    const sourceDocument = new URL(request.frame().url());
    const expectedImageURL = new URL('x', sourceDocument);
    return (
      url.origin === this.submissionURL.origin &&
      url.href === expectedImageURL.href
    );
  }

  private async intercept(route: Route): Promise<void> {
    const request = route.request();
    const method = request.method().toUpperCase();
    const url = new URL(request.url());

    if (this.isPayloadImageRequest(request, url)) {
      await route.fulfill({
        status: 404,
        contentType: 'text/plain',
        body: 'Blocked local XSS test image.',
      });
      return;
    }

    if (this.isEmailValidation(request)) {
      this.emailValidationRequests.push(captureEmailValidationRequest(request));
      const gate = this.emailValidationGate;
      this.emailValidationGate = undefined;
      const { valid } = this.emailResponse;
      const fulfill = async () => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ valid }),
        });
        this.emailValidationResponses.push({ valid });
      };
      await (gate ? gate.respond(fulfill) : fulfill());
      return;
    }

    if (this.isInquirySubmission(request)) {
      this.submissionRequests.push(captureInquiryRequest(request));
      const gate = this.submissionGate;
      this.submissionGate = undefined;
      const response = this.submissionResponse;
      const fulfill = async () => {
        await route.fulfill(response);
        this.completedSubmissionResponses += 1;
      };
      await (gate ? gate.respond(fulfill) : fulfill());
      return;
    }

    if (READ_ONLY_METHODS.has(method) &&
      url.pathname !== this.submissionURL.pathname &&
      url.pathname !== this.emailValidationURL.pathname
    ) {
      await route.continue();
      return;
    }

    this.blockedWrites.push({
      ...captureMetadata(request),
      status: 403,
    });

    await route.fulfill({
      status: 403,
      contentType: 'text/plain',
      body: 'Blocked by the inquiry test network safety policy.',
    });
  }
}
