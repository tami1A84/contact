import { defineConfig, devices } from '@playwright/test';

// 実行ファイルは CHROMIUM_PATH で指定できる（未指定なら Playwright 同梱のもの）。
// WebKit は、このホストでは起動できない（共有ライブラリ不足）ので、ここでは使わない。
const iphone = devices['iPhone 15'];

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node tests/serve.mjs',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    {
      name: 'iphone-viewport',
      use: {
        browserName: 'chromium',
        viewport: iphone.viewport,
        deviceScaleFactor: iphone.deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
        launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
      },
    },
  ],
});
