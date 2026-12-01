import { defineConfig, devices } from '@playwright/test';

const webBaseUrl = process.env.E2E_WEB_URL ?? 'http://localhost:3000';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: webBaseUrl,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  ...(process.env.CI
    ? {
        webServer: [
          {
            command: 'npm run start:prod --workspace=@art-gallery/api',
            url: 'http://localhost:4000/api/health',
            reuseExistingServer: false,
            timeout: 120_000,
          },
          {
            command: 'npm run start --workspace=@art-gallery/web',
            url: 'http://localhost:3000',
            reuseExistingServer: false,
            timeout: 120_000,
          },
        ],
      }
    : {}),
});
