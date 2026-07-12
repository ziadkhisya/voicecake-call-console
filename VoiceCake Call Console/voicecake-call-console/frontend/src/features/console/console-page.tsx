import { useEffect, useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ExternalLink, Filter, List, MapPin, Paperclip, Phone, RefreshCw, RotateCcw, Search, Square } from "lucide-react"

import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"

type Sheet = { name: string; callableCount?: number }
type Campaign = { id: string; name: string; status: string; dailyTarget?: number; progress?: Record<string, number> }
type DecisionMaker = { name?: string; role?: string }
type PhoneOption = { value?: string; dial?: string; type?: string; label?: string; primary?: boolean }
type Lead = {
  id: string; sheetName?: string; rowNumber?: number; businessName?: string; phone?: string; phoneDial?: string
  phoneNumbers?: PhoneOption[]; decisionMakers?: DecisionMaker[]; decisionMakerName?: string; decisionMakerRole?: string
  hasDecisionMakerName?: boolean; address?: string; city?: string; category?: string; note?: string; importedNote?: string
  hasImportedNote?: boolean; reviewCount?: number | string; ratingNumber?: number | string; googleRating?: number | string
  averageRating?: number | string; yelpRating?: number | string; website?: string; googleMapsUrl?: string
  priority?: { score?: number; label?: string }
}
type LeadState = {
  attempts?: number; lastOutcome?: string; lastOutcomeLabel?: string; terminal?: boolean; notes?: string
  callbackAt?: string; callbackTimezone?: string; meetingAt?: string; recordingId?: string; recordingFile?: string
}
type Log = {
  id?: string; leadId?: string; outcome?: string; outcomeLabel?: string; phone?: string; businessName?: string
  notes?: string; createdAt?: string; durationSec?: number | string; callbackAt?: string; callbackTimezone?: string
  meetingAt?: string; recordingId?: string
}
type Config = { leadFile?: string; sheets?: Sheet[]; defaultSheet?: string }
type CampaignsPayload = { campaigns?: Campaign[]; activeCampaignId?: string }
type QueuePayload = { leads?: Lead[]; state?: { leadState?: Record<string, LeadState> }; campaign?: Campaign }
type LogsPayload = { logs?: Log[]; leadState?: Record<string, LeadState> }
type Recording = { recordingId?: string; fileName?: string; path?: string }
type SaveLogPayload = { state?: LogsPayload; log?: Log }
type Preferences = {
  sheet?: string; campaignId?: string; queueMode?: string; search?: string; queueSortBy?: string; queueSortDir?: string
  dmNameOnly?: boolean; searchAllSheets?: boolean; queueSource?: string; callProvider?: string
}
type FailedUpload = { blob: Blob; headers: Record<string, string>; message: string }
type LeadsDashboard = { sheets?: Array<{ leads?: Lead[] }> }
type KpiPayload = {
  summary?: { totalCalls?: number; responses?: number; dmReached?: number; pitched?: number; resonated?: number; booked?: number; callbacks?: number; gatekeepers?: number }
  breakdowns?: { outcomes?: Array<{ name?: string; label?: string; count?: number }> }
}
type SheetsStatus = {
  ready?: boolean; enabled?: boolean; autoSyncMinutes?: number; lastSyncAt?: string; lastError?: string
  pendingRows?: number; credentialsPresent?: boolean; configured?: boolean; spreadsheetId?: string
}

const PREFS_KEY = "voicecake.console.preferences"
const TERMINAL_OUTCOMES = new Set(["booked", "demo_discovery_booked", "not_interested", "not_interested_before_pitch", "not_interested_after_pitch", "dm_reached_not_interested", "dm_reached_already_has_solution", "dm_reached_already_has_good_ai", "dm_reached_ai_skeptical", "dm_reached_bad_fit", "dnc", "wrong_number", "number_not_in_service", "number_not_working", "bad_lead_no_contact_path", "duplicate_remove", "disqualified"])
const CALLBACK_OUTCOMES = new Set(["callback", "dm_reached_busy_callback", "gatekeeper_callback_time_given", "gatekeeper_email_given"])
const MEETING_OUTCOMES = new Set(["booked", "demo_discovery_booked"])
const OUTCOME_GROUPS = [
  { id: "call_status", label: "Call status", outcomes: [
    ["not_called", "Not Called"], ["no_answer", "No Answer"], ["voicemail", "Voicemail / Answer Machine"],
    ["gatekeeper_blocked_no_transfer", "Gatekeeper - Blocked / No Transfer"], ["gatekeeper_dm_unavailable", "Gatekeeper - DM Unavailable"],
    ["hung_up_disconnected", "Hung Up / Disconnected"], ["connection_issue_call_failed", "Connection Issue / Call Failed"],
  ] },
  { id: "bad_lead", label: "Bad lead", outcomes: [
    ["wrong_number", "Wrong Number"], ["number_not_in_service", "Number Not In Service"], ["bad_lead_no_contact_path", "Bad Lead / No Contact Path"],
    ["duplicate_remove", "Duplicate / Remove"], ["dnc", "Do Not Call"],
  ] },
  { id: "access", label: "Access", outcomes: [
    ["ivr_phone_tree_blocked", "IVR / Bot / Phone Tree Blocked"], ["asked_call_head_office", "Asked To Call Head Office / Main Office"],
    ["gatekeeper_transferred_dm_not_reached", "Gatekeeper - Transferred / DM Not Reached"], ["wrong_dm_name", "Wrong DM Name"],
  ] },
  { id: "dm_reached", label: "DM reached", outcomes: [
    ["dm_reached_no_pitch", "DM Reached - No Pitch"], ["not_interested_before_pitch", "Not Interested - Pre Pitch"],
    ["dm_reached_busy_callback", "DM Reached - Busy / Call Back"], ["dm_reached_wants_email_info", "DM Reached - Wants Email / Info First"],
    ["dm_reached_internal_review", "DM Reached - Needs Internal Review / Partner Approval"],
  ] },
  { id: "pitch_result", label: "Pitch/result", outcomes: [
    ["not_interested_after_pitch", "Not Interested - Post Pitch"], ["dm_reached_already_has_solution", "DM Reached - Already Has Solution"],
    ["dm_reached_already_has_good_ai", "DM Reached - Already Has Good AI"], ["dm_reached_ai_skeptical", "DM Reached - AI Skeptical / Against AI"],
    ["dm_reached_bad_fit", "DM Reached - Bad Fit / Too Small"], ["resonated_not_booked", "Resonated No Book"],
    ["demo_discovery_booked", "Demo / Discovery Booked"],
  ] },
  { id: "follow_up", label: "Follow-up", outcomes: [
    ["callback", "Callback"], ["gatekeeper_callback_time_given", "Gatekeeper - Callback Time Given"],
    ["gatekeeper_email_given", "Gatekeeper - Email Given / Send Info"], ["gatekeeper_message_taken", "Gatekeeper - Message Taken"],
  ] },
] as const
const OUTCOME_LABELS = Object.fromEntries(OUTCOME_GROUPS.flatMap((group) => group.outcomes as readonly (readonly [string, string])[])) as Record<string, string>

function storedPreferences(): Preferences {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") as Preferences } catch { return {} }
}

function cleanPhone(value = "") {
  const text = String(value).trim()
  const digits = text.replace(/\D/g, "")
  return digits ? `${text.startsWith("+") ? "+" : ""}${digits}` : ""
}

function decisionMakers(lead?: Lead) {
  const rows = (lead?.decisionMakers || []).filter((item) => item.name || item.role)
  if (rows.length) return rows
  return lead?.decisionMakerName || lead?.decisionMakerRole ? [{ name: lead.decisionMakerName, role: lead.decisionMakerRole }] : []
}

function phoneOptions(lead?: Lead) {
  const rows = (lead?.phoneNumbers || []).map((phone) => ({
    value: String(phone.value || phone.dial || "").trim(), dial: cleanPhone(phone.dial || phone.value),
    type: String(phone.type || phone.label || "Phone"), primary: Boolean(phone.primary),
  })).filter((phone) => phone.value || phone.dial)
  const fallback = cleanPhone(lead?.phoneDial || lead?.phone)
  if (fallback && !rows.some((phone) => phone.dial === fallback)) rows.unshift({ value: lead?.phone || fallback, dial: fallback, type: "Primary", primary: true })
  return rows.filter((phone, index) => phone.dial && rows.findIndex((item) => item.dial === phone.dial) === index)
}

function numeric(...values: unknown[]) {
  const value = values.find((item) => item !== "" && item !== null && item !== undefined)
  const match = String(value ?? "").match(/-?\d+(?:\.\d+)?/)
  return match ? Number(match[0]) : 0
}

function normalizedBusiness(value = "") {
  return value.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim()
}

function outcomeBranch(outcome = "") {
  return OUTCOME_GROUPS.find((group) => group.outcomes.some(([value]) => value === outcome))?.id || "call_status"
}

function formatTimer(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds || 0))
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`
}

function formatDateTime(value = "") {
  if (!value) return "-"
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function callbackIso(value: string, timeZone: string) {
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

function callbackInputValue(value: string, timeZone: string) {
  if (!value) return ""
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return value
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value.slice(0, 16)
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, hour12: false, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(date).map((part) => [part.type, part.value]))
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}`
  } catch { return value.slice(0, 16) }
}

