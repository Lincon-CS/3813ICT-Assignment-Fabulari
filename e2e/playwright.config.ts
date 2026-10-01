import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests drive the real Angular app against the real backend and
 * MongoDB. Start MongoDB, then `npm run e2e` (see Phase2.md). The web servers
 * below are started for you; DB_NAME is a throw-away database.
 */
export default defineConfig({
  testDir: '.',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4200', trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'node src/index.js',
      cwd: '../server',
      url: 'http://localhost:3000/api/health',
      reuseExistingServer: false,
      env: { DB_NAME: 'fabulari_e2e', JWT_SECRET: 'e2e-secret' },
    },
    { command: 'npx ng serve --port 4200', cwd: '../fabulari-client', url: 'http://localhost:4200', reuseExistingServer: true, timeout: 180_000 },
  ],
});
