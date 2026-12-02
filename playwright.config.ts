import 'dotenv/config';
import { defineConfig } from '@playwright/test';

const DEFAULT_BASE_URL = 'https://public-site.stage.exclusiveresorts.com';
const APPROVED_HOSTS = new Set(['public-site.stage.exclusiveresorts.com']);

function getBaseURL(): string {
  const baseURL = process.env.BASE_URL ?? DEFAULT_BASE_URL;

  let url: URL;
  try {
    url = new URL(baseURL);
  } catch {
    throw new Error('BASE_URL must be an absolute HTTPS URL.');
  }

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== '/' ||
    /[?#]/.test(baseURL) ||
    !APPROVED_HOSTS.has(url.hostname.toLowerCase())
  ) {
    throw new Error(
      `BASE_URL must be an HTTPS origin on an approved host (${[...APPROVED_HOSTS].join(', ')}), without credentials, a path, query, or fragment.`,
    );
  }

  return url.origin;
}

function getWorkerCount(): number {
  const configuredWorkers = process.env.PW_WORKERS;
  if (configuredWorkers === undefined) return 2;
  if (!/^[1-9]\d*$/.test(configuredWorkers)) {
    throw new Error('PW_WORKERS must be a positive integer.');
  }

  return Number(configuredWorkers);
}

export default defineConfig({
  testDir: './playwright/tests/inquiry-form',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: getWorkerCount(),
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  outputDir: 'test-results',
  timeout: 45_000,
  expect: {
    timeout: 7_000,
  },
  use: {
    baseURL: getBaseURL(),
    serviceWorkers: 'block',
    headless: true,
    actionTimeout: 10_000,
    navigationTimeout: 30_000,
    screenshot: 'only-on-failure',
    trace: { mode: 'on-first-retry', snapshots: false, screenshots: false, sources: false, attachments: false },
  },
  projects: [
    {
      name: 'preflight-chromium',
      retries: 0,
      testMatch: '**/smoke.spec.ts',
      grep: /@preflight/,
      use: { browserName: 'chromium' },
    },
    {
      name: 'preflight-webkit',
      retries: 0,
      testMatch: '**/smoke.spec.ts',
      grep: /@preflight/,
      use: { browserName: 'webkit' },
    },
    {
      name: 'chromium',
      dependencies: ['preflight-chromium'],
      grepInvert: /@preflight/,
      use: { browserName: 'chromium' },
    },
    {
      name: 'webkit',
      dependencies: ['preflight-webkit'],
      grepInvert: /@preflight/,
      use: { browserName: 'webkit' },
    },
  ],
});
