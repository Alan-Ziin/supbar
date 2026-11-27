import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config.js'

// Mesmos fixtures/API simulada; Firefox não suporta a opção isMobile.
// O segundo projeto confere uma janela estreita, sem emular hardware móvel.
export default defineConfig({
  ...base,
  testMatch: 'checkout.spec.js',
  grep: /Pix criado (com resposta perdida|durante queda)/,
  projects: [
    { name: 'firefox-desktop', use: { ...devices['Desktop Firefox'] } },
    {
      name: 'firefox-estreito',
      use: {
        browserName: 'firefox',
        viewport: { width: 390, height: 844 },
      },
    },
  ],
})
