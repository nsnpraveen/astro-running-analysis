import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 240000,
  use: {
    baseURL: 'http://localhost:8765',
    acceptDownloads: true,
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--autoplay-policy=no-user-gesture-required'] } : { args: ['--autoplay-policy=no-user-gesture-required'] },
  },
  webServer: { command: 'python3 -m http.server 8765', port: 8765, reuseExistingServer: true },
});
