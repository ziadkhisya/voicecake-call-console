import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react"
import { useQuery } from "@tanstack/react-query"
import type { ColumnDef } from "@tanstack/react-table"
import { Dialog } from "@base-ui/react/dialog"
import { X } from "lucide-react"

import { confirmAction } from "@/components/product/confirm-action"
import { DataTable, DetailPanel, FilterBar, StatusBadge } from "@/components/product/data-patterns"
import { apiRequest } from "@/lib/api"
import { importLeadFileToCloud } from "@/lib/lead-import"

type Phone = { dial?: string; value?: string; type?: string; label?: string; primary?: boolean; provided?: boolean }
type Field = { label: string; value?: string }
type History = {
  attemptNumber?: number
  outcome?: string
  outcomeLabel?: string
  createdAt?: string
  durationSec?: number
  notes?: string
  callbackAt?: string
  callbackTimezone?: string
  meetingAt?: string
  recordingId?: string
}
type Annotation = { tags?: string[]; priority?: string; nextAction?: string; notes?: string }
type Lead = {
  id: string
  sheetName?: string
  rowNumber?: number
  businessName?: string
  decisionMakerName?: string
  decisionMakerRole?: string
  decisionMakers?: { name?: string; role?: string }[]
  hasDecisionMakerName?: boolean
  category?: string
  address?: string
  city?: string
  region?: string
  country?: string
  phone?: string
  phoneDial?: string
  phoneNumbers?: Phone[]
  phoneSlots?: Phone[]
  website?: string
  googleMapsUrl?: string
  googleRating?: string
  yelpRating?: string
  ratingNumber?: number
  reviewCount?: number
  note?: string
  statusNotes?: string
  tags?: string[]
  attempts?: number
  callable?: boolean
  terminal?: boolean
  hasImportedNote?: boolean
  callbackAt?: string
  callbackTimezone?: string
  lastCalledAt?: string
  lastOutcome?: string
  lastOutcomeLabel?: string
  nextAction?: { key?: string; label?: string; tone?: string }
  priority?: { score?: number; label?: string; manual?: string }
  annotation?: Annotation
  manualNotes?: string
  history?: History[]
  profileFields?: Field[]
  rawFields?: Field[]
}
type Sheet = { name: string; leadCount: number; leads?: Lead[] }
type Dashboard = {
  sheets?: Sheet[]
  outcomes?: Record<string, string>
  leadFile?: string
  summary?: { totalLeads?: number; attemptedLeads?: number }
  workbookError?: string
}
type DetailResponse = { lead?: Lead; outcomes?: Record<string, string> }

type Filters = {
  search: string
  status: string
  nextAction: string
  decisionMakerOnly: boolean
  outcome: string
  country: string
  region: string
  city: string
  minRating: string
  minReviews: string
  noWebsite: boolean
  phoneType: string
}

const blankFilters: Filters = {
  search: "", status: "", nextAction: "", decisionMakerOnly: false, outcome: "", country: "", region: "", city: "",
  minRating: "", minReviews: "", noWebsite: false, phoneType: "",
}

const savedViews = [
  { id: "fresh_callable", label: "Fresh callable leads", filters: { status: "fresh", nextAction: "call_now" }, sort: "priority" },
  { id: "callbacks", label: "Callbacks due", filters: { status: "callbacks", nextAction: "callback" }, sort: "callback_due" },
  { id: "retry", label: "No answer retry", filters: { nextAction: "retry" }, sort: "attempts" },
  { id: "dm_followup", label: "DM reached follow-up", filters: { nextAction: "dm_followup" }, sort: "last_called" },
  { id: "proof", label: "Resonated, send proof", filters: { nextAction: "send_proof" }, sort: "last_called" },
  { id: "high_rating_no_website", label: "High rating, no website", filters: { minRating: "4.5", noWebsite: true }, sort: "priority" },
  { id: "mobile_numbers", label: "Mobile numbers only", filters: { phoneType: "Mobile" }, sort: "priority" },
] as const

