# ApexTech Inquiry Form QA

This repository contains the Task 3.3 Playwright UI suite for the inquiry form. The [assessment](./ApexTech_Challenge_Instructions.md), [exploratory report](./Task_1-Exploratory_Testing/exploratory-testing-report.md), and [test plan](./Task_2-Test_Plan/test-plan.md) define its scope.

## Architecture

```text
playwright/
  data/          Shared synthetic inputs and named test datasets
  fixtures/      Isolated page setup and automatic network-safety fixture
  helpers/       Shared assertions for captured inquiry requests
  network/       Typed endpoint-specific request capture and local mocks
  pages/         Inquiry form locators and user-facing interactions
  tests/
    inquiry-form/
      smoke.spec.ts
      submission.spec.ts
      validation.spec.ts
      security.spec.ts
      usability.spec.ts
```

The Page Object owns locators and user-facing interactions. The fixture installs interception before navigation and attaches mount diagnostics if access or readiness fails. The shared synthetic inquiry uses Email and omits optional contact preferences and manual Phone-country selection. Test data for names and emoji stay separate. Configuration, tooling, this README, and the [CI workflow](./.github/workflows/playwright.yml) remain at repository level.

## Setup and configuration

Requirements: Node.js 24 LTS and npm.

```bash
npm ci
npx playwright install chromium webkit
```

The default target is `https://public-site.stage.exclusiveresorts.com`; `.env` is not required for local runs or CI. To use a local override, copy `.env.example` to `.env` and set `BASE_URL`. The optional dotenv loader reads `.env`, while environment variables supplied by CI or the shell remain available to Node-based tooling.

`BASE_URL` must be an HTTPS **origin** on the explicitly approved staging host. Use `https://public-site.stage.exclusiveresorts.com`, not a page URL such as `https://public-site.stage.exclusiveresorts.com/inquire/`. Credentials, non-root paths, query strings, fragments, non-standard ports, and unapproved hosts fail configuration early. The inquiry route remains `/inquire/` in the Page Object. An explicitly supplied invalid value never falls back to staging.

The root `.env` convention is for local Node-based tools and future TypeScript API automation.

## Running tests

```bash
npm test
npm run test:smoke
npm run test:regression
npm run test:negative
npm run test:known-issues
npm run test:chromium
npm run test:webkit
npm run typecheck
npm run lint
npm run report
npx playwright test --list
npx playwright test --project=preflight-webkit --workers=1
```

Use `--grep` with `@preflight`, `@smoke`, `@regression`, `@negative`, `@known-issue`, `@characterization`, `@accessibility`, `@responsive`, or `@concurrency`. Each feature project depends only on its own browser's preflight. Test contexts are fresh, `fullyParallel` is enabled, and `PW_WORKERS` defaults to 2. Use `--workers=1` for isolated diagnostics. Preflights never retry; feature tests retry once in CI and not locally.

The suite writes an HTML report to `playwright-report/` and JSON to `test-results/results.json`. Failure screenshots and sanitized diagnostic attachments are included. First-retry traces omit snapshots, screenshots, sources, and attachments. Generated artifacts and private environment files are not tracked.

## Network safety

An automatic fixture installs `page.route()` before navigation and blocks service workers. Only exact, same-origin POSTs to `/submit-form/` and `/validate-email/` receive inquiry and email-validation mocks. Unexpected state-changing requests are denied locally and fail the test, even when the test has a known-issue annotation or skip. There is no telemetry allowlist. During diagnosis, an attempted conversion-event POST was blocked; it was not needed for the verified flow.

The inquiry body is a JSON envelope (`form: "SHORT_FORM"` and URL-encoded `values`) sent as `application/x-www-form-urlencoded`. The email request is a `text/plain;charset=UTF-8` JSON body containing `email`. Tests assert the captured requests and use synthetic data only. Custom network diagnostics record metadata, not request bodies, cookies, or query strings. No real inquiry, referral, or email-validation request was sent.

