import { defineConfig, devices } from '@playwright/test'

const ci = !!process.env.CI
// Locally, use the installed Chrome. CI downloads and covers every engine.
const chrome = ci ? {} : { channel: 'chrome' }

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/results',
  fullyParallel: true,
  workers: 2,
  timeout: 60_000,
  reporter: ci ? [['list'], ['github']] : 'list',
  use: { baseURL: 'http://localhost:5199', trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run build && npx vite build demo && npx vite preview demo --port 5199 --strictPort',
    url: 'http://localhost:5199',
  },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], ...chrome } },
    { name: 'android', use: { ...devices['Pixel 7'], ...chrome } },
    ...(ci
      ? [
          // Headless Firefox has no WebGL on machines without a GPU, so CI gives it a virtual display.
          { name: 'firefox', use: { ...devices['Desktop Firefox'], headless: false } },
          { name: 'webkit', use: devices['Desktop Safari'] },
          { name: 'iphone', use: devices['iPhone 15'] },
        ]
      : []),
  ],
})
