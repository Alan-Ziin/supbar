import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config.js'

// Regressão adicional no Firefox, sem simular hardware móvel.
export default defineConfig({
  ...base,
  testMatch: 'dashboard.spec.js',
  projects: [
    { name: 'firefox-desktop', use: { ...devices['Desktop Firefox'] } },
    {
      name: 'firefox-estreito',
      use: { browserName: 'firefox', viewport: { width: 390, height: 844 } },
    },
  ],
})
