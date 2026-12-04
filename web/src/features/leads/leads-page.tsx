import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react"
import { useQuery } from "@tanstack/react-query"
import type { ColumnDef } from "@tanstack/react-table"
import { Download, ExternalLink, MapPin, Phone as PhoneIcon, Play, Trash2, Upload } from "lucide-react"

import { confirmAction } from "@/components/product/confirm-action"
import { DataTable, StackCell } from "@/components/product/data-patterns"
import { CheckField, Eyebrow, FactGrid, FilterPanel, LabeledField, Page, PageHeader, Panel, PanelSection, Pill, StatGrid, StatTile, outcomeTone } from "@/components/product/page"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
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
  summary?: { totalLeads?: number; attemptedLeads?: number }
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

const NEXT_ACTION_TONE: Record<string, string> = { positive: "text-success-foreground", negative: "text-destructive-foreground", warm: "text-warning-foreground", urgent: "text-warning-foreground" }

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
  const idleImportStatus = "Each sheet in the file becomes its own lead list."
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
    if (!sheet || !confirmAction(`Delete lead list "${sheetName}" (${sheet.leadCount} lead${sheet.leadCount === 1 ? "" : "s"})?\n\nConsole call status, notes, CRM annotations, campaign membership, reviews, and transcription jobs for this list will also be cleared so a corrected import starts clean. Recording audio files are not deleted.`)) return
    setStatus(`Deleting ${sheetName}.`)
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 60000)
    try {
      const response = await apiRequest<{ deletedSheet?: string }>("/api/delete-lead-list", { method: "POST", body: JSON.stringify({ sheetName, deleteHistory: true }), signal: controller.signal })
      setSheetName("")
      setSelectedId("")
      setSelectedBulk(new Set())
      await dashboard.refetch()
      setStatus(`Deleted ${response.deletedSheet || sheetName}.`)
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
    setImportStatus("Reading the spreadsheet…")
    try {
      const response = await importLeadFileToCloud(importFile, importName, setImportStatus)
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
    { id: "select", header: "Select", cell: ({ row }) => <label className="flex size-6 cursor-pointer items-center justify-center" onClick={(event) => event.stopPropagation()}><input type="checkbox" className="size-4 cursor-pointer" checked={selectedBulk.has(row.original.id)} onChange={() => toggleBulk(row.original.id)} aria-label={`Select ${row.original.businessName || "lead"}`} /></label> },
    { id: "business", header: "Business", cell: ({ row: { original: lead } }) => <div className="min-w-56"><StackCell primary={lead.businessName || "Unnamed lead"} secondary={[decisionMakerLabel(lead) !== "-" ? decisionMakerLabel(lead) : "", lead.category || "No category", `${lead.sheetName} row ${lead.rowNumber}`].filter(Boolean).join(" · ")} /></div> },
    { id: "location", header: "Location", cell: ({ row: { original: lead } }) => <div className="min-w-40"><StackCell primary={[lead.city, lead.region, lead.country].filter(Boolean).join(", ") || "-"} secondary={lead.address || "No address"} /></div> },
    { id: "phone", header: "Phone", cell: ({ row: { original: lead } }) => lead.phoneNumbers?.length ? <div className="whitespace-nowrap"><StackCell mono primary={lead.phoneNumbers[0].value || lead.phoneNumbers[0].dial} secondary={`${lead.phoneNumbers[0].type || ""}${lead.phoneNumbers.length > 1 ? ` · +${lead.phoneNumbers.length - 1} more` : ""}`} /></div> : <span className="text-muted-foreground">No phone</span> },
    { id: "rating", header: "Rating", cell: ({ row: { original: lead } }) => <div className="whitespace-nowrap"><StackCell mono primary={lead.googleRating || lead.yelpRating || "-"} secondary={lead.reviewCount == null ? "Reviews unknown" : `${lead.reviewCount} reviews`} /></div> },
    { id: "attempts", header: "Attempts", cell: ({ row }) => <span className="font-mono text-xs tabular-nums">{row.original.attempts || 0}</span> },
    { id: "next", header: "Next action", cell: ({ row: { original: lead } }) => <div className="whitespace-nowrap"><strong className={cn("block text-[13px] font-semibold", NEXT_ACTION_TONE[lead.nextAction?.tone || ""])}>{nextAction(lead)}</strong><span className="mt-0.5 block font-mono text-[11px] text-muted-foreground">{lead.priority?.label || "Priority"} · {lead.priority?.score || 0}</span></div> },
    { id: "outcome", header: "Last outcome", cell: ({ row }) => <Pill tone={outcomeTone(row.original.lastOutcome)}>{leadOutcome(row.original, resolvedOutcomes)}</Pill> },
    { id: "callback", header: "Callback", cell: ({ row }) => <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">{callbackDisplay(row.original.callbackAt, row.original.callbackTimezone)}</span> },
    { id: "call", header: "Call", cell: ({ row }) => <Button size="xs" variant="outline" disabled={!primaryDial(row.original)} onClick={(event) => { event.stopPropagation(); openConsole(row.original, true) }}><PhoneIcon aria-hidden="true" />Call</Button> },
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
  const subtitle = status || loadingError || (dashboard.isPending
    ? "Loading leads"
    : `${dashboard.data?.summary?.totalLeads || allLeads.length} leads · ${dashboard.data?.summary?.attemptedLeads || 0} attempted`)


  const phones = selectedLead ? ((selectedLead.phoneSlots?.length ? selectedLead.phoneSlots : selectedLead.phoneNumbers) || []) : []
  const profileFields = selectedLead?.profileFields || []
  const rawFields = selectedLead?.rawFields || []

  return (
    <Page>
      <PageHeader
        kicker="Campaign CRM"
        title="Leads"
        status={subtitle}
        actions={<>
          <Button variant="outline" onClick={() => setImportOpen(true)}><Upload aria-hidden="true" />Import List</Button>
          <Button variant="destructive-outline" disabled={!sheetName} onClick={deleteList}><Trash2 aria-hidden="true" />Delete List</Button>
          <Button variant="outline" onClick={() => window.open(`/api/export/leads.csv${sheetName ? `?sheet=${encodeURIComponent(sheetName)}` : ""}`, "_blank", "noopener,noreferrer")}><Download aria-hidden="true" />Export CSV</Button>
          <Button variant="outline" onClick={() => window.open("/api/export/updated.xlsx", "_blank", "noopener,noreferrer")}><Download aria-hidden="true" />Export XLSX</Button>
        </>}
      />

      <FilterPanel>
        <LabeledField label="Campaign"><NativeSelect value={sheetName} onChange={(event) => { setSheetName(event.target.value); setFilters((current) => ({ ...current, country: "", region: "", city: "" })); setSelectedId("") }}><option value="">All campaigns</option>{sheets.map((sheet) => <option key={sheet.name} value={sheet.name}>{sheet.name} ({sheet.leadCount})</option>)}</NativeSelect></LabeledField>
        <LabeledField label="Saved view"><NativeSelect value={savedView} onChange={(event) => selectSavedView(event.target.value)}><option value="">Custom filters</option>{savedViews.map((view) => <option key={view.id} value={view.id}>{view.label}</option>)}</NativeSelect></LabeledField>
        <LabeledField label="Search" className="col-span-2"><Input type="search" placeholder="Business, phone, city, website" autoComplete="off" value={filters.search} onChange={(event) => setFilter("search", event.target.value)} /></LabeledField>
        <LabeledField label="Status"><NativeSelect value={filters.status} onChange={(event) => setFilter("status", event.target.value)}><option value="">All leads</option><option value="callable">Callable</option><option value="no_phone">No phone</option><option value="fresh">Fresh</option><option value="attempted">Attempted</option><option value="callbacks">Callbacks</option><option value="booked">Booked</option><option value="terminal">Closed</option></NativeSelect></LabeledField>
        <LabeledField label="Next action"><NativeSelect value={filters.nextAction} onChange={(event) => setFilter("nextAction", event.target.value)}><option value="">All next actions</option>{optionActions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeSelect></LabeledField>
        <LabeledField label="Last outcome"><NativeSelect value={filters.outcome} onChange={(event) => setFilter("outcome", event.target.value)}><option value="">All outcomes</option>{optionOutcomes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeSelect></LabeledField>
        <LabeledField label="Country"><NativeSelect value={filters.country} onChange={(event) => setFilter("country", event.target.value)}><option value="">All countries</option>{countries.map((value) => <option key={value}>{value}</option>)}</NativeSelect></LabeledField>
        <LabeledField label="Region"><NativeSelect value={filters.region} onChange={(event) => setFilter("region", event.target.value)}><option value="">All regions</option>{regions.map((value) => <option key={value}>{value}</option>)}</NativeSelect></LabeledField>
        <LabeledField label="City"><NativeSelect value={filters.city} onChange={(event) => setFilter("city", event.target.value)}><option value="">All cities</option>{cities.map((value) => <option key={value}>{value}</option>)}</NativeSelect></LabeledField>
        <LabeledField label="Min rating"><Input type="number" min="0" max="5" step="0.1" placeholder="0.0" value={filters.minRating} onChange={(event) => setFilter("minRating", event.target.value)} /></LabeledField>
        <LabeledField label="Min reviews"><Input type="number" min="0" step="1" placeholder="0" value={filters.minReviews} onChange={(event) => setFilter("minReviews", event.target.value)} /></LabeledField>
        <CheckField className="col-span-2" checked={filters.decisionMakerOnly} onChange={(event) => setFilter("decisionMakerOnly", event.target.checked)}>Only leads with decision maker name</CheckField>
        <Button variant="outline" onClick={() => { setSavedView(""); setFilters(blankFilters); setSelectedId("") }}>Clear filters</Button>
      </FilterPanel>

      <StatGrid aria-label="Lead totals">
        {([
          ["Visible leads", counts.total, sheetName || "All campaigns"], ["Callable", counts.callable, rate(counts.callable, counts.total)],
          ["Fresh", counts.fresh, rate(counts.fresh, counts.total)], ["Attempted", counts.attempted, rate(counts.attempted, counts.total)],
          ["Callbacks", counts.callbacks, rate(counts.callbacks, counts.total)], ["Booked", counts.booked, rate(counts.booked, counts.total)],
        ] as const).map(([label, value, helper]) => <StatTile key={label} label={label} value={value} helper={helper} />)}
      </StatGrid>

      <div className="flex flex-wrap items-start gap-4">
        <Panel aria-label="Leads" className="flex-[999_1_640px] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
            <div className="flex min-w-0 flex-col gap-0.5"><strong className="truncate text-[15px] font-semibold">{sheetName || "All campaigns"}</strong><span className="font-mono text-xs text-muted-foreground">{filteredLeads.length} visible from {sheetLeads.length} lead{sheetLeads.length === 1 ? "" : "s"}</span></div>
            <label className="flex items-center gap-2"><Eyebrow>Sort</Eyebrow><NativeSelect className="w-44" value={sort} onChange={(event) => setSort(event.target.value)}><option value="row">Sheet order</option><option value="priority">Priority</option><option value="last_called">Last called</option><option value="callback_due">Callback due</option><option value="attempts">Attempts</option><option value="rating">Rating</option><option value="reviews">Reviews</option><option value="business">Business</option><option value="city">City</option></NativeSelect></label>
          </div>
          {selectedBulk.size ? (
            <div className="flex flex-wrap items-center gap-2 border-b bg-[var(--vc-selected)] px-4 py-2">
              <strong className="me-auto text-[13px] font-semibold">{selectedBulk.size} selected</strong>
              <Button size="sm" variant="destructive-outline" onClick={bulkMarkDnc}>Mark DNC</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelectedBulk(new Set())}>Clear</Button>
            </div>
          ) : null}
          <DataTable columns={columns} data={filteredLeads} minWidth="1060px" emptyMessage={dashboard.isPending ? "Loading leads…" : "No leads match the current filters."} selectedId={selectedId} onRowClick={(lead) => setSelectedId(lead.id)} />
        </Panel>

        <Panel aria-label="Selected lead" className="flex max-w-full flex-[1_1_360px] flex-col xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] xl:overflow-y-auto">
          <div className="flex flex-col gap-3 px-4 py-3.5">
            <div className="flex min-w-0 flex-col gap-1"><Eyebrow>Selected lead</Eyebrow><strong className="truncate text-[17px] font-semibold">{selectedLead?.businessName || "Select a lead"}</strong></div>
            <div className="flex flex-wrap gap-1.5">
              {selectedLead ? <>
                <Pill>{selectedLead.sheetName} row {selectedLead.rowNumber}</Pill>
                <Pill>{decisionMakerLabel(selectedLead)}</Pill>
                <Pill tone={selectedLead.callable ? "success" : "danger"}>{selectedLead.callable ? "Callable" : "No phone"}</Pill>
                <Pill>{selectedLead.city || selectedLead.country || "Location unknown"}</Pill>
                <Pill>{selectedLead.ratingNumber ? `Rating ${selectedLead.ratingNumber}` : "No rating"}</Pill>
              </> : <Pill>No selection</Pill>}
            </div>
            <FactGrid className="grid-cols-3" items={[
              ["Attempts", <span key="attempts" className="font-mono tabular-nums">{selectedLead?.attempts || 0}</span>],
              ["Last outcome", selectedLead ? leadOutcome(selectedLead, resolvedOutcomes) : "-"],
              ["Callable", selectedLead ? selectedLead.callable ? "Yes" : "No" : "-"],
            ]} />
            <div className="grid grid-cols-2 gap-2">
              <Button className="col-span-2" size="lg" disabled={!primaryDial(selectedLead)} onClick={() => openConsole(selectedLead, true)}><PhoneIcon aria-hidden="true" />Call in Console</Button>
              <Button className="col-span-2" variant="outline" disabled={!selectedLead} onClick={() => openConsole(selectedLead)}>Open Console</Button>
              {selectedLead?.website ? <Button variant="outline" render={<a href={selectedLead.website} target="_blank" rel="noreferrer" />}><ExternalLink aria-hidden="true" />Website</Button> : <Button variant="outline" disabled>Website</Button>}
              {selectedLead?.googleMapsUrl ? <Button variant="outline" render={<a href={selectedLead.googleMapsUrl} target="_blank" rel="noreferrer" />}><MapPin aria-hidden="true" />Maps</Button> : <Button variant="outline" disabled>Maps</Button>}
            </div>
          </div>

          <PanelSection title="CRM controls">
            <LabeledField label="Tags"><Input type="text" placeholder="good fit, needs proof" disabled={!selectedLead} value={annotation.tags} onChange={(event) => setAnnotation((current) => ({ ...current, tags: event.target.value }))} /></LabeledField>
            <div className="grid grid-cols-2 gap-2.5">
              <LabeledField label="Priority"><NativeSelect disabled={!selectedLead} value={annotation.priority} onChange={(event) => setAnnotation((current) => ({ ...current, priority: event.target.value }))}><option value="">Auto</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></NativeSelect></LabeledField>
              <LabeledField label="Next action"><NativeSelect disabled={!selectedLead} value={annotation.nextAction} onChange={(event) => setAnnotation((current) => ({ ...current, nextAction: event.target.value }))}><option value="">Auto</option><option>Call now</option><option>Callback</option><option>Send proof</option><option>Retry</option><option>Review lead</option></NativeSelect></LabeledField>
            </div>
            <LabeledField label="CRM notes"><Textarea rows={3} placeholder="Internal lead context" disabled={!selectedLead} value={annotation.notes} onChange={(event) => setAnnotation((current) => ({ ...current, notes: event.target.value }))} /></LabeledField>
            <Button variant="outline" className="self-start" disabled={!selectedLead || saving} onClick={saveAnnotation}>{saving ? "Saving…" : "Save CRM fields"}</Button>
          </PanelSection>

          <PanelSection title="Phone numbers">
            {phones.map((phone, index) => (
              <div key={`${phone.label || phone.type}-${index}`} className={cn("flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2", phone.provided === false && "border-dashed")}>
                <div className="me-auto min-w-0"><strong className="block text-[13px] font-semibold">{phone.label || phone.type || "Phone"}</strong><span className="block text-xs text-muted-foreground">{phone.primary ? phone.type || "Primary" : phone.type || "Expected"}</span></div>
                {phone.dial ? <>
                  <a className="font-mono text-[13px] tabular-nums text-foreground underline-offset-4 hover:underline" href={`tel:${phone.dial}`}>{phone.value || phone.dial}</a>
                  <Button size="xs" variant="outline" onClick={() => openConsole(selectedLead, true, phone.dial)}>Call</Button>
                  <Button size="xs" variant="ghost" onClick={() => openConsole(selectedLead, false, phone.dial)}>Console</Button>
                </> : <p className="text-[13px] text-muted-foreground">Not provided</p>}
              </div>
            ))}
            {selectedLead && detail.isPending ? <p className="text-sm text-muted-foreground">Loading phone labels.</p> : null}
          </PanelSection>

          <PanelSection title="Attempt history">
            {detail.isPending && selectedLead ? <p className="text-sm text-muted-foreground">Loading attempt history.</p> : null}
            {selectedLead && !detail.isPending && !(selectedLead.history || []).length ? <p className="text-sm text-muted-foreground">No attempts have been logged for this lead yet.</p> : null}
            {[...(selectedLead?.history || [])].reverse().map((item, index) => (
              <article key={`${item.createdAt}-${index}`} className="flex flex-col gap-1.5 border-b pb-3 last:border-b-0 last:pb-0">
                <div className="flex items-center justify-between gap-2"><strong className="text-[13px] font-semibold">Attempt {item.attemptNumber}</strong><Pill tone={outcomeTone(item.outcome)}>{item.outcomeLabel || resolvedOutcomes[item.outcome || ""] || item.outcome || "-"}</Pill></div>
                <span className="font-mono text-xs text-muted-foreground">{formatDateTime(item.createdAt)} · {formatDuration(item.durationSec)}</span>
                <p className="text-[13px] leading-relaxed">{item.notes || "No notes."}</p>
                {item.callbackAt || item.meetingAt ? <span className="font-mono text-xs text-info-foreground">{[item.callbackAt ? `Callback: ${callbackDisplay(item.callbackAt, item.callbackTimezone)}` : "", item.meetingAt ? `Meeting: ${formatDateTime(item.meetingAt)}` : ""].filter(Boolean).join(" · ")}</span> : null}
                {item.recordingId ? <Button size="xs" variant="outline" className="self-start" onClick={() => window.open(`/api/recording-audio?recordingId=${encodeURIComponent(item.recordingId || "")}`, "_blank", "noopener")}><Play aria-hidden="true" />Open recording</Button> : null}
              </article>
            ))}
          </PanelSection>

          <PanelSection title="Lead profile fields" className="pb-4">
            {detail.isPending && selectedLead ? <p className="text-sm text-muted-foreground">Loading lead profile labels.</p> : null}
            {selectedLead && !detail.isPending && ![...profileFields, ...rawFields].length ? <p className="text-sm text-muted-foreground">No lead fields found for this row.</p> : null}
            {profileFields.length ? <dl className="flex flex-col gap-1.5 text-[13px]">{profileFields.map((field, index) => <FieldRow key={`${field.label}-${index}`} field={field} />)}</dl> : null}
            {rawFields.length ? <>
              <Eyebrow className="pt-1.5">Additional workbook fields</Eyebrow>
              <dl className="flex flex-col gap-1.5 text-[13px]">{rawFields.map((field, index) => <FieldRow key={`${field.label}-${index}`} field={field} />)}</dl>
            </> : null}
          </PanelSection>
        </Panel>
      </div>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogPopup closeLabel="Close import" aria-describedby="leadImportDescription">
          <DialogHeader>
            <Eyebrow>Lead source</Eyebrow>
            <DialogTitle>Import list</DialogTitle>
            <DialogDescription id="leadImportDescription">Add a CSV or Excel workbook. Each visible sheet becomes a new lead list.</DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3 pb-5">
            <LabeledField label="List name"><Input type="text" placeholder="UK HVAC - London" autoComplete="off" value={importName} onChange={(event) => setImportName(event.target.value)} /></LabeledField>
            <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-[1.5px] border-dashed bg-muted/50 px-4 py-7 text-center transition-colors hover:bg-muted has-focus-visible:border-ring">
              <Upload aria-hidden="true" className="mb-1 size-5 text-muted-foreground" />
              <strong className="text-sm font-semibold">{importFile?.name || "Choose spreadsheet"}</strong>
              <span className="text-xs text-muted-foreground">.xlsx, .xlsm, or .csv up to 30 MB</span>
              <input className="sr-only" type="file" accept=".xlsx,.xlsm,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={(event: ChangeEvent<HTMLInputElement>) => { const file = event.target.files?.[0] || null; setImportFile(file); setImportStatus(file ? `${file.name} is ready to import.` : ""); setImportTone("") }} />
            </label>
            <p className={cn("font-mono text-xs", importTone === "error" ? "text-destructive-foreground" : importTone === "success" ? "text-success-foreground" : "text-muted-foreground")} role="status">{importStatus || idleImportStatus}</p>
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button disabled={importing} onClick={importLeads}>{importing ? "Importing…" : "Import List"}</Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </Page>
  )
}

function FieldRow({ field }: { field: Field }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{field.label}</dt>
      <dd className={cn("min-w-0 text-right font-semibold break-words", !field.value && "font-normal text-muted-foreground")}>{field.value || "-"}</dd>
    </div>
  )
}
