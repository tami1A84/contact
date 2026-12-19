import { defineConfig, devices } from '@playwright/test';

// 実行ファイルは CHROMIUM_PATH で指定できる（未指定なら Playwright 同梱のもの）。
// WebKit は、このホストでは起動できない（共有ライブラリ不足）ので、ここでは使わない。
const iphone = devices['iPhone 15'];

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: [['list']],
  use: {
    // パスキーは https か localhost でだけ動く（IPアドレスの場所では作れない）。Chromium では localhost を使う
    baseURL: 'http://localhost:4173',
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
    {
      // iPhone 12 mini（375×812）。はみ出しとアクションの並びだけを見る
      name: 'iphone-12-mini',
      grep: /横にはみ出さない|アクション/,
      use: {
        browserName: 'chromium',
        viewport: { width: 375, height: 812 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
      },
    },
  ],
});
