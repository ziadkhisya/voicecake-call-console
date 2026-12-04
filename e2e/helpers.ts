import { readFileSync } from "node:fs"
import { expect, type Page } from "@playwright/test"

export type Role = "owner" | "director" | "manager" | "setter"
type Login = { username: string; password: string; role: string; status: string }

/** Disposable logins written by scripts/dev_worker.py when the test server starts. */
export function logins(): Record<string, Login> {
  return JSON.parse(readFileSync(new URL("../.dev/logins.json", import.meta.url), "utf8"))
}

export async function signIn(page: Page, key: string) {
  const login = logins()[key]
  await page.goto("/login")
  await page.getByPlaceholder("Username").fill(login.username)
  await page.getByPlaceholder("Password").fill(login.password)
  await page.getByRole("button", { name: "Login" }).click()
  await expect(page).not.toHaveURL(/\/login/)
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible()
}

/**
 * Call after signing in (the login page's own session check is expected to be refused).
 * Collects problems a user would hit without noticing in a screenshot: uncaught page errors
 * and API calls the server rejected or failed (4xx/5xx).
 */
export function watchForProblems(page: Page) {
  const problems: string[] = []
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`))
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400) problems.push(`${response.status()} ${new URL(response.url()).pathname}`)
  })
  return problems
}

/** Which sidebar pages each role sees (from app-shell navGroups and the router's RequireRole). */
export const NAV: Record<Role, string[]> = {
  owner: ["Console", "Leads", "Campaigns", "KPIs", "Recordings", "Logs", "Sync", "Export", "Users"],
  director: ["Console", "Leads", "KPIs", "Recordings", "Logs"],
  manager: ["Console", "Leads", "Campaigns", "KPIs", "Recordings", "Logs", "Sync", "Export"],
  setter: ["Console", "KPIs", "Recordings", "Logs"],
}

export const PAGES: Record<string, string> = {
  Console: "/", Leads: "/leads", Campaigns: "/campaigns", KPIs: "/kpis", Recordings: "/recordings", Logs: "/logs", Users: "/users",
}
