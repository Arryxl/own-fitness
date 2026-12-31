import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run against a throwaway database (DATA_DIR) with test
// sign-in (AUTH_DEV=1) and a fake AI (AI_FAKE=1): nothing real is touched.
//   npm run test:e2e
const PORT = 3300;
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  workers: 3,
  use: { baseURL, actionTimeout: 20_000, locale: "es-CO", screenshot: "only-on-failure", ...devices["Pixel 7"] },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npx next dev -p ${PORT}`,
        url: baseURL,
        timeout: 240_000,
        reuseExistingServer: false,
        env: {
          AUTH_DEV: "1",
          DATA_DIR: mkdtempSync(path.join(tmpdir(), "ironlog-e2e-")),
          APP_ORIGIN: baseURL,
          GEMINI_TIER: "free",
          AI_FAKE: "1",
          AI_DAILY_MESSAGES: "2",
          ADMIN_EMAILS: "",
        },
      },
});
