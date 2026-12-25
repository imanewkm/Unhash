import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_WEB_PORT ?? 4173);
const BASE_URL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions:
          process.env.PLAYWRIGHT_EXECUTABLE_PATH !== undefined
            ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH }
            : {},
      },
    },
  ],
  ...(process.env.E2E_EXTERNAL_SERVERS
    ? {}
    : {
        webServer: {
          command: "node ../e2e/start-servers.mjs",
          url: BASE_URL,
          reuseExistingServer: false,
          timeout: 60_000,
        },
      }),
});
