import { defineConfig } from "@playwright/test"

// Browser tests per role against the local Worker (fresh database and disposable logins on every run).
// Uses the Microsoft Edge already installed on Windows, so no Playwright browser download is needed.
// Run with `pnpm e2e` (builds the web app first).
export default defineConfig({
  testDir: "e2e",
  // One local Worker and one database: run tests one after another so state is predictable.
  workers: 1,
  fullyParallel: false,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:8787",
    channel: process.env.E2E_BROWSER_CHANNEL || "msedge",
    headless: true,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
  },
  outputDir: ".dev/e2e-results",
  webServer: {
    command: "python scripts/dev_worker.py",
    url: "http://127.0.0.1:8787/login",
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: "ignore",
    stderr: "pipe",
  },
})
