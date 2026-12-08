# ApexTech Inquiry Form — QA Assessment

A focused QA assessment of the Exclusive Resorts inquiry form. The repository contains exploratory findings, a risk-based test plan, Playwright UI automation, and Postman/Newman API checks.

## Project contents

| Path                                 | Purpose                                                     |
| ------------------------------------ | ----------------------------------------------------------- |
| `Task_1-Exploratory_Testing/`        | Exploratory testing report and supporting evidence          |
| `Task_2-Test_Plan/`                  | Scope, risk assessment, and 15 test cases                   |
| `playwright/`                        | Page Object, fixtures, network mocks, helpers, and UI specs |
| `postman/`                           | Postman collection and placeholder environment              |
| `.github/workflows/playwright.yml`   | GitHub Actions workflow                                     |
| `ApexTech_Challenge_Instructions.md` | Original assessment brief                                   |

The Playwright Page Object owns form locators and interactions. Fixtures register network interception before navigation. Inquiry submission and email validation are mocked; unexpected state-changing requests are blocked. This keeps automated UI runs from creating CRM leads.

## Requirements and setup

- Node.js 24.x and npm
- Chromium and WebKit browser binaries for Playwright
- Postman desktop is optional for importing and manually inspecting the collection; Newman is installed as a project dependency

Install dependencies and browsers:

```bash
npm install
npx playwright install chromium webkit
```

For a clean, lockfile-based install (as used in CI), use `npm ci` instead of `npm install`.

The default browser target is `https://public-site.stage.exclusiveresorts.com`. No `.env` file is required. To override it locally, copy `.env.example` to `.env` and set `BASE_URL` to the approved HTTPS origin only; do not append `/inquire/` or another path. The Playwright configuration rejects unapproved hosts and malformed origins.

## Running the Playwright suite

```bash
# Smoke-tagged tests
npm run test:smoke

# Regression-tagged tests
npm run test:regression

# Full configured browser matrix, including preflights and all tags
npm test
```

For a WebKit-only run while Chromium access is restricted:

```bash
npm run test:smoke -- --project=webkit
npm run test:regression -- --project=webkit
```

`test:smoke` selects `@smoke` tests; `test:regression` selects `@regression` tests. The browser projects depend on their corresponding preflight projects, so the preflight runs before the selected browser tests. `npm test` runs the full configured suite across Chromium and WebKit.

Useful additional commands:

```bash
npm run test:negative
npm run test:known-issues
npm run test:chromium
npm run test:webkit
npm run typecheck
npm run lint
npm run report
```

Playwright writes the HTML report to `playwright-report/` and JSON results and failure artifacts to `test-results/`. These generated directories are ignored by Git and are created after a local test run.

## Postman and Newman

Newman is pinned in `devDependencies` and is installed by `npm install` / `npm ci`. Import `postman/collection.json` and `postman/environment.json` into Postman to inspect individual requests and their request-level scripts.

The collection's default environment is intentionally locked: `allowLiveReads`, `allowLiveWrites`, and `allowProductionWrites` are all `false`. With the untouched environment, live requests are blocked by the pre-request safety checks; this is intentional and may appear as a failed configuration/safety assertion in Newman. To execute a scenario, point `baseUrl` to a local stub you control or an owner-approved target, and explicitly enable only the required safety switch. A request must not be sent to a live target without authorization. API-01 through API-05 are POSTs and may create inquiry records if the server accepts them, including requests intended as negative tests. Use an approved QA mailbox for any authorized live POST.

Newman commands:

```bash
# Functional API folders
npm run test:api

# Isolated ten-iteration, read-only latency check
npm run test:api:latency

# Direct Newman invocation required by the assessment
newman run postman/collection.json -e postman/environment.json
```

The exported environment uses the staging origin by default and contains placeholders only. Change `baseUrl` to an approved target when authorized; a non-staging POST also requires the separate `allowProductionWrites` opt-in. Every API request now checks its individual response time is numeric and under 2,000 ms. API-07 must run by itself for exactly ten iterations and sends GET requests only; its ten-sample nearest-rank p95 is a separate aggregate check, not a replacement for the per-response assertion. It measures method-rejection latency, not successful inquiry-submission performance or system scalability.

## CI

`.github/workflows/playwright.yml` is configured for pushes, pull requests, and manual dispatch. It uses Node.js 24 on `ubuntu-latest`, installs dependencies with `npm ci`, installs Chromium and WebKit, runs ESLint and TypeScript checks, then runs the full Playwright suite. The workflow uploads Playwright reports and test artifacts even when the test job fails. The Postman/Newman suite is not run in CI because its POST scenarios can create inquiry records.

The workflow file is included in the repository; a successful GitHub Actions execution is not claimed by this deliverable.

## Known limitations and next steps

- **Browser access:** The latest full `npm test` run executed 104 test instances. WebKit's preflight passed and all 13 known-issue cases ran as expected failures. Chromium's preflight failed with HTTP 403 before the form mounted, so 51 tests did not run. Chromium behavior remains unverified under this access restriction.
- **Known UI findings:** The exploratory report records nine findings. There are 13 defined known-issue test instances. These tests use unconditional `test.fail()` declarations, so a passing check is reported as an unexpected pass until it is promoted to a normal regression test.
- **XSS:** The passive name probes were blocked by client-side validation before reaching an application-controlled rendering surface. Rendered-output XSS protection is therefore unverified, not passed.
- **API access:** A manual staging HAR captured one successful `POST /submit-form/` response (HTTP 200, JSON with numeric `data.id`). The raw HAR is intentionally excluded from the repository because it may contain session or personal data; the sanitized request/response contract is documented here. No live POST was replayed by the collection. The negative API cases were exercised against a loopback stub; live server-side validation remains unverified. A staging GET received CloudFront HTTP 403, which is an access restriction rather than application evidence.
- **API-05:** The current collection uses a non-destructive SQL-injection-style Last Name value and checks for internal database-error or stack-trace leakage. This black-box check does not prove SQL-injection immunity.
- **API-07:** The recorded ten-sample p95 (28 ms) was measured against the loopback stub's GET/405 behavior. It is not a staging performance measurement.
- **Product questions:** The supported emoji/name policy, the UK phone format, conditional visibility rules for preferred time/day, and whether the observed 50-character name limit is an approved requirement need product-owner confirmation.

With another day, I would prioritize an owner-approved isolated API test endpoint or sink to verify server-side validation and the revised API-05 case without risking production leads; obtain the access policy needed for Chromium; run the committed workflow in GitHub Actions; and complete a dedicated screen-reader evaluation and product-acceptance review for the open input rules.

## Assessment artefacts

- [Exploratory testing report](./Task_1-Exploratory_Testing/exploratory-testing-report.md)
- [Test plan](./Task_2-Test_Plan/test-plan.md)
- [Playwright CI workflow](./.github/workflows/playwright.yml)
