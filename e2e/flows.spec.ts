import { expect, test, type Page } from "@playwright/test"
import { signIn, watchForProblems } from "./helpers"

const counters = (page: Page) => page.getByText(/Disposable campaign 1: \d+\/200 today, \d+ left\./).first()

test("setter saves a call outcome; queue, counters and notes update and survive a reload", async ({ page }) => {
  await signIn(page, "setter")
  const problems = watchForProblems(page)
  await expect(counters(page)).toBeVisible()
  const before = Number((await counters(page).innerText()).match(/: (\d+)\/200/)![1])
  const firstRow = page.locator(".console-lead-row").first()
  const leadName = (await firstRow.locator("strong").innerText()).trim()

  await page.getByText("No answer", { exact: true }).first().click()
  const saveRequests: string[] = []
  page.on("request", (request) => { if (request.url().includes("/api/")) saveRequests.push(`${request.method()} ${new URL(request.url()).pathname}`) })
  await page.getByRole("button", { name: "Save attempt", exact: true }).click()
  await expect(page.getByText("Saved: No answer.")).toBeVisible()
  await expect(counters(page)).toContainText(`: ${before + 1}/200 today`)
  await expect(page.locator(".console-lead-row", { hasText: leadName }).first()).toContainText(/no.answer/i)
  // A save is one request; the page patches itself instead of reloading the queue.
  expect(saveRequests).toEqual(["POST /api/logs"])

  const notes = page.getByPlaceholder("Objections, pains, next step")
  await notes.click()
  await notes.press("End")
  await notes.pressSequentially(" e2e note")
  await expect(page.getByText("Notes saved.")).toBeVisible()

  await page.reload()
  await expect(counters(page)).toContainText(`: ${before + 1}/200 today`)
  await expect(page.locator(".console-lead-row", { hasText: leadName }).first()).toContainText(/no.answer/i)
  await expect(page.getByPlaceholder("Objections, pains, next step")).toHaveValue(/e2e note$/)
  expect(problems).toEqual([])
})

test("owner marks an imported lead DNC from the Leads page", async ({ page }) => {
  await signIn(page, "owner")
  const problems = watchForProblems(page)
  // The fixture data has no imported lead lists, so import a one-lead list through the API first.
  const imported = await page.evaluate(async () => {
    const post = (body: unknown) => fetch("/api/import-leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json())
    const begin = await post({ action: "begin", fileName: "e2e.xlsx", sheets: [{ sourceName: "E2E List" }] })
    const sheetName = begin.sheets?.[0]?.sheetName || begin.sheetNames?.[0] || "E2E List"
    const dial = "+447700900777"
    await post({ action: "rows", sheetName, leads: [{ rowNumber: 2, businessName: "E2E Dental", phone: dial, phoneDial: dial, phoneType: "Mobile",
      phones: [{ label: "Mobile", type: "Mobile", value: dial, dial, primary: true }], rawFields: [{ label: "Business Name", value: "E2E Dental" }] }] })
    await post({ action: "finish", fileName: "e2e.xlsx", importedSheets: [{ sheetName }] })
    return sheetName
  })
  await page.goto("/leads")
  const select = page.getByRole("checkbox", { name: "Select E2E Dental" })
  await expect(select, `imported list ${imported} not shown`).toBeVisible()
  await select.check()
  page.once("dialog", (dialog) => void dialog.accept())
  await page.getByRole("button", { name: "Mark DNC" }).click()
  await expect(page.getByText("Bulk DNC update saved.")).toBeVisible()

  const logs = await page.evaluate(() => fetch("/api/logs").then((r) => r.json()))
  expect(logs.logs.some((log: { businessName: string; outcome: string }) => log.businessName === "E2E Dental" && log.outcome === "dnc")).toBe(true)
  expect(problems).toEqual([])
})
