import { defineConfig, devices } from '@playwright/test'

const ci = !!process.env.CI
// Locally, use the installed Chrome. CI downloads and covers every engine.
const chrome = ci ? {} : { channel: 'chrome' }

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/results',
  fullyParallel: true,
  workers: ci ? 2 : 3,
  timeout: 60_000,
  reporter: ci ? [['list'], ['github']] : 'list',
  use: { baseURL: 'http://localhost:5199', trace: 'retain-on-failure' },
  webServer: {
    command: 'npx vite build demo && npx vite preview demo --port 5199 --strictPort',
    url: 'http://localhost:5199',
  },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], ...chrome } },
    { name: 'android', use: { ...devices['Pixel 7'], ...chrome } },
    ...(ci
      ? [
          { name: 'firefox', use: devices['Desktop Firefox'] },
          { name: 'webkit', use: devices['Desktop Safari'] },
          { name: 'iphone', use: devices['iPhone 15'] },
        ]
      : []),
  ],
})
