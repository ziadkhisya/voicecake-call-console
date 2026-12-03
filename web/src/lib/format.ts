// Display helpers shared by every page.
type People = { decisionMakerName?: string; decisionMakerRole?: string; decisionMakers?: { name?: string; role?: string }[] }

export function toDate(value?: string) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? date : null
}

// Local calendar day as YYYY-MM-DD, for comparing with date inputs.
export const localDay = (value?: string) => toDate(value)?.toLocaleDateString("en-CA") || ""

const short: Intl.DateTimeFormatOptions = { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" }

export function dateTime(value?: string, timeZone?: string) {
  const date = toDate(value)
  return date ? new Intl.DateTimeFormat(undefined, { ...short, timeZone, timeZoneName: timeZone ? "short" : undefined }).format(date) : "-"
}

// Callback times show the prospect's time zone first, then local time.
export function callbackTime(value?: string, timeZone = "") {
  const local = dateTime(value)
  if (!timeZone || local === "-") return local
  try { const there = dateTime(value, timeZone); return there === local ? there : `${there} / ${local} local` } catch { return local }
}

export function duration(seconds?: number) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0))
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`
}

export function personLabel(item: People) {
  const dm = item.decisionMakerName || item.decisionMakerRole ? { name: item.decisionMakerName, role: item.decisionMakerRole } : item.decisionMakers?.find((row) => row.name || row.role)
  return dm ? [dm.name, dm.role].filter(Boolean).join(" / ") : "-"
}

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`