function localStamp(value = new Date()) {
  const pad = (part: number) => String(part).padStart(2, "0")
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}_${pad(value.getHours())}-${pad(value.getMinutes())}-${pad(value.getSeconds())}`
}

function localDate(value: Date) {
  const pad = (part: number) => String(part).padStart(2, "0")
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
}

function kpiPath(range: string) {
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

function percent(value: number, total: number) {
  return total ? `${Math.round((value / total) * 100)}%` : "0%"
}

export function ConsolePage() {
  const user = useCurrentUser().data!
  const isSetter = user.role === "setter"
  const prefs = useMemo(storedPreferences, [])
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  const linkedLeadId = params.get("leadId") || ""
  const linkedSheet = linkedLeadId.includes("::") ? linkedLeadId.split("::")[0] : ""
  const [sheet, setSheet] = useState(linkedSheet || prefs.sheet || "")
  const [campaignId, setCampaignId] = useState(params.get("campaignId") || prefs.campaignId || "")
  const [search, setSearch] = useState(prefs.search || "")
  const [queueMode, setQueueMode] = useState(prefs.queueMode || "active")
  const [searchAllSheets, setSearchAllSheets] = useState(Boolean(prefs.searchAllSheets))
  const [sortBy, setSortBy] = useState(prefs.queueSortBy || "row")
  const [sortDir, setSortDir] = useState(prefs.queueSortDir || "desc")
  const [dmOnly, setDmOnly] = useState(Boolean(prefs.dmNameOnly))
  const [queueSource, setQueueSource] = useState(isSetter ? "sheet" : prefs.queueSource === "manual" ? "manual" : "sheet")
  const [manualPhone, setManualPhone] = useState("")
  const [phoneOverride, setPhoneOverride] = useState(cleanPhone(params.get("phone") || ""))
  const [provider, setProvider] = useState(prefs.callProvider === "quo" ? "quo" : "zoom")
  const [selectedId, setSelectedId] = useState(linkedLeadId)
  const [dmIndex, setDmIndex] = useState<Record<string, number>>({})
  const [status, setStatus] = useState("Ready to call.")
  const [error, setError] = useState("")
  const [autoCallHandled, setAutoCallHandled] = useState(false)
  const [autoRecord, setAutoRecord] = useState(true)
  const [armed, setArmed] = useState(false)
  const [recording, setRecording] = useState(false)
  const [recordingScheduled, setRecordingScheduled] = useState(false)
  const [recordingSaving, setRecordingSaving] = useState(false)
  const [activeRecording, setActiveRecording] = useState<Recording | null>(null)
  const [failedUpload, setFailedUpload] = useState<FailedUpload | null>(null)
  const [callActive, setCallActive] = useState(false)
  const [attemptEnded, setAttemptEnded] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [selectedOutcome, setSelectedOutcome] = useState("")
  const [outcomeGroup, setOutcomeGroup] = useState("call_status")
  const [outcomeDirty, setOutcomeDirty] = useState(false)
  const [savingAttempt, setSavingAttempt] = useState(false)
  const [notes, setNotes] = useState("")
  const [notesTouched, setNotesTouched] = useState(false)
  const [largeNotes, setLargeNotes] = useState(false)
  const [attachmentName, setAttachmentName] = useState("")
  const [callbackAt, setCallbackAt] = useState("")
  const [callbackTimezone, setCallbackTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")
  const [callbackReason, setCallbackReason] = useState("")
  const [meetingAt, setMeetingAt] = useState("")
  const [meetingNote, setMeetingNote] = useState("")
  const [historyOpen, setHistoryOpen] = useState(false)
  const [queueCollapsed, setQueueCollapsed] = useState(() => { try { return localStorage.getItem("voicecake.queuePanelCollapsed") === "1" } catch { return false } })
  const [advancedOpen, setAdvancedOpen] = useState(true)
  const [statsRange, setStatsRange] = useState("today")
  const [exportType, setExportType] = useState("performance")
  const [exportFormat, setExportFormat] = useState("xlsx")
  const [exportRange, setExportRange] = useState("today")
  const [sheetBusy, setSheetBusy] = useState(false)
  const [sheetMessage, setSheetMessage] = useState("")
  const [kpiSheetId, setKpiSheetId] = useState("")
  const [kpiSheetEnabled, setKpiSheetEnabled] = useState(true)
  const [kpiSheetInterval, setKpiSheetInterval] = useState("0")
  const [transcriptSheetId, setTranscriptSheetId] = useState("")
  const [transcriptSheetEnabled, setTranscriptSheetEnabled] = useState(true)
  const [transcriptSheetInterval, setTranscriptSheetInterval] = useState("0")
  const campaignInitialized = useRef(false)
  const displayStreamRef = useRef<MediaStream | null>(null)
  const micStreamRef = useRef<MediaStream | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const recordingStreamRef = useRef<MediaStream | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const pendingRecordingRef = useRef<Promise<Recording> | null>(null)
  const recordingRef = useRef(false)
  const activeRecordingRef = useRef<Recording | null>(null)
  const recordingTimerRef = useRef<number | null>(null)
  const callStartedAtRef = useRef<number | null>(null)
  const callTimerRef = useRef<number | null>(null)
  const attachmentInputRef = useRef<HTMLInputElement | null>(null)

  const config = useQuery({ queryKey: ["console-config"], queryFn: () => apiRequest<Config>("/api/config") })
  const campaigns = useQuery({ queryKey: ["console-campaigns"], queryFn: () => apiRequest<CampaignsPayload>("/api/campaigns") })
  const allSheets = useQuery({ queryKey: ["console-all-sheets"], queryFn: () => apiRequest<LeadsDashboard>("/api/leads-dashboard"), enabled: !isSetter && searchAllSheets && !campaignId })
  const performance = useQuery({ queryKey: ["console-performance", statsRange], queryFn: () => apiRequest<KpiPayload>(kpiPath(statsRange)) })
  const canManageSheets = user.role === "owner" || user.role === "manager"
  const kpiSheets = useQuery({ queryKey: ["console-sheets", "kpi"], queryFn: () => apiRequest<SheetsStatus>("/api/google-sheets-sync"), enabled: canManageSheets })
  const transcriptSheets = useQuery({ queryKey: ["console-sheets", "transcript"], queryFn: () => apiRequest<SheetsStatus>("/api/google-transcript-sheets-sync"), enabled: canManageSheets })

  useEffect(() => {
    const status = kpiSheets.data
    if (!status) return
    if (status.spreadsheetId !== undefined) setKpiSheetId(status.spreadsheetId)
    setKpiSheetEnabled(status.enabled !== false)
    setKpiSheetInterval(String(status.autoSyncMinutes || 0))
  }, [kpiSheets.data])

  useEffect(() => {
    const status = transcriptSheets.data
    if (!status) return
    if (status.spreadsheetId !== undefined) setTranscriptSheetId(status.spreadsheetId)
    setTranscriptSheetEnabled(status.enabled !== false)
    setTranscriptSheetInterval(String(status.autoSyncMinutes || 0))
  }, [transcriptSheets.data])

  useEffect(() => {
    const sheets = config.data?.sheets || []
    if (!isSetter && (!sheet || !sheets.some((item) => item.name === sheet))) setSheet(sheets.find((item) => item.name === config.data?.defaultSheet)?.name || sheets[0]?.name || "")
  }, [config.data, isSetter, sheet])

  useEffect(() => {
    const rows = campaigns.data?.campaigns || []
    if (!campaigns.data || campaignInitialized.current) return
    campaignInitialized.current = true
    const next = isSetter ? (rows.length === 1 ? rows[0].id : campaigns.data.activeCampaignId || "") : campaignId || campaigns.data.activeCampaignId || ""
    if (next && !rows.some((campaign) => campaign.id === next)) setCampaignId("")
    else if (next !== campaignId) setCampaignId(next)
  }, [campaignId, campaigns.data, isSetter])

  const queue = useQuery({
    queryKey: ["console-queue", campaignId, sheet],
    enabled: Boolean(campaignId || (!isSetter && sheet)),
    queryFn: async () => {
      const path = campaignId ? `/api/campaign-leads?campaignId=${encodeURIComponent(campaignId)}` : `/api/leads?sheet=${encodeURIComponent(sheet)}`
      const [work, logs] = await Promise.all([apiRequest<QueuePayload>(path), apiRequest<LogsPayload>("/api/logs")])
      return { leads: work.leads || [], campaign: work.campaign, leadState: logs.leadState || work.state?.leadState || {}, logs: logs.logs || [] }
    },
  })

  const queueLeads = useMemo(() => searchAllSheets && !campaignId && !isSetter ? (allSheets.data?.sheets || []).flatMap((item) => item.leads || []) : (queue.data?.leads || []), [allSheets.data, campaignId, isSetter, queue.data?.leads, searchAllSheets])

  const filtered = useMemo(() => {
    const leads = [...queueLeads]
    const state = queue.data?.leadState || {}
    const calledPhones = new Map<string, Set<string>>()
    const calledBusinesses = new Map<string, Set<string>>()
    for (const log of queue.data?.logs || []) {
      if (log.outcome === "skipped") continue
      const phone = cleanPhone(log.phone)
      const business = normalizedBusiness(log.businessName)
      if (phone) calledPhones.set(phone, new Set([...(calledPhones.get(phone) || []), log.leadId || ""]))
      if (business) calledBusinesses.set(business, new Set([...(calledBusinesses.get(business) || []), log.leadId || ""]))
    }
    const term = search.trim().toLowerCase()
    const rows = leads.filter((lead) => {
      const current = state[lead.id] || {}
      const haystack = [lead.businessName, lead.decisionMakerName, lead.decisionMakerRole, lead.phone, lead.address, lead.city, lead.category, lead.note].join(" ").toLowerCase()
      if (term && !haystack.includes(term)) return false
      if (dmOnly && !lead.hasDecisionMakerName && !lead.decisionMakerName && !decisionMakers(lead).some((dm) => dm.name)) return false
      if (queueMode !== "all" && !cleanPhone(lead.phoneDial || lead.phone)) return false
      const phoneMatches = calledPhones.get(cleanPhone(lead.phoneDial || lead.phone))
      const businessMatches = calledBusinesses.get(normalizedBusiness(lead.businessName))
      const duplicate = (phoneMatches && (phoneMatches.size > 1 || !phoneMatches.has(lead.id))) || (businessMatches && (businessMatches.size > 1 || !businessMatches.has(lead.id)))
      if (queueMode !== "all" && queueMode !== "callbacks" && duplicate) return false
      if (queueMode === "fresh") return !current.lastOutcome && !lead.hasImportedNote && !String(lead.importedNote || lead.note || "").trim()
      if (queueMode === "callbacks") return CALLBACK_OUTCOMES.has(current.lastOutcome || "")
      if (queueMode === "active") return !current.terminal && !TERMINAL_OUTCOMES.has(current.lastOutcome || "")
      return true
    })
    const byRow = (a: Lead, b: Lead) => String(a.sheetName || "").localeCompare(String(b.sheetName || "")) || Number(a.rowNumber || 0) - Number(b.rowNumber || 0)
    rows.sort((a, b) => {
      let result = byRow(a, b)
      if (sortBy === "reviews") result = numeric(a.reviewCount) - numeric(b.reviewCount)
      else if (sortBy === "rating") result = numeric(a.ratingNumber, a.googleRating, a.averageRating, a.yelpRating) - numeric(b.ratingNumber, b.googleRating, b.averageRating, b.yelpRating)
      else if (sortBy === "business") result = String(a.businessName || "").localeCompare(String(b.businessName || ""))
      else if (sortBy === "city") result = String(a.city || "").localeCompare(String(b.city || ""))
      return sortBy === "row" ? result : result * (sortDir === "asc" ? 1 : -1) || byRow(a, b)
    })
    return rows
  }, [dmOnly, queue.data, queueLeads, queueMode, search, sortBy, sortDir])

  const matchedIndex = filtered.findIndex((item) => item.id === selectedId)
  const selectedIndex = Math.max(0, matchedIndex)
  const lead = matchedIndex >= 0 ? filtered[matchedIndex] : queueLeads.find((item) => item.id === selectedId) || filtered[0]
  const current = lead ? queue.data?.leadState[lead.id] || {} : {}
  const dms = decisionMakers(lead)
  const shownDmIndex = lead ? Math.min(dmIndex[lead.id] || 0, Math.max(0, dms.length - 1)) : 0
  const phones = phoneOptions(lead)
  const overrideIndex = phones.findIndex((phone) => phone.dial === phoneOverride)
  const primaryIndex = phones.findIndex((phone) => phone.primary)
  const shownPhoneIndex = Math.max(0, overrideIndex >= 0 ? overrideIndex : primaryIndex >= 0 ? primaryIndex : 0)
  const activePhone = phoneOverride || phones[shownPhoneIndex]?.dial || cleanPhone(lead?.phoneDial || lead?.phone)
  const activeCampaign = queue.data?.campaign || campaigns.data?.campaigns?.find((campaign) => campaign.id === campaignId)
  const history = useMemo(() => (queue.data?.logs || []).filter((log) => log.leadId === lead?.id).sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()), [lead?.id, queue.data?.logs])
  const unfinished = callActive || recording || recordingScheduled || recordingSaving || attemptEnded || outcomeDirty
  const navigationRisk = unfinished || armed

  useEffect(() => {
    if (!filtered.length && !queueLeads.some((item) => item.id === selectedId)) setSelectedId("")
    else if (!filtered.some((item) => item.id === selectedId) && !queueLeads.some((item) => item.id === selectedId)) setSelectedId(filtered[0].id)
  }, [filtered, queueLeads, selectedId])

  useEffect(() => {
    if (linkedLeadId && queue.data?.leads.some((item) => item.id === linkedLeadId) && !filtered.some((item) => item.id === linkedLeadId) && queueMode !== "all") setQueueMode("all")
  }, [filtered, linkedLeadId, queue.data?.leads, queueMode])

  useEffect(() => {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ sheet, campaignId, queueMode, search, searchAllSheets, queueSortBy: sortBy, queueSortDir: sortDir, dmNameOnly: dmOnly, queueSource, callProvider: provider })) } catch { /* best effort */ }
  }, [campaignId, dmOnly, provider, queueMode, queueSource, search, searchAllSheets, sheet, sortBy, sortDir])

  // oxlint-disable react-hooks/exhaustive-deps -- Query refreshes must not overwrite active draft.
  useEffect(() => {
    if (!lead) { setNotes(""); setSelectedOutcome(""); return }
    const saved = queue.data?.leadState[lead.id] || {}
    let draft = ""
    try { draft = localStorage.getItem(`voicecake.callNotesDraft.${lead.id}`) || "" } catch { /* best effort */ }
    setNotes(saved.notes || draft || lead.note || "")
    setNotesTouched(false)
    setSelectedOutcome(saved.lastOutcome || "")
    setOutcomeGroup(outcomeBranch(saved.lastOutcome))
    setOutcomeDirty(false)
    const savedTimezone = saved.callbackTimezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
    setCallbackAt(callbackInputValue(saved.callbackAt || "", savedTimezone))
    setCallbackTimezone(savedTimezone)
    setMeetingAt((saved.meetingAt || "").slice(0, 16))
    setCallbackReason("")
    setMeetingNote("")
    setAttachmentName("")
    const savedRecording = saved.recordingId ? { recordingId: saved.recordingId, fileName: saved.recordingFile || "Recording" } : null
    activeRecordingRef.current = savedRecording
    setActiveRecording(savedRecording)
  }, [lead?.id])
  // oxlint-enable react-hooks/exhaustive-deps

  useEffect(() => {
    if (!lead || !notesTouched) return
    try { localStorage.setItem(`voicecake.callNotesDraft.${lead.id}`, notes) } catch { /* best effort */ }
    if (!current.lastOutcome || outcomeDirty || savingAttempt) return
    const timer = window.setTimeout(() => {
      apiRequest("/api/lead-followup", { method: "POST", body: JSON.stringify({ leadId: lead.id, campaignId, callbackAt: callbackIso(callbackAt, callbackTimezone), callbackTimezone, meetingAt, notes, updateNotes: true }) })
        .then(() => { setStatus("Notes saved."); setNotesTouched(false) })
        .catch((saveError: Error) => { setError(saveError.message); setStatus("Notes were kept locally. Retry by editing or saving the attempt.") })
    }, 500)
    return () => window.clearTimeout(timer)
  }, [callbackAt, callbackTimezone, campaignId, current.lastOutcome, lead, meetingAt, notes, notesTouched, outcomeDirty, savingAttempt])

  useEffect(() => {
    if (!callActive) return
    callTimerRef.current = window.setInterval(() => setElapsed(callStartedAtRef.current ? Math.max(0, Math.round((Date.now() - callStartedAtRef.current) / 1000)) : 0), 500)
    return () => { if (callTimerRef.current) window.clearInterval(callTimerRef.current) }
  }, [callActive])

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (navigationRisk) { event.preventDefault(); event.returnValue = "" } }
    const guardLinks = (event: MouseEvent) => {
      const anchor = (event.target as HTMLElement)?.closest("a")
      if (!anchor || !navigationRisk || anchor.target === "_blank") return
      if (!window.confirm("Leaving the Console can stop capture or discard an unfinished attempt. Stay here until recording and outcome save finish.")) event.preventDefault()
    }
    window.addEventListener("beforeunload", warn)
    document.addEventListener("click", guardLinks, true)
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("click", guardLinks, true) }
  }, [navigationRisk])

  useEffect(() => () => {
    if (recordingTimerRef.current) window.clearTimeout(recordingTimerRef.current)
    displayStreamRef.current?.getTracks().forEach((track) => track.stop())
    micStreamRef.current?.getTracks().forEach((track) => track.stop())
    audioContextRef.current?.close().catch(() => {})
  }, [])

  function setRecordingResult(value: Recording | null) {
    activeRecordingRef.current = value
    setActiveRecording(value)
  }

  function resetAttempt(message = "Ready to call.") {
    callStartedAtRef.current = null
    setCallActive(false)
    setAttemptEnded(false)
    setElapsed(0)
    setSelectedOutcome("")
    setOutcomeGroup("call_status")
    setOutcomeDirty(false)
    setRecordingResult(null)
    setFailedUpload(null)
    setStatus(message)
    setError("")
  }

  async function selectLead(id: string) {
    if (id === lead?.id) return true
    if (callActive || recording || recordingScheduled || recordingSaving) { setError("End the active attempt before changing leads."); return false }
    if (attemptEnded && !selectedOutcome) { setError("Select an outcome for the ended attempt before changing leads."); return false }
    if (outcomeDirty && !(await saveAttempt())) return false
    setSelectedId(id)
    setPhoneOverride("")
    setHistoryOpen(false)
    resetAttempt()
    return true
  }

  async function move(delta: number) {
    const next = filtered[selectedIndex + delta]
    if (next) await selectLead(next.id)
  }

  function cycleDm() {
    if (lead && dms.length > 1) setDmIndex((value) => ({ ...value, [lead.id]: (shownDmIndex + 1) % dms.length }))
  }

  function cyclePhone() {
    if (phones.length > 1) {
      const next = phones[(shownPhoneIndex + 1) % phones.length]
      setPhoneOverride(next.dial)
      setStatus(`Selected phone: ${next.value || next.dial}`)
    }
  }

  function useManualPhone() {
    const phone = cleanPhone(manualPhone)
    if (!phone) { setError("Enter a valid phone number for manual mode."); return }
    setQueueSource("manual")
    setPhoneOverride(phone)
    setError("")
    setStatus(`Manual number loaded: ${phone}`)
  }

  async function armRecorder() {
    setError("")
    if (!navigator.mediaDevices?.getDisplayMedia) { setError("Screen audio capture is not available in this browser."); return }
    try {
      displayStreamRef.current?.getTracks().forEach((track) => track.stop())
      micStreamRef.current?.getTracks().forEach((track) => track.stop())
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      let mic: MediaStream | null = null
      try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }) }
      catch { setError("Microphone was not added. Clip will use shared screen/system audio only.") }
      const context = new AudioContext()
      const destination = context.createMediaStreamDestination()
      let sources = 0
      if (display.getAudioTracks().length) { context.createMediaStreamSource(display).connect(destination); sources += 1 }
      if (mic?.getAudioTracks().length) { context.createMediaStreamSource(mic).connect(destination); sources += 1 }
      if (!sources) {
        display.getTracks().forEach((track) => track.stop())
        mic?.getTracks().forEach((track) => track.stop())
        await context.close()
        setError("No audio source was shared. Arm again and enable system audio.")
        return
      }
      display.getVideoTracks().forEach((track) => track.addEventListener("ended", () => setArmed(false)))
      displayStreamRef.current = display
      micStreamRef.current = mic
      audioContextRef.current = context
      recordingStreamRef.current = destination.stream
      setArmed(true)
      setStatus("Recorder armed. Stay on Console while calling.")
      if (!display.getAudioTracks().length) setError("System audio was not shared. Re-arm if call audio is missing.")
    } catch (armError) { setError(armError instanceof Error ? armError.message : "Recorder setup was cancelled.") }
  }

  function startRecording() {
    if (!armed || !recordingStreamRef.current || recordingRef.current) return
    const mimeTypes = ["audio/webm;codecs=opus", "audio/webm", "video/webm;codecs=opus", "video/webm"]
    const mimeType = mimeTypes.find((item) => MediaRecorder.isTypeSupported(item)) || ""
    chunksRef.current = []
    setRecordingResult(null)
    const recorder = new MediaRecorder(recordingStreamRef.current, mimeType ? { mimeType } : undefined)
    recorder.addEventListener("dataavailable", (event) => { if (event.data?.size) chunksRef.current.push(event.data) })
    recorder.start(1000)
    mediaRecorderRef.current = recorder
    recordingRef.current = true
    setRecording(true)
    setRecordingScheduled(false)
    setStatus("Recording current attempt.")
  }

  async function uploadRecording(blob: Blob, headers: Record<string, string>) {
    const response = await fetch("/api/recordings", { method: "POST", headers, body: blob })
    const payload = await response.json() as Recording & { error?: string }
    if (!response.ok) throw new Error(payload.error || "Recording upload failed.")
    setFailedUpload(null)
    setRecordingResult(payload)
    return payload
  }

  function stopRecording() {
    if (!recordingRef.current || !mediaRecorderRef.current) return Promise.resolve(activeRecordingRef.current || {})
    const recorder = mediaRecorderRef.current
    const captureLead = lead
    const mimeType = recorder.mimeType || "audio/webm"
    const headers = {
      "Content-Type": mimeType,
      "X-VC-Company": encodeURIComponent(captureLead?.businessName || "lead"),
      "X-VC-Phone": encodeURIComponent(phoneOverride || captureLead?.phoneDial || captureLead?.phone || ""),
      "X-VC-Started-At": localStamp(new Date(callStartedAtRef.current || Date.now())),
      "X-VC-Extension": mimeType.includes("webm") ? "webm" : "dat",
      "X-VC-Campaign-ID": campaignId,
      "X-VC-Lead-ID": captureLead?.id || "",
    }
    const pending = new Promise<Recording>((resolve, reject) => {
      recorder.addEventListener("stop", async () => {
        const blob = new Blob(chunksRef.current, { type: mimeType })
        setRecordingSaving(true)
        try { resolve(await uploadRecording(blob, headers)) }
        catch (uploadError) {
          const message = uploadError instanceof Error ? uploadError.message : "Recording upload failed."
          setFailedUpload({ blob, headers, message })
          reject(uploadError)
        } finally {
          pendingRecordingRef.current = null
          setRecordingSaving(false)
        }
      }, { once: true })
      recorder.stop()
    })
    pendingRecordingRef.current = pending
    recordingRef.current = false
    setRecording(false)
    return pending
  }

  async function retryRecordingUpload() {
    if (!failedUpload) return
    setError("")
    setRecordingSaving(true)
    setStatus("Retrying recording save…")
    try { await uploadRecording(failedUpload.blob, failedUpload.headers); setStatus("Recording saved.") }
    catch (retryError) { setError(retryError instanceof Error ? retryError.message : "Recording upload failed again.") }
    finally { setRecordingSaving(false) }
  }

  function cancelScheduledRecording() {
    if (recordingTimerRef.current) window.clearTimeout(recordingTimerRef.current)
    recordingTimerRef.current = null
    setRecordingScheduled(false)
  }

  function scheduleRecording() {
    cancelScheduledRecording()
    if (!autoRecord) return
    setRecordingScheduled(true)
    recordingTimerRef.current = window.setTimeout(() => {
      recordingTimerRef.current = null
      setRecordingScheduled(false)
      if (callStartedAtRef.current && armed) startRecording()
    }, 5000)
  }

  function launchCall(targetLead = lead, targetPhone = activePhone) {
    if (!targetLead) { setError("Select a lead before calling."); return }
    if (!targetPhone) { setError("This lead has no callable phone number."); return }
    if (autoRecord && (!armed || !recordingStreamRef.current)) {
      setError("Recorder is not armed. Arm recorder before dialing, or turn Auto record off to call without recording.")
      setStatus("Dial paused. Arm recorder first, then call again.")
      return
    }
    setError("")
    setSelectedOutcome("")
    setOutcomeGroup("call_status")
    setOutcomeDirty(false)
    setAttemptEnded(false)
    setRecordingResult(null)
    callStartedAtRef.current = Date.now()
    setElapsed(0)
    setCallActive(true)
    setStatus(`${provider === "quo" ? "Quo" : "Zoom"} call in progress. Recording will start automatically if armed.`)
    scheduleRecording()
    window.location.href = provider === "quo" ? `tel:${targetPhone}` : `zoomphonecall://${targetPhone}`
  }

  async function finalizeCapture() {
    cancelScheduledRecording()
    if (recordingRef.current) await stopRecording()
    if (pendingRecordingRef.current) await pendingRecordingRef.current
    if (callStartedAtRef.current) setElapsed(Math.max(0, Math.round((Date.now() - callStartedAtRef.current) / 1000)))
    callStartedAtRef.current = null
    setCallActive(false)
    setAttemptEnded(true)
  }

  async function endAttempt() {
    setError("")
    try { await finalizeCapture(); setStatus("Attempt ended. Select outcome, then save or move to next lead.") }
    catch (endError) { setError(endError instanceof Error ? endError.message : "Recording could not be saved."); setStatus("Attempt ended with unsaved recording. Retry recording save before saving outcome.") }
  }

  async function chooseOutcome(outcome: string) {
    setSelectedOutcome(outcome)
    setOutcomeGroup(outcomeBranch(outcome))
    setOutcomeDirty(true)
    setError("")
    if (!CALLBACK_OUTCOMES.has(outcome)) { setCallbackAt(""); setCallbackReason("") }
    if (!MEETING_OUTCOMES.has(outcome)) { setMeetingAt(""); setMeetingNote("") }
    try {
      if (callActive || recordingRef.current || recordingScheduled || pendingRecordingRef.current) await finalizeCapture()
      setStatus(`Selected: ${OUTCOME_LABELS[outcome] || outcome}. Save attempt or move to next lead.`)
    } catch (captureError) {
      setError(captureError instanceof Error ? captureError.message : "Recording could not be saved.")
      setStatus("Outcome selected, but recording save failed. Retry upload before saving attempt.")
    }
  }

  function buildNotes() {
    return [notes.trim(), CALLBACK_OUTCOMES.has(selectedOutcome) && callbackReason.trim() ? `Callback reason: ${callbackReason.trim()}` : "", MEETING_OUTCOMES.has(selectedOutcome) && meetingNote.trim() ? `Meeting note: ${meetingNote.trim()}` : ""].filter(Boolean).join("\n\n")
  }

  async function saveAttempt() {
    if (!lead || savingAttempt) return false
    if (!selectedOutcome) { setError("Select an outcome before saving attempt."); return false }
    if (failedUpload) { setError("Retry recording save before saving attempt."); return false }
    setSavingAttempt(true)
    setError("")
    setStatus(`Saving attempt as ${OUTCOME_LABELS[selectedOutcome] || selectedOutcome}.`)
    try {
      cancelScheduledRecording()
      if (recordingRef.current) await stopRecording()
      if (pendingRecordingRef.current) await pendingRecordingRef.current
      const recordingResult = activeRecordingRef.current
      const result = await apiRequest<SaveLogPayload>("/api/logs", {
        method: "POST",
        body: JSON.stringify({
          leadId: lead.id, sheetName: lead.sheetName, rowNumber: lead.rowNumber, businessName: lead.businessName,
          decisionMakerName: lead.decisionMakerName || "", decisionMakerRole: lead.decisionMakerRole || "", decisionMakers: lead.decisionMakers || [],
          category: lead.category, address: lead.address, phone: activePhone, website: lead.website, googleRating: lead.googleRating,
          googleMapsUrl: lead.googleMapsUrl, outcome: selectedOutcome, notes: buildNotes(), callbackAt: callbackIso(callbackAt, callbackTimezone),
          callbackTimezone, meetingAt, durationSec: elapsed, recordingFile: recordingResult?.fileName || "", recordingPath: "",
          recordingId: recordingResult?.recordingId || "", campaignId,
        }),
      })
      if (!result.state && !result.log) throw new Error("Attempt save returned no result.")
      try { localStorage.removeItem(`voicecake.callNotesDraft.${lead.id}`) } catch { /* best effort */ }
      setNotesTouched(false)
      setOutcomeDirty(false)
      setAttemptEnded(false)
      setCallActive(false)
      callStartedAtRef.current = null
      setStatus(`Saved: ${OUTCOME_LABELS[selectedOutcome] || selectedOutcome}.`)
      await Promise.all([queue.refetch(), campaigns.refetch()])
      return true
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Outcome was not saved.")
      setStatus("Outcome was not saved. Fix error and retry; notes and selection remain here.")
      return false
    } finally { setSavingAttempt(false) }
  }

  async function saveFollowup() {
    if (!selectedOutcome || (!CALLBACK_OUTCOMES.has(selectedOutcome) && !MEETING_OUTCOMES.has(selectedOutcome))) { setError("Select callback or booked outcome before saving follow-up."); return }
    if (CALLBACK_OUTCOMES.has(selectedOutcome) && !callbackAt) { setError("Choose callback date and exact time before saving."); return }
    if (MEETING_OUTCOMES.has(selectedOutcome) && !meetingAt) { setError("Choose meeting date and exact time before saving."); return }
    if (outcomeDirty || !current.lastOutcome) { await saveAttempt(); return }
    setSavingAttempt(true)
    setError("")
    try {
      await apiRequest("/api/lead-followup", { method: "POST", body: JSON.stringify({ leadId: lead?.id, campaignId, callbackAt: callbackIso(callbackAt, callbackTimezone), callbackTimezone, meetingAt, notes: buildNotes(), updateNotes: true }) })
      setStatus("Follow-up details saved.")
      await queue.refetch()
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Follow-up was not saved."); setStatus("Follow-up details remain here for retry.") }
    finally { setSavingAttempt(false) }
  }

  async function callNext() {
    if (callActive || recording || recordingScheduled || recordingSaving) { setError("End current attempt and select outcome before calling next lead."); return }
    if (attemptEnded && !selectedOutcome) { setError("Select outcome for ended attempt before calling next lead."); return }
    if (outcomeDirty && !(await saveAttempt())) return
    const next = filtered[selectedIndex + 1]
    if (!next) { setStatus("Attempt saved. No next lead is available in current queue."); return }
    const nextPhone = phoneOptions(next)[0]?.dial || cleanPhone(next.phoneDial || next.phone)
    setSelectedId(next.id)
    setPhoneOverride("")
    resetAttempt()
    window.setTimeout(() => launchCall(next, nextPhone), 0)
  }

  function insertBullet() {
    setNotes((value) => `${value}${value && !value.endsWith("\n") ? "\n" : ""}- `)
    setNotesTouched(true)
  }

  function attachReference(file?: File) {
    if (!file) return
    const line = `[Attachment reference: ${file.name}]`
    setAttachmentName(file.name)
    setNotes((value) => value.includes(line) ? value : `${value}${value.trim() ? "\n" : ""}${line}`)
    setNotesTouched(true)
  }

  function toggleQueue() {
    const next = !queueCollapsed
    setQueueCollapsed(next)
    try { localStorage.setItem("voicecake.queuePanelCollapsed", next ? "1" : "0") } catch { /* best effort */ }
  }

  async function saveSheetSettings(kind: "kpi" | "transcript", quiet = false) {
    const endpoint = kind === "kpi" ? "/api/google-sheets-sync" : "/api/google-transcript-sheets-sync"
    const payload = kind === "kpi"
      ? { enabled: kpiSheetEnabled, spreadsheetId: kpiSheetId.trim(), autoSyncMinutes: Number(kpiSheetInterval) }
      : { enabled: transcriptSheetEnabled, spreadsheetId: transcriptSheetId.trim(), autoSyncMinutes: Number(transcriptSheetInterval) }
    const response = await apiRequest<{ status?: SheetsStatus }>(endpoint, { method: "POST", body: JSON.stringify(payload) })
    if (!quiet) setSheetMessage(`${kind === "kpi" ? "KPI" : "Transcript"} Sheets settings saved.`)
    await (kind === "kpi" ? kpiSheets : transcriptSheets).refetch()
    return response.status
  }

  async function runSheetSync(kind: "kpi" | "transcript", history = false) {
    if (sheetBusy) return
    const endpoint = kind === "kpi" ? "/api/google-sheets-sync" : "/api/google-transcript-sheets-sync"
    setSheetBusy(true)
    setSheetMessage(history ? "Syncing KPI historyâ€¦" : `Syncing ${kind === "kpi" ? "KPI" : "transcript"} rowsâ€¦`)
    try {
      if (user.role === "owner") await saveSheetSettings(kind, true)
      const result = await apiRequest<{ written?: number; pending?: number; rowCounts?: Record<string, number>; status?: SheetsStatus }>(`${endpoint}/run`, { method: "POST", body: JSON.stringify(history ? { mode: "history" } : {}) })
      const written = result.written ?? Object.values(result.rowCounts || {}).reduce((sum, value) => sum + Number(value || 0), 0)
      setSheetMessage(`${history ? "History sync" : "Sync"} finished: ${written} row${written === 1 ? "" : "s"} written.`)
      await (kind === "kpi" ? kpiSheets : transcriptSheets).refetch()
    } catch (syncError) { setSheetMessage(syncError instanceof Error ? syncError.message : "Sheets sync failed.") }
    finally { setSheetBusy(false) }
  }

  function syncPanel(kind: "kpi" | "transcript", label: string, sync: SheetsStatus | undefined) {
    const isKpi = kind === "kpi"
    const sheetId = isKpi ? kpiSheetId : transcriptSheetId
    const enabled = isKpi ? kpiSheetEnabled : transcriptSheetEnabled
    const interval = isKpi ? kpiSheetInterval : transcriptSheetInterval
    return <section className="console-sync-section"><div className="console-sync-summary"><strong>{label}</strong><span>{sync?.ready ? "Ready" : sync?.configured ? "Credentials needed" : "Setup needed"}</span><small>{sync?.lastSyncAt ? `Last sync ${formatDateTime(sync.lastSyncAt)}` : "Never synced"}{typeof sync?.pendingRows === "number" ? ` - ${sync.pendingRows} pending` : ""}</small></div>{user.role === "owner" ? <><label className="field"><span>Spreadsheet ID</span><input value={sheetId} autoComplete="off" onChange={(event) => isKpi ? setKpiSheetId(event.target.value) : setTranscriptSheetId(event.target.value)} /></label><label className="field"><span>Auto sync</span><select value={interval} onChange={(event) => isKpi ? setKpiSheetInterval(event.target.value) : setTranscriptSheetInterval(event.target.value)}><option value="0">Off</option><option value="10">Every 10 minutes</option><option value="15">Every 15 minutes</option><option value="30">Every 30 minutes</option><option value="60">Every hour</option></select></label><label className="console-toggle"><input type="checkbox" checked={enabled} onChange={(event) => isKpi ? setKpiSheetEnabled(event.target.checked) : setTranscriptSheetEnabled(event.target.checked)} /><span>Run while VoiceCake is open</span></label></> : null}<div className="console-sync-actions">{user.role === "owner" ? <button type="button" disabled={sheetBusy} onClick={() => { void saveSheetSettings(kind) }}>Save</button> : null}<button type="button" disabled={sheetBusy} onClick={() => { void runSheetSync(kind) }}>Sync now</button>{isKpi ? <button type="button" disabled={sheetBusy} onClick={() => { void runSheetSync(kind, true) }}>Sync all history</button> : null}</div></section>
  }

  // oxlint-disable react-hooks/exhaustive-deps -- Deep-link autocall is intentionally one-shot.
  useEffect(() => {
    if (params.get("autocall") !== "1" || autoCallHandled || !lead || (linkedLeadId && lead.id !== linkedLeadId) || !activePhone) return
    setAutoCallHandled(true)
    launchCall()
  }, [activePhone, autoCallHandled, lead, linkedLeadId, params])
  // oxlint-enable react-hooks/exhaustive-deps

  if (config.isPending || campaigns.isPending) return <div className="vc-route-status">Loading Console…</div>
  if (config.error || campaigns.error) return <div className="vc-route-status vc-route-error">{(config.error || campaigns.error)?.message}</div>

  const progress = activeCampaign?.progress || {}
  const campaignSummary = activeCampaign ? `${activeCampaign.name}: ${progress.todayCalls || 0}/${progress.dailyTarget || activeCampaign.dailyTarget || 0} today, ${progress.todayRemaining || 0} left. ${progress.totalCalls || 0} total calls logged.` : isSetter ? "No active campaign is assigned. Ask manager to assign your queue." : "No campaign selected. Sheet queue mode is active."
  const dm = dms[shownDmIndex]
  const reviewCount = lead?.reviewCount === "" ? undefined : lead?.reviewCount
  const rating = [lead?.ratingNumber, lead?.googleRating, lead?.averageRating, lead?.yelpRating].find((value) => value !== "" && value !== undefined && value !== null)
  const latestHistory = history[0]
  const recorderLabel = recordingSaving ? "Saving" : recording ? "Recording" : recordingScheduled ? "Queued" : armed ? "Armed" : "Off"
  const recordingStatus = failedUpload ? failedUpload.message : recordingSaving ? "Saving recording" : recording ? "Recording current attempt" : recordingScheduled ? "Recording will start 5s after call launch." : armed ? "Recorder armed. Stay on Console while calling." : "Arm recorder once, choose Entire screen, and enable system audio."
  const shownGroup = OUTCOME_GROUPS.find((group) => group.id === outcomeGroup) || OUTCOME_GROUPS[0]
  const kpis = performance.data?.summary || {}
  const outcomeMix = performance.data?.breakdowns?.outcomes || []
  const gatekeepers = Number(kpis.gatekeepers) || outcomeMix.filter((item) => String(item.name || item.label || "").toLowerCase().includes("gatekeeper")).reduce((sum, item) => sum + Number(item.count || 0), 0)
  const performanceStats = [
    ["Total calls", Number(kpis.totalCalls) || 0, "Logged attempts"],
    ["Responses", Number(kpis.responses) || 0, `${percent(Number(kpis.responses) || 0, Number(kpis.totalCalls) || 0)} of calls`],
    ["DMs reached", Number(kpis.dmReached) || 0, `${percent(Number(kpis.dmReached) || 0, Number(kpis.responses) || 0)} of responses`],
    ["Pitched", Number(kpis.pitched) || 0, `${percent(Number(kpis.pitched) || 0, Number(kpis.dmReached) || 0)} of DMs`],
    ["Resonated", Number(kpis.resonated) || 0, `${percent(Number(kpis.resonated) || 0, Number(kpis.pitched) || 0)} of pitched`],
    ["Booked", Number(kpis.booked) || 0, `${percent(Number(kpis.booked) || 0, Number(kpis.pitched) || 0)} of pitched`],
    ["Callbacks", Number(kpis.callbacks) || 0, `${percent(Number(kpis.callbacks) || 0, Number(kpis.responses) || 0)} of responses`],
    ["Gatekeepers", gatekeepers, `${percent(gatekeepers, Number(kpis.responses) || 0)} of responses`],
  ] as const
  const funnel = [
    ["Total calls", Number(kpis.totalCalls) || 0, Number(kpis.totalCalls) || 0],
    ["Responses", Number(kpis.responses) || 0, Number(kpis.totalCalls) || 0],
    ["DMs reached", Number(kpis.dmReached) || 0, Number(kpis.responses) || 0],
    ["Pitched", Number(kpis.pitched) || 0, Number(kpis.dmReached) || 0],
    ["Booked", Number(kpis.booked) || 0, Number(kpis.pitched) || 0],
  ] as const
  const target = Number(progress.dailyTarget || activeCampaign?.dailyTarget || 200)
  const todayLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date())

  return (
    <div className="console-shell">
      <header className="console-topbar">
        <div className="console-command-left">
          <div className="console-title-block"><span className="brand-kicker">VoiceCake Console</span><h1>Call Console</h1><p>{config.data?.leadFile || "VoiceCake lead workspace"}</p></div>
          <div className="console-campaign-chip"><span>Active campaign</span><strong>{activeCampaign?.name || sheet || "Sheet queue"}</strong></div>
          <div className="console-live-pill"><i aria-hidden="true" /><span>Live session</span><strong>{formatTimer(elapsed)}</strong></div>
        </div>
        <div className="console-command-actions">
          <span className="console-date">Today - {todayLabel}</span>
          {canManageSheets ? <details className="console-command-menu"><summary>Sheets</summary><div className="console-command-popover" aria-label="Google Sheets sync options">{syncPanel("kpi", "Performance sheet", kpiSheets.data)}{syncPanel("transcript", "Transcript sheet", transcriptSheets.data)}{sheetMessage ? <p className="console-sync-message" role="status">{sheetMessage}</p> : null}</div></details> : null}
          {canManageSheets ? <details className="console-command-menu"><summary>Export</summary><form className="console-command-popover console-export-form" method="get" action="/api/export/console"><label className="field"><span>Data</span><select name="type" value={exportType} onChange={(event) => { setExportType(event.target.value); if (["everything"].includes(event.target.value) && exportFormat === "csv") setExportFormat("xlsx") }}><option value="performance">Performance</option><option value="logs">Logs</option><option value="transcriptions">Transcriptions</option><option value="analysis_pack">Call analysis pack</option><option value="everything">Everything</option></select></label><label className="field"><span>Format</span><select name="format" value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}><option value="xlsx">Excel</option>{exportType !== "everything" ? <option value="csv">CSV</option> : null}<option value="json">JSON</option></select></label><label className="field"><span>Period</span><select name="range" value={exportRange} onChange={(event) => setExportRange(event.target.value)}><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="this_week">This week</option><option value="last_week">Last week</option><option value="all_time">All time</option><option value="custom">Custom</option></select></label>{exportRange === "custom" ? <div className="console-export-dates"><label className="field"><span>From</span><input name="from" type="date" required /></label><label className="field"><span>To</span><input name="to" type="date" required /></label></div> : null}<button className="primary-btn" type="submit">Download</button></form></details> : null}
        </div>
      </header>

      <section className="console-session-strip" aria-label="Call status">
        <div className="console-metric"><span>Queue</span><strong>{filtered.length}</strong></div>
        <div className="console-metric"><span>Attempts</span><strong>{current.attempts || 0}</strong></div>
        <div className={`console-metric${failedUpload ? " recorder-warning" : ""}`}><span>Recorder</span><strong>{recorderLabel}</strong></div>
        <div className="console-metric"><span>Position</span><strong>{filtered.length ? `${selectedIndex + 1} / ${filtered.length}` : "Ready"}</strong></div>
      </section>

      <section className={`console-workspace${queueCollapsed ? " queue-collapsed" : ""}`}>
        <aside className="console-queue-panel">
          <button className="console-queue-toggle" type="button" aria-expanded={!queueCollapsed} onClick={toggleQueue}><span>{queueCollapsed ? "Show queue" : "Queue controls"}</span>{queueCollapsed ? <ChevronRight aria-hidden="true" /> : <ChevronLeft aria-hidden="true" />}</button>
          <div className="console-control-stack">
            <label className="field"><span>Campaign</span><select aria-label="Campaign" value={campaignId} disabled={unfinished || (isSetter && (campaigns.data?.campaigns?.length || 0) <= 1)} onChange={(event) => { setCampaignId(event.target.value); setSelectedId("") }}><option value="">{sheet || "No campaign"}</option>{(campaigns.data?.campaigns || []).filter((campaign) => campaign.status !== "archived").map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name} ({campaign.progress?.todayCalls || 0}/{campaign.progress?.dailyTarget || campaign.dailyTarget || 0} today)</option>)}</select></label>
            <p className="console-campaign-summary">{campaignSummary}</p>
            <label className="field"><span>Sheet</span><select aria-label="Sheet" value={sheet} disabled={unfinished || Boolean(campaignId) || isSetter} onChange={(event) => { setSheet(event.target.value); setSelectedId("") }}>{(config.data?.sheets || []).map((item) => <option key={item.name} value={item.name}>{item.name} ({item.callableCount || 0})</option>)}</select></label>
            <label className="field console-search-field"><span>Search</span><Search aria-hidden="true" /><input type="search" value={search} placeholder="Search company, phone, city…" onChange={(event) => setSearch(event.target.value)} /></label>
            {!isSetter ? <label className="console-toggle"><input type="checkbox" checked={searchAllSheets} disabled={Boolean(campaignId)} onChange={(event) => setSearchAllSheets(event.target.checked)} /><span>Search across all sheets</span></label> : null}
            <div className="console-queue-mode-row"><label className="field"><span>Queue</span><select value={queueMode} onChange={(event) => setQueueMode(event.target.value)}><option value="active">Active leads</option><option value="fresh">Fresh only</option><option value="callbacks">Callbacks</option><option value="all">All leads</option></select></label><button type="button" aria-label="Advanced queue filters" aria-expanded={advancedOpen} onClick={() => setAdvancedOpen((value) => !value)}><Filter aria-hidden="true" /></button></div>
            {!isSetter ? <div className="console-source-tabs"><button className={queueSource === "sheet" ? "active" : ""} type="button" onClick={() => { setQueueSource("sheet"); setPhoneOverride("") }}>Sheet</button><button className={queueSource === "manual" ? "active" : ""} type="button" onClick={() => setQueueSource("manual")}>Manual</button></div> : null}
            {queueSource === "manual" ? <div className="console-manual"><label className="field"><span>Manual phone</span><input type="tel" value={manualPhone} placeholder="+44…" onChange={(event) => setManualPhone(event.target.value)} /></label><button className="secondary-btn" type="button" onClick={useManualPhone}>Use number</button></div> : null}
            <div className={`console-advanced-controls${advancedOpen ? "" : " hidden"}`}><div className="console-sort-row"><label className="field"><span>Sort by</span><select value={sortBy} onChange={(event) => setSortBy(event.target.value)}><option value="row">Sheet order</option><option value="reviews">Reviews</option><option value="rating">Rating</option><option value="business">Business</option><option value="city">City</option></select></label><label className="field"><span>Order</span><select value={sortDir} onChange={(event) => setSortDir(event.target.value)}><option value="desc">Highest first</option><option value="asc">Lowest first</option></select></label></div><label className="console-toggle"><input type="checkbox" checked={dmOnly} onChange={(event) => setDmOnly(event.target.checked)} /><span>Only leads with decision maker name</span></label><label className="console-toggle"><input type="checkbox" checked={autoRecord} onChange={(event) => setAutoRecord(event.target.checked)} /><span>Record 5s after Call</span></label></div>
          </div>
          <div className="console-queue-count"><span>Leads in queue</span><strong>{filtered.length}</strong></div>
          <div className="console-lead-list">{queue.isPending ? <div className="console-empty">Loading queue…</div> : null}{!queue.isPending && !filtered.length ? <div className="console-empty">No leads match current queue.</div> : null}{filtered.slice(0, 350).map((item) => { const itemState = queue.data?.leadState[item.id] || {}; return <button key={item.id} className={`console-lead-row${item.id === lead?.id ? " active" : ""}`} type="button" onClick={() => { void selectLead(item.id) }}><span><strong>{item.businessName || "Unnamed lead"}</strong><small>{item.phone || item.category || `Row ${item.rowNumber}`}</small></span><em className={itemState.terminal ? "terminal" : ""}>{itemState.lastOutcomeLabel || itemState.lastOutcome || "New"}</em></button> })}</div>
          <div className="console-queue-footer"><span>{filtered.length ? `1-${Math.min(8, filtered.length)} of ${filtered.length}` : "0-0 of 0"}</span><div><button type="button" aria-label="Scroll queue up" onClick={() => document.querySelector(".console-lead-list")?.scrollBy({ top: -240, behavior: "smooth" })}><ChevronUp aria-hidden="true" /></button><button type="button" aria-label="Scroll queue down" onClick={() => document.querySelector(".console-lead-list")?.scrollBy({ top: 240, behavior: "smooth" })}><ChevronDown aria-hidden="true" /></button></div></div>
        </aside>

        <section className="console-call-column">
          {error ? <div className="error-box console-recovery" role="alert"><span>{error}</span>{failedUpload ? <button className="secondary-btn compact-btn" type="button" disabled={recordingSaving} onClick={() => { void retryRecordingUpload() }}><RotateCcw />Retry recording save</button> : null}</div> : null}
          <article className="console-lead-card">
            <div className="console-lead-pager"><span>{filtered.length ? `${selectedIndex + 1} / ${filtered.length}` : "0 / 0"}</span><div><button type="button" aria-label="Previous lead" disabled={!lead || selectedIndex === 0 || savingAttempt} onClick={() => { void move(-1) }}><ChevronLeft /></button><button type="button" aria-label="Next lead" disabled={!lead || selectedIndex >= filtered.length - 1 || savingAttempt} onClick={() => { void move(1) }}><ChevronRight /></button></div></div>
            <div className="console-lead-chip"><span>Active</span><small>{lead ? `${lead.sheetName || sheet} · Row ${lead.rowNumber || "-"}` : "No lead selected"}</small></div>
            <div className="console-lead-title"><h2>{lead?.businessName || (isSetter && !campaignId ? "No campaign assigned" : "No leads in queue")}</h2><div className="console-lead-score"><span>Lead score</span><strong>{lead?.priority?.score ?? "-"}</strong></div></div>
            <dl className="console-lead-details">
              <div><dt>Decision maker</dt><dd><span>{dm ? [dm.name, dm.role ? `(${dm.role})` : ""].filter(Boolean).join(" ") : "-"}</span><button type="button" disabled={dms.length <= 1} onClick={cycleDm}>{dms.length ? `${shownDmIndex + 1}/${dms.length}` : "0/0"}</button></dd></div>
              <div><dt>Phone</dt><dd><span className="mono-value">{phoneOverride || phones[shownPhoneIndex]?.value || "-"}</span><button type="button" disabled={phones.length <= 1} onClick={cyclePhone}>{phones.length ? `${shownPhoneIndex + 1}/${phones.length}` : "0/0"}</button></dd></div>
              <div><dt>Reviews</dt><dd>{reviewCount !== undefined ? `${reviewCount} review${Number(reviewCount) === 1 ? "" : "s"}` : "-"}</dd></div>
              <div><dt>Rating</dt><dd>{rating !== undefined ? `${rating} rating` : "-"}</dd></div>
              <div className="wide"><dt>Address</dt><dd>{lead?.address || "-"}</dd></div>
            </dl>
            <div className="console-lead-links">{lead?.website ? <a href={lead.website} target="_blank" rel="noreferrer"><ExternalLink /> Website</a> : null}{lead?.googleMapsUrl ? <a href={lead.googleMapsUrl} target="_blank" rel="noreferrer"><MapPin /> Google Maps</a> : null}<button type="button" onClick={() => setHistoryOpen(true)}>More info</button></div>
            <section className="console-lead-history-summary"><div><span>History</span><strong>{history.filter((log) => log.outcome !== "skipped").length} calls</strong></div><p><span>{latestHistory?.outcomeLabel || OUTCOME_LABELS[latestHistory?.outcome || ""] || "No prior attempts"}</span><span>{current.callbackAt ? `Callback ${formatDateTime(current.callbackAt)}` : "No callback set"}</span><span>{latestHistory?.createdAt ? `Last called ${formatDateTime(latestHistory.createdAt)}` : "Not called yet"}</span></p></section>
          </article>

          <section className="console-call-controls">
            <div className="console-call-head"><span>Call controls</span><label><span>Platform</span><select aria-label="Calling platform" value={provider} onChange={(event) => setProvider(event.target.value)}><option value="zoom">Zoom Phone</option><option value="quo">Quo</option></select></label><div role="status">{status}</div></div>
            <div className="console-action-row">
              <button className="secondary-btn" type="button" disabled={!lead || armed || recording || recordingSaving} onClick={() => { void armRecorder() }}><Square />{armed ? "Recorder Armed" : "Arm Recorder"}</button>
              <button className="primary-btn" type="button" disabled={!lead || callActive || savingAttempt} onClick={() => launchCall()}><Phone />Call {provider === "quo" ? "Quo" : "Zoom"}</button>
              <div className={`console-recorder-state ${recorderLabel.toLowerCase()}`}><span className="record-dot" />{recorderLabel}</div>
              <button className="secondary-btn" type="button" disabled={!lead || (!callActive && !recording && !recordingScheduled)} onClick={() => { void endAttempt() }}>End Attempt</button>
              <button className="primary-btn" type="button" disabled={!lead || savingAttempt} onClick={() => { void callNext() }}>Call Next Lead</button>
            </div>
          </section>

          <section className="console-outcome-panel">
            <div className="console-outcome-head"><div><span>Select outcome</span><strong>{selectedOutcome ? OUTCOME_LABELS[selectedOutcome] || selectedOutcome : "No outcome selected"}</strong></div><div>{outcomeDirty ? <button className="primary-btn compact-btn" type="button" disabled={savingAttempt || Boolean(failedUpload)} onClick={() => { void saveAttempt() }}>{savingAttempt ? "Saving…" : "Save attempt"}</button> : null}<button className="ghost-btn compact-btn" type="button" disabled={!selectedOutcome || savingAttempt} onClick={() => { setSelectedOutcome(""); setOutcomeDirty(false); setCallbackAt(""); setMeetingAt(""); setStatus("Outcome cleared. Notes were kept.") }}>Clear</button></div></div>
            <div className="console-outcome-workflow">
              <div className="console-outcome-picker"><div className="console-outcome-branches" aria-label="Outcome branch">{OUTCOME_GROUPS.map((group) => <button key={group.id} className={outcomeGroup === group.id ? "active" : ""} type="button" aria-pressed={outcomeGroup === group.id} onClick={() => { setOutcomeGroup(group.id); if (selectedOutcome && outcomeBranch(selectedOutcome) !== group.id) { setSelectedOutcome(""); setOutcomeDirty(false); setCallbackAt(""); setMeetingAt("") } }}>{group.label}</button>)}</div><div className="console-outcome-options"><span>{shownGroup.label}</span>{shownGroup.outcomes.map(([value, label]) => <button key={value} className={`${selectedOutcome === value ? "selected " : ""}${CALLBACK_OUTCOMES.has(value) ? "callback" : TERMINAL_OUTCOMES.has(value) ? "negative" : ""}`} type="button" disabled={!lead || savingAttempt} onClick={() => { void chooseOutcome(value) }}>{label}</button>)}</div></div>
              <div className="console-notes-panel">
                <label className="field"><span>Call notes</span><textarea className={largeNotes ? "large-note-text" : ""} rows={6} value={notes} placeholder="Objections, pains, next step" onChange={(event) => { setNotes(event.target.value); setNotesTouched(true) }} /></label>
                <div className="console-notes-toolbar"><button type="button" className={largeNotes ? "active" : ""} onClick={() => setLargeNotes((value) => !value)}>Tt</button><button type="button" onClick={insertBullet}><List />List</button><button type="button" onClick={() => attachmentInputRef.current?.click()}><Paperclip />Attach</button><input ref={attachmentInputRef} className="sr-only" type="file" onChange={(event) => { attachReference(event.target.files?.[0]); event.target.value = "" }} /><strong>Saved with attempt</strong></div>
                {attachmentName ? <div className="console-attachment">Attached reference: {attachmentName}</div> : null}
                <div className={`console-recording-status${failedUpload ? " warning" : ""}`}><span>{recordingStatus}</span>{activeRecording?.recordingId ? <audio controls preload="metadata" src={`/api/recording-audio?recordingId=${encodeURIComponent(activeRecording.recordingId)}`} /> : null}</div>
                {CALLBACK_OUTCOMES.has(selectedOutcome) || MEETING_OUTCOMES.has(selectedOutcome) ? <aside className="console-followup">
                  <div><span>Follow-up</span><strong>{MEETING_OUTCOMES.has(selectedOutcome) ? "Log booked slot" : "Schedule next touch"}</strong></div>
                  {CALLBACK_OUTCOMES.has(selectedOutcome) ? <><label className="field"><span>Callback date and time</span><input type="datetime-local" value={callbackAt} onChange={(event) => setCallbackAt(event.target.value)} /></label><label className="field"><span>Callback timezone</span><input value={callbackTimezone} onChange={(event) => setCallbackTimezone(event.target.value)} /></label><label className="field"><span>Callback reason</span><input value={callbackReason} placeholder="Manager unavailable, asked to call later…" onChange={(event) => setCallbackReason(event.target.value)} /></label></> : null}
                  {MEETING_OUTCOMES.has(selectedOutcome) ? <><label className="field"><span>Meeting date and time</span><input type="datetime-local" value={meetingAt} onChange={(event) => setMeetingAt(event.target.value)} /></label><label className="field"><span>Meeting note</span><input value={meetingNote} placeholder="Decision maker, calendar owner, booking context…" onChange={(event) => setMeetingNote(event.target.value)} /></label></> : null}
                  <button className="primary-btn" type="button" disabled={savingAttempt} onClick={() => { void saveFollowup() }}>{savingAttempt ? "Saving…" : MEETING_OUTCOMES.has(selectedOutcome) ? "Save meeting" : "Save follow-up"}</button>
                </aside> : null}
              </div>
            </div>
          </section>
        </section>

        <aside className="console-performance-rail">
          <div className="console-performance-head"><div><h2>Performance</h2><span>{performance.isPending ? "Loading period" : `${performanceStats[0][1]} calls logged`}</span></div><div><select aria-label="Stats period" value={statsRange} onChange={(event) => setStatsRange(event.target.value)}><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="this_week">This week</option><option value="last_week">Last week</option><option value="all">All time</option></select><button type="button" aria-label="Refresh performance" title="Refresh performance" disabled={performance.isFetching} onClick={() => { void performance.refetch() }}><RefreshCw aria-hidden="true" /></button></div></div>
          {performance.error ? <div className="console-rail-error" role="alert">{performance.error.message}</div> : null}
          <div className="console-performance-grid">{performanceStats.map(([label, value, helper]) => <div className="console-stat" key={label}><span>{label}</span><strong>{value}</strong><small>{helper}</small></div>)}</div>
          <section className="console-funnel"><div className="console-rail-section-head"><span>Funnel</span><a href="/kpis">Open KPIs</a></div>{funnel.map(([label, value, base]) => <div className="console-funnel-row" key={label}><span>{label}</span><strong>{value}</strong><div><i style={{ width: `${base ? Math.max(3, Math.min(100, (value / base) * 100)) : 0}%` }} /></div><small>{label === "Total calls" ? "100%" : percent(value, base)}</small></div>)}</section>
          <section className="console-progress"><span>Session progress</span><strong>Goal: {target} calls</strong><div><i style={{ width: `${Math.min(100, ((Number(kpis.totalCalls) || 0) / Math.max(1, target)) * 100)}%` }} /></div><small>{Number(kpis.totalCalls) || 0} / {target}</small></section>
          <section className="console-system-status"><span>System status</span><div><strong>Recording</strong><small>{recorderLabel}</small></div><div><strong>Transcription</strong><small>{activeRecording?.recordingId ? "Queued after save" : "Waiting for clip"}</small></div><div><strong>Console</strong><small>{error ? "Needs attention" : status}</small></div></section>
          <section className="console-outcome-mix"><div className="console-rail-section-head"><span>Outcome mix</span><a href="/logs">Open logs</a></div>{outcomeMix.length ? outcomeMix.slice(0, 8).map((item) => <div key={item.name || item.label}><span>{item.label || item.name || "Unknown"}</span><strong>{Number(item.count) || 0}</strong></div>) : <p>No outcomes in this period.</p>}</section>
        </aside>
      </section>

      {historyOpen ? <div className="console-history-modal" role="dialog" aria-modal="true" aria-labelledby="console-history-title"><button className="console-history-backdrop" type="button" aria-label="Close history" onClick={() => setHistoryOpen(false)} /><section><header><div><span>Lead activity</span><h2 id="console-history-title">{lead?.businessName || "Lead history"}</h2><p>{lead ? `${lead.sheetName || "-"} · Row ${lead.rowNumber || "-"}` : "No lead selected"}</p></div><button className="secondary-btn compact-btn" type="button" onClick={() => setHistoryOpen(false)}>Close</button></header><div className="console-history-metrics"><div><span>Attempts</span><strong>{history.filter((log) => log.outcome !== "skipped").length}</strong></div><div><span>Latest outcome</span><strong>{latestHistory?.outcomeLabel || OUTCOME_LABELS[latestHistory?.outcome || ""] || "-"}</strong></div><div><span>Callback</span><strong>{current.callbackAt ? formatDateTime(current.callbackAt) : "Not set"}</strong></div></div><div className="console-history-list">{!history.length ? <div className="console-history-empty">No previous attempts for this lead.</div> : history.map((log, index) => <article key={log.id || `${log.createdAt}-${index}`}><div><strong>Attempt {history.length - index}</strong><span>{log.outcomeLabel || OUTCOME_LABELS[log.outcome || ""] || log.outcome || "-"}</span></div><dl><div><dt>Time</dt><dd>{formatDateTime(log.createdAt)}</dd></div><div><dt>Duration</dt><dd>{formatTimer(Number(log.durationSec) || 0)}</dd></div></dl><p>{log.notes || "No notes."}</p>{log.callbackAt || log.meetingAt ? <small>{[log.callbackAt ? `Callback: ${formatDateTime(log.callbackAt)}` : "", log.meetingAt ? `Meeting: ${formatDateTime(log.meetingAt)}` : ""].filter(Boolean).join(" · ")}</small> : null}{log.recordingId ? <a href={`/api/recording-audio?recordingId=${encodeURIComponent(log.recordingId)}`} target="_blank" rel="noreferrer">Open recording</a> : null}</article>)}</div></section></div> : null}
    </div>
  )
}