The active browser-loaded short-form handler accepts HTTP 200, parses `data`, and uses `data.id` for its success handoff. An empty `data` object did not reach confirmation. The controlled `{"data":{"id":1000001}}` response unlocked the actual referral interstitial's **Skip for now** link. Tests use that link without submitting the referral, then assert the same-origin `/submission-success/?success` URL and visible confirmation. This verifies the frontend mock contract, not the backend response schema or CRM persistence.

The 500 recovery test verifies visible failure feedback, the form remaining available, no confirmation or automatic retry over one second, and a second captured POST only after a manual retry. A separate test checks whether the 500 message exposes submitted values. TC-15 separately verifies Submit is disabled and labeled `Sending...` while the mock is held, and a physical second click at its original coordinates produces no additional inquiry POST over 500 ms. The held response is released and fulfilled before teardown.

## Traceability and current validation

| Test-plan IDs                     | Automation                                                               | Verified scope                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-01, TC-06 diagnostics          | [smoke.spec.ts](./playwright/tests/inquiry-form/smoke.spec.ts)           | Independent form-access preflights, usable primary controls, and Phone-widget DOM, hit-test, and screenshot evidence                                          |
| TC-02, TC-12, TC-15               | [submission.spec.ts](./playwright/tests/inquiry-form/submission.spec.ts) | Mocked confirmation and captured SMS states, 500 visibility and manual retry, held Submit state and duplicate-click protection                                |
| TC-03–TC-09, TC-13 Phone recovery | [validation.spec.ts](./playwright/tests/inquiry-form/validation.spec.ts) | Isolated required fields and consent, malformed and asynchronous email, Phone typing/selection/recovery, postal formats, names, emoji, and boundary feedback  |
| TC-10                             | [security.spec.ts](./playwright/tests/inquiry-form/security.spec.ts)     | Separate inert markup probes for First and Last Name; output behavior not verified                                                                            |
| TC-11, TC-13, TC-14               | [usability.spec.ts](./playwright/tests/inquiry-form/usability.spec.ts)   | Contact options and observed preference visibility; keyboard tab order, radio arrows, focus, labels and semantics; 375px form usability and document overflow |

### Results: December 2, 2026

Discovery selected **102 project tests**: 50 unique feature scenarios in each browser plus two preflights. The table combines the latest WebKit full run and the single Chromium preflight from the earlier matrix run. Both used two workers and zero retries.

| Project            | Discovered | Started | Passed | Expected failures | Unexpected failures | Unexpected passes | Skipped | Blocked |
| ------------------ | ---------: | ------: | -----: | ----------------: | ------------------: | ----------------: | ------: | ------: |
| WebKit preflight   |          1 |       1 |      1 |                 0 |                   0 |                 0 |       0 |       0 |
| WebKit features    |         50 |      50 |     35 |                12 |                   0 |                 0 |       3 |       0 |
| Chromium preflight |          1 |       1 |      0 |                 0 |                   1 |                 0 |       0 |       0 |
| Chromium features  |         50 |       0 |      0 |                 0 |                   0 |                 0 |       0 |      50 |
| **Total**          |    **102** |  **52** | **36** |            **12** |               **1** |             **0** |   **3** |  **50** |

- **Static checks:** `npm run typecheck` and `npm run lint` passed. The installed direct dependencies matched the lockfile; validation reused them rather than reinstalling locally.
- **WebKit:** The main document returned HTTP 200. The [fresh HTML report](./playwright-report/index.html) and [JSON results](./test-results/results.json) contain all 51 WebKit project tests. Playwright's `48 passed` summary includes 12 expected failures. There were no unexpected failures or passes. The three runtime skips started but did not verify their intended behavior.
- **Chromium:** The earlier preflight's main `/inquire/` document returned HTTP 403 with `Server: CloudFront` and `X-Cache: Error from cloudfront`. The form never mounted. The [archived matrix report](./.local-evidence/matrix-playwright-report/index.html) contains its screenshot and form-mount diagnostic; the matching [matrix JSON](./.local-evidence/matrix-test-results/results.json) records zero attempts for the 50 Chromium feature tests. Chromium was not rerun in this polish pass because staging access had not changed. Its form behavior remains unverified.

### Observations and limitations

