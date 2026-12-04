import { expect, test } from "@playwright/test"
import { NAV, PAGES, type Role, logins, signIn, watchForProblems } from "./helpers"

const HEADINGS: Record<string, RegExp> = {
  Leads: /^Leads/, Campaigns: /^Campaigns/, KPIs: /Cold calling KPIs/, Recordings: /^Recordings/, Logs: /Logs and lead history/, Users: /Internal accounts/,
}
const DENIED = "This page is not part of your workspace"

for (const role of Object.keys(NAV) as Role[]) {
  test.describe(`${role}`, () => {
    test("sidebar shows exactly this role's pages", async ({ page }) => {
      await signIn(page, role)
      const nav = page.getByRole("navigation", { name: "Main navigation" })
      for (const label of Object.keys({ ...PAGES, Sync: "", Export: "" })) {
        const link = nav.getByRole("link", { name: label, exact: true })
        if (NAV[role].includes(label)) await expect(link, `${label} missing for ${role}`).toBeVisible()
        else await expect(link, `${label} shown to ${role}`).toHaveCount(0)
      }
    })

    test("every allowed page loads cleanly, every other page is refused", async ({ page }) => {
      await signIn(page, role)
      const problems = watchForProblems(page)
      for (const [label, path] of Object.entries(PAGES)) {
        await page.goto(path)
        if (!NAV[role].includes(label)) {
          await expect(page.getByText(DENIED), `${label} should be refused for ${role}`).toBeVisible()
          continue
        }
        await expect(page.getByText(DENIED)).toHaveCount(0)
        if (label === "Console") await expect(page.getByRole("button", { name: /Call/ }).first()).toBeVisible()
        else await expect(page.getByRole("heading", { level: 1, name: HEADINGS[label] })).toBeVisible()
        await page.waitForLoadState("networkidle")
      }
      expect(problems, `problems while ${role} browsed`).toEqual([])
    })
  })
}

test("a setter only sees their own campaign in the Console", async ({ page }) => {
  await signIn(page, "setter")
  await expect(page.getByText("Fixture business 1-1").first()).toBeVisible()
  const campaigns = await page.evaluate(() => fetch("/api/campaigns").then((r) => r.json()))
  expect(campaigns.campaigns.map((c: { id: string }) => c.id)).toEqual(["fixture-campaign-1"])
  const other = await page.evaluate(() => fetch("/api/campaign-leads?campaignId=fixture-campaign-2").then((r) => r.status))
  expect(other).toBe(403)
})

test("a disabled account and a wrong password cannot sign in", async ({ page }) => {
  for (const [username, password] of [[logins().disabled.username, logins().disabled.password], [logins().setter.username, "wrong-password-for-test-000"]]) {
    await page.goto("/login")
    await page.getByPlaceholder("Username").fill(username)
    await page.getByPlaceholder("Password").fill(password)
    await page.getByRole("button", { name: "Login" }).click()
    await expect(page.locator("#loginError")).toBeVisible()
    await expect(page).toHaveURL(/\/login/)
  }
})

test("signing in is per tab: a new tab must sign in again", async ({ page, context }) => {
  await signIn(page, "manager")
  const second = await context.newPage()
  await second.goto("/")
  await expect(second).toHaveURL(/\/login/)
})
