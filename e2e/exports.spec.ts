import { readFileSync } from "node:fs"
import { expect, test, type Download, type Page } from "@playwright/test"
import { signIn, watchForProblems } from "./helpers"

function isZip(download: Download, path: string) {
  // Every .xlsx file is a zip archive, which starts with "PK".
  return readFileSync(path).subarray(0, 2).toString("latin1") === "PK" && download.suggestedFilename().endsWith(".xlsx")
}

async function importList(page: Page) {
  await page.evaluate(async () => {
    const post = (body: unknown) => fetch("/api/import-leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json())
    const begin = await post({ action: "begin", fileName: "export.xlsx", sheets: [{ sourceName: "Export List" }] })
    const sheetName = begin.sheets[0].sheetName
    await post({ action: "rows", sheetName, leads: [{ rowNumber: 2, businessName: "Export Clinic", phone: "+447700900888", phoneDial: "+447700900888",
      phoneType: "Mobile", phones: [], rawFields: [{ label: "Business Name", value: "Export Clinic" }, { label: "City", value: "Leeds" }] }] })
    await post({ action: "finish", fileName: "export.xlsx", importedSheets: [{ sheetName }] })
  })
}

test("manager downloads an Excel workbook from the Console export panel", async ({ page }) => {
  await signIn(page, "manager")
  const problems = watchForProblems(page)
  await page.goto("/?tool=export")
  await page.locator("select[name=type]").selectOption("everything")
  await expect(page.locator("select[name=format]")).toHaveValue("xlsx")
  await page.locator("select[name=range]").selectOption("all_time")
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download" }).click()])
  expect(download.suggestedFilename()).toMatch(/^voicecake_everything_all-time_.+\.xlsx$/)
  expect(isZip(download, await download.path())).toBe(true)
  expect(problems).toEqual([])
})

test("owner downloads the lead lists workbook from the Leads page", async ({ page }) => {
  await signIn(page, "owner")
  await importList(page)
  await page.goto("/leads")
  await expect(page.getByText("Export Clinic").first()).toBeVisible()
  // The button opens the download in a new tab; the browser reports the download on this page.
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export XLSX" }).click()])
  expect(file.suggestedFilename()).toMatch(/^voicecake_leads_updated_.+\.xlsx$/)
  expect(isZip(file, await file.path())).toBe(true)
})