- **Readiness:** Visible server-rendered controls could receive Playwright actions before Nuxt attached the handlers. The preflight now waits for hydration, but does not require the Phone-country control to open. After hydration, the same accessible locator opened the dropdown in WebKit. The diagnostic includes before/after screenshots with the Phone input masked, actual DOM and accessibility state, and the recorded `aria-expanded` transition.
- **TC-03:** The empty form checks all six required fields, and each isolated case checks its omitted field. Whether Submit is enabled or disabled, the test requires a visible field-specific cue or a programmatic invalid state and observes no inquiry POST for 500 ms. The enabled path was exercised on staging. An offline probe verified that a disabled button and hidden error alone do not satisfy the check.
- **AUTO-02 (UX observation):** While the mocked email response was held, WebKit showed no field-local busy state or status message and sent no inquiry POST. Releasing the mock produced the expected rejection feedback. A field-local loading indicator is an improvement opportunity, not a confirmed defect.
- **Phone:** The default flag initialized asynchronously to Argentina (`AR`, `+54`) in the local diagnostics and could overwrite a number entered too soon. The previous national baseline normalized under that country. The suite now waits for country initialization when operating Phone and uses the reserved international `+1` example, which normalized and passed validation without manual country selection. Keyboard entry and explicit United States selection were verified separately. The UK sample displayed invalid feedback; its intended support is open. WebKit rejected the `clipboard-write` permission, so genuine paste was skipped, not emulated.
- **Contact, email and input policy:** The custom preference dropdowns were visible for Phone only, with the documented options. This is a runtime observation, not an approved visibility rule. Malformed examples produced field feedback after blur; the immediate observations were recorded separately. Postal Code coverage is client-side only. Emoji behavior and the observed 50-character boundary are not product policies.
- **Rendered output:** TC-10 uses passive markup and a local DOM marker, with the test image intercepted locally and no executable handler or external callback. Name validation rejected both samples before a rendering surface was reached. Both cases are **not verifiable** within this flow, not XSS passes. The tests distinguish a validation block from a completed confirmation without a usable rendering surface and from an incomplete submission.

## Findings represented in automation

The `@known-issue` scenarios check their prerequisites before classifying a specific assertion failure as expected. If a defect no longer reproduces, the intended behavior must pass. Setup and interception failures are not known product failures.

| ID      | Runs | Reproduced behavior in WebKit                                                                                                                 |
| ------- | ---: | --------------------------------------------------------------------------------------------------------------------------------------------- |
| BUG-01  |    1 | Populated Last Name has only a placeholder-derived accessible name, without a persistent associated visible label.                            |
| BUG-02  |    3 | Phone, Contact Method, and Privacy/Email Consent lack programmatic required state.                                                            |
| BUG-03  |    2 | Invalid Phone lacks both `aria-invalid="true"` and an association to its visible message.                                                     |
| BUG-04  |    2 | First and Last Name validation messages use internal or inconsistent field identifiers.                                                       |
| BUG-05  |    1 | Visible `Phone*` text is not associated with the control, whose accessible name is `Enter a phone number`. This is a Task 3.3 finding.        |
| AUTO-01 |    1 | Mocked HTTP 500 feedback exposed the synthetic names, email, postal code, and Phone.                                                          |
| AUTO-03 |    1 | Missing Privacy/Email Consent blocked submission, but its field-specific message was hidden; only the generic validation summary was visible. |
| AUTO-04 |    1 | Both custom preference widgets worked by pointer but lacked an accessible name and choice role, and did not open or select by keyboard.        |

AUTO-04 does not prescribe a combobox. A named button with a listbox can satisfy the test if it exposes the popup state and options and supports keyboard selection.

## CI

The [GitHub Actions workflow](./.github/workflows/playwright.yml) runs on pushes, pull requests, and manual dispatch using Node.js 24. It installs from the lockfile, installs Chromium and WebKit, runs lint and type-checking, and executes the matrix with the same fail-closed fixture. It does not need `.env` or credentials. HTML and JSON reports and failure artifacts are uploaded even when tests fail. A Chromium access rejection makes CI non-green rather than reporting unrun tests as passes. CI runners were not exercised in this local verification; obtain approved staging access before treating Chromium as verified.