function parseDate(value?: string) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function formatDateTime(value?: string) {
  const date = parseDate(value)
  return date ? new Intl.DateTimeFormat(undefined, { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date) : "-"
}

function callbackDisplay(value?: string, timeZone = "") {
  const date = parseDate(value)
  if (!date) return "-"
  const local = formatDateTime(value)
  if (!timeZone) return local
  try {
    const prospect = new Intl.DateTimeFormat(undefined, { timeZone, month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZoneName: "short" }).format(date)
    return prospect === local ? prospect : `${prospect} / ${local} local`
  } catch {
    return local
  }
}

function formatDuration(value?: number) {
  const seconds = Number(value) || 0
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}

function decisionMakerLabel(lead: Lead) {
  const named = lead.decisionMakerName || lead.decisionMakers?.find((item) => item.name)?.name
  const role = lead.decisionMakerRole || lead.decisionMakers?.find((item) => item.name)?.role
  return [named, role].filter(Boolean).join(" · ") || "-"
}

function primaryDial(lead?: Lead | null) {
  return lead?.phoneNumbers?.find((phone) => phone.dial)?.dial || lead?.phoneDial || ""
}

function consoleUrl(lead: Lead, phone = "", autoCall = false) {
  const params = new URLSearchParams({ leadId: lead.id })
  if (phone) params.set("phone", phone)
  if (autoCall) params.set("autocall", "1")
  return `/?${params}`
}

function leadOutcome(lead: Lead, outcomes: Record<string, string>) {
  return lead.lastOutcomeLabel || outcomes[lead.lastOutcome || ""] || lead.lastOutcome || "New"
}

function nextAction(lead: Lead) {
  return lead.nextAction?.label || "Review lead"
}

function isFresh(lead: Lead) {
  return (Number(lead.attempts) || 0) === 0 && !lead.hasImportedNote
}

function isAttempted(lead: Lead) {
  return (Number(lead.attempts) || 0) > 0 || Boolean(lead.hasImportedNote)
}

function hasDecisionMaker(lead: Lead) {
  return Boolean(lead.hasDecisionMakerName || lead.decisionMakerName?.trim() || lead.decisionMakers?.some((item) => item.name?.trim()))
}

function matchesStatus(lead: Lead, status: string) {
  if (!status) return true
  if (status === "callable") return Boolean(lead.callable)
  if (status === "no_phone") return !lead.callable
  if (status === "fresh") return isFresh(lead)
  if (status === "attempted") return isAttempted(lead)
  if (status === "callbacks") return lead.lastOutcome === "callback" || Boolean(lead.callbackAt)
  if (status === "booked") return lead.lastOutcome === "booked"
  if (status === "terminal") return Boolean(lead.terminal)
  return true
}

function searchHaystack(lead: Lead) {
  return [lead.businessName, lead.decisionMakerName, lead.decisionMakerRole,
    ...(lead.decisionMakers || []).map((item) => `${item.name || ""} ${item.role || ""}`), lead.category, lead.address, lead.city,
    lead.region, lead.country, lead.phone, lead.website, lead.googleMapsUrl, lead.note, lead.statusNotes,
    ...(lead.phoneNumbers || []).map((phone) => `${phone.value || ""} ${phone.type || ""}`), ...(lead.tags || []), nextAction(lead), lead.priority?.label,
  ].join(" ").toLowerCase()
}

function rate(part: number, total: number) {
  if (!total) return "0% visible"
  const percent = (part / total) * 100
  return `${percent >= 10 ? Math.round(percent) : percent.toFixed(1)}% visible`
}

function unique(values: (string | undefined)[]) {
  return [...new Set(values.filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b))
}

export function LeadsPage() {
  const dashboard = useQuery({ queryKey: ["leads-dashboard"], queryFn: () => apiRequest<Dashboard>("/api/leads-dashboard") })
  const config = useQuery({ queryKey: ["config"], queryFn: () => apiRequest<{ leadImportMode?: string }>("/api/config"), staleTime: Infinity })
  const cloudImport = config.data?.leadImportMode === "rows"
  const idleImportStatus = cloudImport ? "Each sheet in the file becomes its own lead list." : "The current master workbook will be backed up before import."
  const sheets = useMemo(() => dashboard.data?.sheets || [], [dashboard.data?.sheets])
  const outcomes = useMemo(() => dashboard.data?.outcomes || {}, [dashboard.data?.outcomes])
  const allLeads = useMemo(() => sheets.flatMap((sheet) => sheet.leads || []), [sheets])
  const [sheetName, setSheetName] = useState("")
  const [savedView, setSavedView] = useState("")
  const [filters, setFilters] = useState(blankFilters)
  const [sort, setSort] = useState("row")
  const [selectedId, setSelectedId] = useState("")
  const [selectedBulk, setSelectedBulk] = useState<Set<string>>(new Set())
  const [status, setStatus] = useState("")
  const [annotation, setAnnotation] = useState({ tags: "", priority: "", nextAction: "", notes: "" })
  const [saving, setSaving] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [importName, setImportName] = useState("")
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importStatus, setImportStatus] = useState("")
  const [importTone, setImportTone] = useState("")
  const [importing, setImporting] = useState(false)
  const initialQueryApplied = useRef(false)

  const sheetLeads = useMemo(() => sheetName ? sheets.find((sheet) => sheet.name === sheetName)?.leads || [] : allLeads, [allLeads, sheetName, sheets])
  const filteredLeads = useMemo(() => {
    const rows = sheetLeads.filter((lead) => {
      const term = filters.search.trim().toLowerCase()
      if (term && !searchHaystack(lead).includes(term)) return false
      if (!matchesStatus(lead, filters.status)) return false
      if (filters.decisionMakerOnly && !hasDecisionMaker(lead)) return false
      if (filters.nextAction && lead.nextAction?.key !== filters.nextAction) return false
      if (filters.outcome && lead.lastOutcome !== filters.outcome) return false
      if (filters.country && lead.country !== filters.country) return false
      if (filters.region && lead.region !== filters.region) return false
      if (filters.city && lead.city !== filters.city) return false
      if (filters.minRating && !(Number(lead.ratingNumber) >= Number(filters.minRating))) return false
      if (filters.minReviews && !(Number(lead.reviewCount) >= Number(filters.minReviews))) return false
      if (filters.noWebsite && lead.website) return false
      if (filters.phoneType && !lead.phoneNumbers?.some((phone) => phone.type === filters.phoneType)) return false
      return true
    })
    return rows.sort((a, b) => {
      if (sort === "business") return String(a.businessName || "").localeCompare(String(b.businessName || ""))
      if (sort === "city") return String(a.city || "").localeCompare(String(b.city || "")) || Number(a.rowNumber || 0) - Number(b.rowNumber || 0)
      if (sort === "priority") return Number(b.priority?.score || 0) - Number(a.priority?.score || 0)
      if (sort === "attempts") return Number(b.attempts || 0) - Number(a.attempts || 0)
      if (sort === "rating") return Number(b.ratingNumber ?? -1) - Number(a.ratingNumber ?? -1)
      if (sort === "reviews") return Number(b.reviewCount ?? -1) - Number(a.reviewCount ?? -1)
      if (sort === "last_called") return Number(parseDate(b.lastCalledAt)?.getTime() || 0) - Number(parseDate(a.lastCalledAt)?.getTime() || 0)
      return String(a.sheetName || "").localeCompare(String(b.sheetName || "")) || Number(a.rowNumber || 0) - Number(b.rowNumber || 0)
    })
  }, [filters, sheetLeads, sort])

  useEffect(() => {
    if (!dashboard.data || initialQueryApplied.current) return
    initialQueryApplied.current = true
    const leadId = new URLSearchParams(window.location.search).get("leadId") || ""
    if (leadId) {
      const querySheet = leadId.includes("::") ? leadId.split("::")[0] : ""
      if (sheets.some((sheet) => sheet.name === querySheet)) setSheetName(querySheet)
      setSelectedId(leadId)
    }
  }, [dashboard.data, sheets])

  useEffect(() => {
    if (selectedId && filteredLeads.some((lead) => lead.id === selectedId)) return
    setSelectedId(filteredLeads[0]?.id || "")
  }, [filteredLeads, selectedId])

  const detail = useQuery({
    queryKey: ["lead-detail", selectedId],
    queryFn: () => apiRequest<DetailResponse>(`/api/lead-detail?leadId=${encodeURIComponent(selectedId)}`),
    enabled: Boolean(selectedId),
  })
  const baseLead = allLeads.find((lead) => lead.id === selectedId)
  const selectedLead = useMemo(() => baseLead ? { ...baseLead, ...(detail.data?.lead || {}) } : null, [baseLead, detail.data?.lead])
  const resolvedOutcomes = useMemo(() => ({ ...outcomes, ...(detail.data?.outcomes || {}) }), [detail.data?.outcomes, outcomes])

  useEffect(() => {
    if (!selectedLead) {
      setAnnotation({ tags: "", priority: "", nextAction: "", notes: "" })
      return
    }
    setAnnotation({
      tags: (selectedLead.tags || []).join(", "),
      priority: selectedLead.annotation?.priority || selectedLead.priority?.manual || "",
      nextAction: selectedLead.annotation?.nextAction || "",
      notes: selectedLead.manualNotes || selectedLead.annotation?.notes || "",
    })
  }, [selectedLead])

  const optionOutcomes = useMemo(() => {
    const items = new Map<string, string>()
    allLeads.forEach((lead) => { if (lead.lastOutcome) items.set(lead.lastOutcome, leadOutcome(lead, outcomes)) })
    return [...items].sort((a, b) => a[1].localeCompare(b[1]))
  }, [allLeads, outcomes])
  const optionActions = useMemo(() => {
    const items = new Map<string, string>()
    allLeads.forEach((lead) => { if (lead.nextAction?.key) items.set(lead.nextAction.key, nextAction(lead)) })
    return [...items].sort((a, b) => a[1].localeCompare(b[1]))
  }, [allLeads])
  const countries = unique(sheetLeads.map((lead) => lead.country))
  const regions = unique(sheetLeads.map((lead) => lead.region))
  const cities = unique(sheetLeads.map((lead) => lead.city))

  function setFilter<K extends keyof Filters>(key: K, value: Filters[K]) {
    setSavedView("")
    setFilters((current) => ({ ...current, [key]: value }))
  }

  function selectSavedView(value: string) {
    setSavedView(value)
    const view = savedViews.find((item) => item.id === value)
    if (!view) return
    setFilters({ ...blankFilters, ...view.filters })
    setSort(view.sort)
    setSelectedId("")
  }

  function openConsole(lead: Lead | null, autoCall = false, phone = "") {
    if (!lead) return
    window.location.href = consoleUrl(lead, phone || primaryDial(lead), autoCall)
  }

  function toggleBulk(id: string) {
    setSelectedBulk((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function saveAnnotation() {
    if (!selectedLead) return
    setSaving(true)
    setStatus("")
    try {
      await apiRequest("/api/lead-annotation", {
        method: "POST",
        body: JSON.stringify({
          leadId: selectedLead.id,
          tags: annotation.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
          priority: annotation.priority,
          nextAction: annotation.nextAction,
          notes: annotation.notes.trim(),
        }),
      })
      await Promise.all([dashboard.refetch(), detail.refetch()])
      setStatus("Lead CRM fields saved.")
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to save CRM fields.")
    } finally {
      setSaving(false)
    }
  }

  async function bulkMarkDnc() {
    const selected = allLeads.filter((lead) => selectedBulk.has(lead.id))
    if (!selected.length || !confirmAction(`Mark ${selected.length} selected lead${selected.length === 1 ? "" : "s"} as DNC?`)) return
    setStatus("Saving bulk DNC updates.")
    try {
      for (const lead of selected) {
        await apiRequest("/api/logs", { method: "POST", body: JSON.stringify({
          leadId: lead.id, sheetName: lead.sheetName, rowNumber: lead.rowNumber, businessName: lead.businessName,
          decisionMakerName: lead.decisionMakerName || "", decisionMakerRole: lead.decisionMakerRole || "", decisionMakers: lead.decisionMakers || [],
          category: lead.category, address: lead.address, phone: primaryDial(lead) || lead.phone, website: lead.website,
          googleRating: lead.googleRating, googleMapsUrl: lead.googleMapsUrl, outcome: "dnc", notes: "Bulk marked DNC from Leads CRM.", durationSec: 0,
        }) })
      }
      setSelectedBulk(new Set())
      await dashboard.refetch()
      setStatus("Bulk DNC update saved.")
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to save bulk DNC update.")
    }
  }

  async function deleteList() {
    const sheet = sheets.find((item) => item.name === sheetName)
    if (!sheet || !confirmAction(`Delete lead list "${sheetName}" (${sheet.leadCount} lead${sheet.leadCount === 1 ? "" : "s"})?\n\n${cloudImport ? "" : "A workbook backup will be created first. "}Console call status, notes, CRM annotations, campaign membership, reviews, and transcription jobs for this list will also be cleared so a corrected import starts clean. Recording audio files are not deleted.`)) return
    setStatus(cloudImport ? `Deleting ${sheetName}.` : `Deleting ${sheetName} and backing up the workbook.`)
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 60000)
    try {
      const response = await apiRequest<{ deletedSheet?: string }>("/api/delete-lead-list", { method: "POST", body: JSON.stringify({ sheetName, deleteHistory: true }), signal: controller.signal })
      setSheetName("")
      setSelectedId("")
      setSelectedBulk(new Set())
      await dashboard.refetch()
      setStatus(`Deleted ${response.deletedSheet || sheetName}.${cloudImport ? "" : " Workbook backup created."}`)
    } catch (error) {
      setStatus(error instanceof DOMException && error.name === "AbortError" ? "Delete timed out. Restart VoiceCake and try again." : error instanceof Error ? error.message : "Unable to delete list.")
    } finally {
      window.clearTimeout(timeout)
    }
  }

  async function importLeads() {
    if (!importFile) {
      setImportStatus("Choose a spreadsheet before importing.")
      setImportTone("error")
      return
    }
    setImporting(true)
    setImportTone("loading")
    setImportStatus(cloudImport ? "Reading the spreadsheet…" : "Importing lead list and backing up the current workbook.")
    try {
      let response: { importedSheets?: { sheetName?: string; leadRows?: number }[] }
      if (cloudImport) {
        response = await importLeadFileToCloud(importFile, importName, setImportStatus)
      } else {
        const form = new FormData()
        form.append("file", importFile)
        form.append("listName", importName.trim())
        response = await apiRequest("/api/import-leads", { method: "POST", body: form })
      }
      const imported = response.importedSheets || []
      const names = imported.map((sheet) => sheet.sheetName).filter(Boolean) as string[]
      const count = imported.reduce((sum, sheet) => sum + Number(sheet.leadRows || 0), 0)
      const summary = names.length ? `Imported ${count} lead row${count === 1 ? "" : "s"} into ${names.join(", ")}.` : "Import completed."
      setImportStatus(summary)
      setImportTone("success")
      await dashboard.refetch()
      setSheetName(names[0] || "")
      setStatus(summary)
      window.setTimeout(() => {
        setImportOpen(false)
        setImportName("")
        setImportFile(null)
        setImportStatus("")
        setImportTone("")
      }, 650)
    } catch (error) {
      setImportStatus(error instanceof Error ? error.message : "Unable to import lead list.")
      setImportTone("error")
    } finally {
      setImporting(false)
    }
  }

  const columns = useMemo<ColumnDef<Lead>[]>(() => [
    { id: "select", header: "Select", cell: ({ row }) => <label className="lead-select-cell" onClick={(event) => event.stopPropagation()}><input type="checkbox" checked={selectedBulk.has(row.original.id)} onChange={() => toggleBulk(row.original.id)} aria-label={`Select ${row.original.businessName || "lead"}`} /></label> },
    { id: "business", header: "Business", cell: ({ row: { original: lead } }) => <div className="lead-business-cell"><strong>{lead.businessName || "Unnamed lead"}</strong><span>{[decisionMakerLabel(lead) !== "-" ? decisionMakerLabel(lead) : "", lead.category || "No category", `${lead.sheetName} row ${lead.rowNumber}`].filter(Boolean).join(" · ")}</span></div> },
    { id: "location", header: "Location", cell: ({ row: { original: lead } }) => <div className="lead-location-cell"><strong>{[lead.city, lead.region, lead.country].filter(Boolean).join(", ") || "-"}</strong><span>{lead.address || "No address"}</span></div> },
    { id: "phone", header: "Phone", cell: ({ row: { original: lead } }) => lead.phoneNumbers?.length ? <div className="lead-phone-cell"><strong>{lead.phoneNumbers[0].value || lead.phoneNumbers[0].dial}</strong><span>{lead.phoneNumbers[0].type}{lead.phoneNumbers.length > 1 ? ` · +${lead.phoneNumbers.length - 1} more` : ""}</span></div> : <span className="muted-cell">No phone</span> },
    { id: "rating", header: "Rating", cell: ({ row: { original: lead } }) => <div className="lead-rating-cell"><strong>{lead.googleRating || lead.yelpRating || "-"}</strong><span>{lead.reviewCount == null ? "Reviews unknown" : `${lead.reviewCount} reviews`}</span></div> },
    { id: "attempts", header: "Attempts", cell: ({ row }) => <span className="mono-cell">{row.original.attempts || 0}</span> },
    { id: "next", header: "Next action", cell: ({ row: { original: lead } }) => <div className={`next-action-cell ${lead.nextAction?.tone || ""}`}><strong>{nextAction(lead)}</strong><span>{lead.priority?.label || "Priority"} · {lead.priority?.score || 0}</span></div> },
    { id: "outcome", header: "Last outcome", cell: ({ row }) => leadOutcome(row.original, resolvedOutcomes) },
    { id: "callback", header: "Callback", cell: ({ row }) => <span className="mono-cell">{callbackDisplay(row.original.callbackAt, row.original.callbackTimezone)}</span> },
    { id: "call", header: "Call", cell: ({ row }) => <button className="mini-recording-btn" type="button" disabled={!primaryDial(row.original)} onClick={(event) => { event.stopPropagation(); openConsole(row.original, true) }}>Call</button> },
  ], [resolvedOutcomes, selectedBulk])

  const counts = {
    total: filteredLeads.length,
    callable: filteredLeads.filter((lead) => lead.callable).length,
    fresh: filteredLeads.filter((lead) => (Number(lead.attempts) || 0) === 0).length,
    attempted: filteredLeads.filter((lead) => (Number(lead.attempts) || 0) > 0).length,
    callbacks: filteredLeads.filter((lead) => lead.lastOutcome === "callback" || lead.callbackAt).length,
    booked: filteredLeads.filter((lead) => lead.lastOutcome === "booked").length,
  }
  const loadingError = dashboard.error instanceof Error ? dashboard.error.message : ""
  const subtitle = status || dashboard.data?.workbookError || loadingError || (dashboard.isPending
    ? "Loading lead workbook"
    : `${dashboard.data?.summary?.totalLeads || allLeads.length} workbook leads · ${dashboard.data?.summary?.attemptedLeads || 0} attempted`)

  return (
    <div className="leads-shell">
      <header className="topbar">
        <div className="brand"><div><span className="brand-kicker">Campaign CRM</span><h1>Leads</h1><p aria-live="polite">{subtitle}</p></div></div>
        <div className="top-actions">
          <button className="secondary-btn" type="button" onClick={() => setImportOpen(true)}>Import List</button>
          <button className="danger-btn" type="button" disabled={!sheetName} onClick={deleteList}>Delete List</button>
          <button className="ghost-btn" type="button" onClick={() => window.open(`/api/export/leads.csv${sheetName ? `?sheet=${encodeURIComponent(sheetName)}` : ""}`, "_blank", "noopener,noreferrer")}>Export CSV</button>
          <button className="ghost-btn" type="button" onClick={() => window.open("/api/export/updated.xlsx", "_blank", "noopener,noreferrer")}>Export XLSX</button>
        </div>
      </header>

      <section className="leads-layout">
        <FilterBar>
          <label className="field"><span>Campaign</span><select value={sheetName} onChange={(event) => { setSheetName(event.target.value); setFilters((current) => ({ ...current, country: "", region: "", city: "" })); setSelectedId("") }}><option value="">All campaigns</option>{sheets.map((sheet) => <option key={sheet.name} value={sheet.name}>{sheet.name} ({sheet.leadCount})</option>)}</select></label>
          <label className="field"><span>Saved view</span><select value={savedView} onChange={(event) => selectSavedView(event.target.value)}><option value="">Custom filters</option>{savedViews.map((view) => <option key={view.id} value={view.id}>{view.label}</option>)}</select></label>
          <label className="field"><span>Search</span><input type="search" placeholder="Business, phone, city, website" autoComplete="off" value={filters.search} onChange={(event) => setFilter("search", event.target.value)} /></label>
          <label className="field"><span>Status</span><select value={filters.status} onChange={(event) => setFilter("status", event.target.value)}><option value="">All leads</option><option value="callable">Callable</option><option value="no_phone">No phone</option><option value="fresh">Fresh</option><option value="attempted">Attempted</option><option value="callbacks">Callbacks</option><option value="booked">Booked</option><option value="terminal">Closed</option></select></label>
          <label className="field"><span>Next action</span><select value={filters.nextAction} onChange={(event) => setFilter("nextAction", event.target.value)}><option value="">All next actions</option>{optionActions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="field checkbox-field"><input type="checkbox" checked={filters.decisionMakerOnly} onChange={(event) => setFilter("decisionMakerOnly", event.target.checked)} /><span>Only leads with decision maker name</span></label>
          <label className="field"><span>Last outcome</span><select value={filters.outcome} onChange={(event) => setFilter("outcome", event.target.value)}><option value="">All outcomes</option>{optionOutcomes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="field"><span>Country</span><select value={filters.country} onChange={(event) => setFilter("country", event.target.value)}><option value="">All countries</option>{countries.map((value) => <option key={value}>{value}</option>)}</select></label>
          <div className="date-grid"><label className="field"><span>Region</span><select value={filters.region} onChange={(event) => setFilter("region", event.target.value)}><option value="">All regions</option>{regions.map((value) => <option key={value}>{value}</option>)}</select></label><label className="field"><span>City</span><select value={filters.city} onChange={(event) => setFilter("city", event.target.value)}><option value="">All cities</option>{cities.map((value) => <option key={value}>{value}</option>)}</select></label></div>
          <div className="date-grid"><label className="field"><span>Min rating</span><input type="number" min="0" max="5" step="0.1" placeholder="0.0" value={filters.minRating} onChange={(event) => setFilter("minRating", event.target.value)} /></label><label className="field"><span>Min reviews</span><input type="number" min="0" step="1" placeholder="0" value={filters.minReviews} onChange={(event) => setFilter("minReviews", event.target.value)} /></label></div>
          <button className="secondary-btn" type="button" onClick={() => { setSavedView(""); setFilters(blankFilters); setSelectedId("") }}>Clear filters</button>
        </FilterBar>

        <section className="leads-main">
          <section className="leads-kpis">{[
            ["Visible leads", counts.total, sheetName || "All campaigns"], ["Callable", counts.callable, rate(counts.callable, counts.total)],
            ["Fresh", counts.fresh, rate(counts.fresh, counts.total)], ["Attempted", counts.attempted, rate(counts.attempted, counts.total)],
            ["Callbacks", counts.callbacks, rate(counts.callbacks, counts.total)], ["Booked", counts.booked, rate(counts.booked, counts.total)],
          ].map(([label, value, helper]) => <div className="stat-tile" key={label}><span>{label}</span><strong>{value}</strong><small>{helper}</small></div>)}</section>
          <div className="leads-toolbar"><div><strong>{sheetName || "All campaigns"}</strong><span>{filteredLeads.length} visible from {sheetLeads.length} lead{sheetLeads.length === 1 ? "" : "s"}</span></div><label className="field compact-field"><span>Sort</span><select value={sort} onChange={(event) => setSort(event.target.value)}><option value="row">Sheet order</option><option value="priority">Priority</option><option value="last_called">Last called</option><option value="callback_due">Callback due</option><option value="attempts">Attempts</option><option value="rating">Rating</option><option value="reviews">Reviews</option><option value="business">Business</option><option value="city">City</option></select></label></div>
          {selectedBulk.size ? <div className="bulk-action-bar"><span>{selectedBulk.size} selected</span><button className="secondary-btn" type="button" onClick={bulkMarkDnc}>Mark DNC</button><button className="ghost-btn" type="button" onClick={() => setSelectedBulk(new Set())}>Clear</button></div> : null}
          <div className="leads-table-wrap"><DataTable columns={columns} data={filteredLeads} emptyMessage={dashboard.isPending ? "Loading leads…" : "No leads match the current filters."} selectedId={selectedId} onRowClick={(lead) => setSelectedId(lead.id)} /></div>
        </section>

        <DetailPanel>
          <div className="history-head"><span>Selected lead</span><strong>{selectedLead?.businessName || "Select a lead"}</strong></div>
          <div className="inspector-tags">{selectedLead ? <><StatusBadge>{selectedLead.sheetName} row {selectedLead.rowNumber}</StatusBadge><StatusBadge>{decisionMakerLabel(selectedLead)}</StatusBadge><StatusBadge tone={selectedLead.callable ? "positive" : "negative"}>{selectedLead.callable ? "Callable" : "No phone"}</StatusBadge><StatusBadge>{selectedLead.city || selectedLead.country || "Location unknown"}</StatusBadge><StatusBadge>{selectedLead.ratingNumber ? `Rating ${selectedLead.ratingNumber}` : "No rating"}</StatusBadge></> : <StatusBadge>No selection</StatusBadge>}</div>
          <dl className="history-meta inspector-meta"><div><dt>Attempts</dt><dd>{selectedLead?.attempts || 0}</dd></div><div><dt>Last outcome</dt><dd>{selectedLead ? leadOutcome(selectedLead, resolvedOutcomes) : "-"}</dd></div><div><dt>Callable</dt><dd>{selectedLead ? selectedLead.callable ? "Yes" : "No" : "-"}</dd></div></dl>
          <div className="inspector-actions"><button className="primary-btn" type="button" disabled={!primaryDial(selectedLead)} onClick={() => openConsole(selectedLead, true)}>Call in Console</button><button className="secondary-btn" type="button" disabled={!selectedLead} onClick={() => openConsole(selectedLead)}>Open Console</button><a className={`ghost-link${selectedLead?.website ? "" : " disabled-link"}`} href={selectedLead?.website || "#"} target="_blank" rel="noreferrer" aria-disabled={!selectedLead?.website}>Website</a><a className={`ghost-link${selectedLead?.googleMapsUrl ? "" : " disabled-link"}`} href={selectedLead?.googleMapsUrl || "#"} target="_blank" rel="noreferrer" aria-disabled={!selectedLead?.googleMapsUrl}>Maps</a></div>
          <section className="inspector-block"><div className="inspector-block-head"><span>CRM controls</span></div><div className="annotation-grid"><label className="field"><span>Tags</span><input type="text" placeholder="good fit, needs proof" disabled={!selectedLead} value={annotation.tags} onChange={(event) => setAnnotation((current) => ({ ...current, tags: event.target.value }))} /></label><div className="date-grid"><label className="field"><span>Priority</span><select disabled={!selectedLead} value={annotation.priority} onChange={(event) => setAnnotation((current) => ({ ...current, priority: event.target.value }))}><option value="">Auto</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></label><label className="field"><span>Next action</span><select disabled={!selectedLead} value={annotation.nextAction} onChange={(event) => setAnnotation((current) => ({ ...current, nextAction: event.target.value }))}><option value="">Auto</option><option>Call now</option><option>Callback</option><option>Send proof</option><option>Retry</option><option>Review lead</option></select></label></div><label className="field"><span>CRM notes</span><textarea rows={3} placeholder="Internal lead context" disabled={!selectedLead} value={annotation.notes} onChange={(event) => setAnnotation((current) => ({ ...current, notes: event.target.value }))} /></label><button className="secondary-btn" type="button" disabled={!selectedLead || saving} onClick={saveAnnotation}>{saving ? "Saving…" : "Save CRM fields"}</button></div></section>
          <section className="inspector-block"><div className="inspector-block-head"><span>Phone numbers</span></div><div className="phone-stack">{selectedLead ? ((selectedLead.phoneSlots?.length ? selectedLead.phoneSlots : selectedLead.phoneNumbers) || []).map((phone, index) => <div className={`phone-item${phone.provided === false ? " empty" : ""}`} key={`${phone.label || phone.type}-${index}`}><div><strong>{phone.label || phone.type || "Phone"}</strong><span>{phone.primary ? phone.type || "Primary" : phone.type || "Expected"}</span></div>{phone.dial ? <><a href={`tel:${phone.dial}`}>{phone.value || phone.dial}</a><div className="phone-actions"><button className="mini-recording-btn" type="button" onClick={() => openConsole(selectedLead, true, phone.dial)}>Call</button><button className="mini-recording-btn" type="button" onClick={() => openConsole(selectedLead, false, phone.dial)}>Console</button></div></> : <p>Not provided</p>}</div>) : null}{selectedLead && detail.isPending ? <div className="history-empty">Loading phone labels.</div> : null}</div></section>
          <section className="inspector-block"><div className="inspector-block-head"><span>Attempt history</span></div><div className="history-list lead-crm-history">{detail.isPending && selectedLead ? <div className="history-empty">Loading attempt history.</div> : null}{selectedLead && !detail.isPending && !(selectedLead.history || []).length ? <div className="history-empty">No attempts have been logged for this lead yet.</div> : null}{[...(selectedLead?.history || [])].reverse().map((item, index) => <article className="history-item" key={`${item.createdAt}-${index}`}><strong>Attempt {item.attemptNumber} · {item.outcomeLabel || resolvedOutcomes[item.outcome || ""] || item.outcome || "-"}</strong><span>{formatDateTime(item.createdAt)} · {formatDuration(item.durationSec)}</span><p>{item.notes || "No notes."}</p>{item.callbackAt || item.meetingAt ? <div className="mini-history-followup">{[item.callbackAt ? `Callback: ${callbackDisplay(item.callbackAt, item.callbackTimezone)}` : "", item.meetingAt ? `Meeting: ${formatDateTime(item.meetingAt)}` : ""].filter(Boolean).join(" · ")}</div> : null}{item.recordingId ? <button className="mini-recording-btn" type="button" onClick={() => window.open(`/api/recording-audio?recordingId=${encodeURIComponent(item.recordingId || "")}`, "_blank", "noopener")}>Open recording</button> : null}</article>)}</div></section>
          <section className="inspector-block"><div className="inspector-block-head"><span>Lead profile fields</span></div><div className="raw-field-list">{detail.isPending && selectedLead ? <div className="history-empty">Loading lead profile labels.</div> : null}{selectedLead && !detail.isPending && ![...(selectedLead.profileFields || []), ...(selectedLead.rawFields || [])].length ? <div className="history-empty">No lead fields found for this row.</div> : null}{(selectedLead?.profileFields || []).map((field, index) => <div className={`raw-field-row${field.value ? "" : " empty"}`} key={`${field.label}-${index}`}><span>{field.label}</span><strong>{field.value || "-"}</strong></div>)}{selectedLead?.rawFields?.length ? <div className="field-divider">Additional workbook fields</div> : null}{(selectedLead?.rawFields || []).map((field, index) => <div className="raw-field-row" key={`${field.label}-${index}`}><span>{field.label}</span><strong>{field.value}</strong></div>)}</div></section>
        </DetailPanel>
      </section>

      <Dialog.Root open={importOpen} onOpenChange={setImportOpen}><Dialog.Portal><Dialog.Backdrop className="vc-dialog-overlay" /><Dialog.Popup className="lead-import-panel" aria-describedby="leadImportDescription"><header className="lead-import-head"><div><span>Lead source</span><Dialog.Title>Import list</Dialog.Title><Dialog.Description id="leadImportDescription">{cloudImport ? "Add a CSV or Excel workbook. Each visible sheet becomes a new lead list." : "Add a CSV or Excel workbook as new sheet(s) in the master lead file."}</Dialog.Description></div><Dialog.Close className="ghost-btn" type="button" aria-label="Close import"><X /></Dialog.Close></header><div className="lead-import-body"><label className="field"><span>List name</span><input type="text" placeholder="UK HVAC - London" autoComplete="off" value={importName} onChange={(event) => setImportName(event.target.value)} /></label><label className="lead-import-dropzone"><strong>{importFile?.name || "Choose spreadsheet"}</strong><span>.xlsx, .xlsm, or .csv up to 30 MB</span><input type="file" accept=".xlsx,.xlsm,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={(event: ChangeEvent<HTMLInputElement>) => { const file = event.target.files?.[0] || null; setImportFile(file); setImportStatus(file ? `${file.name} is ready to import.` : ""); setImportTone("") }} /></label><p className="lead-import-status" data-tone={importTone}>{importStatus || idleImportStatus}</p></div><footer className="lead-import-actions"><Dialog.Close className="ghost-btn" type="button">Cancel</Dialog.Close><button className="primary-btn" type="button" disabled={importing} onClick={importLeads}>{importing ? "Importing…" : "Import List"}</button></footer></Dialog.Popup></Dialog.Portal></Dialog.Root>
    </div>
  )
}
