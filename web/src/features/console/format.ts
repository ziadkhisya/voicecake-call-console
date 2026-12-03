import type { Lead } from "./types"

export function cleanPhone(value = "") {
  const text = String(value).trim()
  const digits = text.replace(/\D/g, "")
  return digits ? `${text.startsWith("+") ? "+" : ""}${digits}` : ""
}

export function decisionMakers(lead?: Lead) {
  const rows = (lead?.decisionMakers || []).filter((item) => item.name || item.role)
  if (rows.length) return rows
  return lead?.decisionMakerName || lead?.decisionMakerRole ? [{ name: lead.decisionMakerName, role: lead.decisionMakerRole }] : []
}

export function phoneOptions(lead?: Lead) {
  const rows = (lead?.phoneNumbers || []).map((phone) => ({
    value: String(phone.value || phone.dial || "").trim(), dial: cleanPhone(phone.dial || phone.value),
    type: String(phone.type || phone.label || "Phone"), primary: Boolean(phone.primary),
  })).filter((phone) => phone.value || phone.dial)
  const fallback = cleanPhone(lead?.phoneDial || lead?.phone)
  if (fallback && !rows.some((phone) => phone.dial === fallback)) rows.unshift({ value: lead?.phone || fallback, dial: fallback, type: "Primary", primary: true })
  return rows.filter((phone, index) => phone.dial && rows.findIndex((item) => item.dial === phone.dial) === index)
}

export function numeric(...values: unknown[]) {
  const value = values.find((item) => item !== "" && item !== null && item !== undefined)
  const match = String(value ?? "").match(/-?\d+(?:\.\d+)?/)
  return match ? Number(match[0]) : 0
}

export function normalizedBusiness(value = "") {
  return value.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim()
}

export function formatTimer(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds || 0))
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`
}

export function formatDateTime(value = "") {
  if (!value) return "-"
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export function callbackIso(value: string, timeZone: string) {
  if (!value) return ""
  const [dateText, timeText = "09:00"] = value.split("T")
  const [year, month, day] = dateText.split("-").map(Number)
  const [hour, minute] = timeText.split(":").map(Number)
  if (!year || !month || !day || Number.isNaN(hour) || Number.isNaN(minute)) return value
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", { timeZone, hour12: false, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    const desiredUtc = Date.UTC(year, month - 1, day, hour, minute)
    let utc = desiredUtc
    for (let index = 0; index < 3; index += 1) {
      const parts = Object.fromEntries(formatter.formatToParts(new Date(utc)).map((part) => [part.type, part.value]))
      const zonedAsUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour === "24" ? "00" : parts.hour), Number(parts.minute))
      utc = desiredUtc - (zonedAsUtc - utc)
    }
    return new Date(utc).toISOString()
  } catch { return value }
}

export function callbackInputValue(value: string, timeZone: string) {
  if (!value) return ""
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return value
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value.slice(0, 16)
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, hour12: false, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(date).map((part) => [part.type, part.value]))
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}`
  } catch { return value.slice(0, 16) }
}

export function localStamp(value = new Date()) {
  const pad = (part: number) => String(part).padStart(2, "0")
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}_${pad(value.getHours())}-${pad(value.getMinutes())}-${pad(value.getSeconds())}`
}

export function localDate(value: Date) {
  const pad = (part: number) => String(part).padStart(2, "0")
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
}

export function kpiPath(range: string) {
  if (range === "all") return "/api/kpis?period=day&range=all_time&allTime=1"
  const now = new Date()
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const to = new Date(from)
  if (range === "yesterday") { from.setDate(from.getDate() - 1); to.setDate(to.getDate() - 1) }
  if (range === "this_week") from.setDate(from.getDate() - ((from.getDay() + 6) % 7))
  if (range === "last_week") { from.setDate(from.getDate() - ((from.getDay() + 6) % 7) - 7); to.setTime(from.getTime()); to.setDate(to.getDate() + 6) }
  const params = new URLSearchParams({ period: "day", from: localDate(from), to: localDate(to) })
  return `/api/kpis?${params}`
}

export function percent(value: number, total: number) {
  return total ? `${Math.round((value / total) * 100)}%` : "0%"
}
