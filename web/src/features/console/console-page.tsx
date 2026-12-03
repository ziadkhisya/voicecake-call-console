import { useEffect, useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Building2, CalendarCheck2, CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock3, ExternalLink, Filter, Globe2, List, MapPin, Megaphone, Paperclip, Phone, PhoneCall, PhoneForwarded, PhoneIncoming, RefreshCw, RotateCcw, Search, ShieldCheck, Sparkles, Square, Star, Target, UserRound, UserRoundCheck } from "lucide-react"
import { useSearchParams } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldLabel } from "@/components/ui/field"
import { Label } from "@/components/ui/label"
import { Radio, RadioGroup } from "@/components/ui/radio-group"
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetDescription, SheetHeader, SheetPanel, SheetPopup, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { useHoldSession } from "@/features/auth/tab-session"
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
const JOURNEY_STAGES = [
  { id: "connection", label: "Connection", prompt: "What happened when the number was dialed?", outcomes: [
    ["not_called", "Not called", "Attempt has not been placed yet."], ["no_answer", "No answer", "The call rang without an answer."],
    ["voicemail", "Voicemail / answer machine", "The call reached a recorded mailbox."], ["hung_up_disconnected", "Hung up / disconnected", "The call ended before a conversation."],
    ["connection_issue_call_failed", "Connection issue / call failed", "The provider could not complete the call."], ["wrong_number", "Wrong number", "The number belongs to someone else."],
    ["number_not_in_service", "Number not in service", "The carrier reports an inactive number."], ["bad_lead_no_contact_path", "Bad lead / no contact path", "No usable route to this business remains."],
    ["duplicate_remove", "Duplicate / remove", "This lead duplicates another record."], ["dnc", "Do not call", "The contact requested no further calls."],
  ] },
  { id: "gatekeeper", label: "Gatekeeper", prompt: "How did the gatekeeper handle the call?", outcomes: [
    ["gatekeeper_blocked_no_transfer", "Blocked / no transfer", "Gatekeeper would not transfer."], ["gatekeeper_dm_unavailable", "DM unavailable", "Decision maker was not available."],
    ["gatekeeper_transferred_dm_not_reached", "Transferred / DM not reached", "Transferred but did not reach the decision maker."], ["gatekeeper_callback_time_given", "Callback time given", "Gatekeeper provided a callback time."],
    ["gatekeeper_email_given", "Email / send info", "Collect email or send information."], ["gatekeeper_message_taken", "Message taken", "Gatekeeper took a message for the decision maker."],
    ["ivr_phone_tree_blocked", "IVR / phone tree blocked", "Automated routing prevented access."], ["asked_call_head_office", "Call head office", "Contact directed the call to a main office."],
  ] },
  { id: "decision_maker", label: "Decision maker", prompt: "What happened after reaching the decision maker?", outcomes: [
    ["wrong_dm_name", "Wrong decision maker", "Contact is not the correct decision maker."], ["dm_reached_no_pitch", "Reached — no pitch", "Conversation ended before the pitch."],
    ["not_interested_before_pitch", "Not interested — pre-pitch", "Decision maker declined before the pitch."], ["dm_reached_busy_callback", "Busy / call back", "Decision maker asked for another time."],
    ["dm_reached_wants_email_info", "Wants email / info first", "Decision maker requested written information."], ["dm_reached_internal_review", "Needs internal review", "A partner or team must review first."],
    ["callback", "Callback", "Schedule a specific next touch."],
  ] },
  { id: "pitch", label: "Pitch", prompt: "How did the pitch land?", outcomes: [
    ["not_interested_after_pitch", "Not interested — post-pitch", "Decision maker declined after hearing the pitch."], ["dm_reached_already_has_solution", "Already has solution", "An existing solution covers the need."],
    ["dm_reached_already_has_good_ai", "Already has good AI", "Current AI setup is satisfactory."], ["dm_reached_ai_skeptical", "AI skeptical", "Decision maker objected to an AI approach."],
    ["dm_reached_bad_fit", "Bad fit / too small", "Business is not a viable fit."],
  ] },
  { id: "resonance", label: "Resonance", prompt: "Did the value resonate?", outcomes: [
    ["resonated_not_booked", "Resonated — not booked", "Interest was clear, but no meeting was booked."],
  ] },
  { id: "booking", label: "Booking", prompt: "Was a discovery meeting secured?", outcomes: [
    ["demo_discovery_booked", "Demo / discovery booked", "A meeting date and time were agreed."],
  ] },
] as const
const OUTCOME_LABELS = Object.fromEntries(JOURNEY_STAGES.flatMap((stage) => stage.outcomes.map(([value, label]) => [value, label]))) as Record<string, string>

type SelectOption = { label: string; value: string }

function ConsoleSelect({ label, value, options, disabled, popupClassName, alignItemWithTrigger = true, onValueChange }: { label: string; value: string; options: SelectOption[]; disabled?: boolean; popupClassName?: string; alignItemWithTrigger?: boolean; onValueChange: (value: string) => void }) {
  return (
    <Field className="console-field">
      <FieldLabel>{label}</FieldLabel>
      <Select items={options} value={value} disabled={disabled} onValueChange={(next) => onValueChange(String(next || ""))}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectPopup className={popupClassName} alignItemWithTrigger={alignItemWithTrigger}>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectPopup>
      </Select>
    </Field>
  )
}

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
  return JOURNEY_STAGES.find((stage) => stage.outcomes.some(([value]) => value === outcome))?.id || "connection"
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
  const [params, setParams] = useSearchParams()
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
  // Never idle-sign-out while a call is being recorded or its audio is uploading.
  useHoldSession(recording || recordingSaving)
  const [activeRecording, setActiveRecording] = useState<Recording | null>(null)
  const [failedUpload, setFailedUpload] = useState<FailedUpload | null>(null)
  const [callActive, setCallActive] = useState(false)
  const [attemptEnded, setAttemptEnded] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [selectedOutcome, setSelectedOutcome] = useState("")
  const [outcomeGroup, setOutcomeGroup] = useState("connection")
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
  const [queuePage, setQueuePage] = useState(0)
  const [advancedOpen, setAdvancedOpen] = useState(true)
  const [notesTab, setNotesTab] = useState("notes")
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
  const queuePageSize = 8
  const queuePageCount = Math.max(1, Math.ceil(filtered.length / queuePageSize))
  const safeQueuePage = Math.min(queuePage, queuePageCount - 1)
  const queuePageItems = filtered.slice(safeQueuePage * queuePageSize, (safeQueuePage + 1) * queuePageSize)
  const queueNext = filtered.slice(selectedIndex + 1, selectedIndex + 3)
  const queueLater = queuePageItems.filter((item) => item.id !== lead?.id && !queueNext.some((next) => next.id === item.id))

  useEffect(() => {
    if (!filtered.length && !queueLeads.some((item) => item.id === selectedId)) setSelectedId("")
    else if (!filtered.some((item) => item.id === selectedId) && !queueLeads.some((item) => item.id === selectedId)) setSelectedId(filtered[0].id)
  }, [filtered, queueLeads, selectedId])

  useEffect(() => {
    if (matchedIndex >= 0) setQueuePage(Math.floor(matchedIndex / queuePageSize))
  }, [matchedIndex])

  useEffect(() => {
    setQueuePage(0)
  }, [campaignId, dmOnly, queueMode, search, searchAllSheets, sheet, sortBy, sortDir])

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
    setNotesTab("notes")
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
    setOutcomeGroup("connection")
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
    setOutcomeGroup("connection")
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
    if (CALLBACK_OUTCOMES.has(outcome) || MEETING_OUTCOMES.has(outcome)) setNotesTab("followup")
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

  function setFollowupDate(value: string) {
    const currentValue = MEETING_OUTCOMES.has(selectedOutcome) ? meetingAt : callbackAt
    const next = `${value}T${currentValue.slice(11, 16) || "09:00"}`
    if (MEETING_OUTCOMES.has(selectedOutcome)) setMeetingAt(next)
    else setCallbackAt(next)
  }

  function setFollowupTime(value: string) {
    const currentValue = MEETING_OUTCOMES.has(selectedOutcome) ? meetingAt : callbackAt
    const next = `${currentValue.slice(0, 10) || localDate(new Date())}T${value}`
    if (MEETING_OUTCOMES.has(selectedOutcome)) setMeetingAt(next)
    else setCallbackAt(next)
  }

  function setFollowupReason(value: string) {
    if (MEETING_OUTCOMES.has(selectedOutcome)) setMeetingNote(value)
    else setCallbackReason(value)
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

  function closeTool() {
    setParams((currentParams) => {
      const next = new URLSearchParams(currentParams)
      next.delete("tool")
      return next
    }, { replace: true })
  }

  // oxlint-disable react-hooks/exhaustive-deps -- Deep-link autocall is intentionally one-shot.
  useEffect(() => {
    if (params.get("autocall") !== "1" || autoCallHandled || !lead || (linkedLeadId && lead.id !== linkedLeadId) || !activePhone) return
    setAutoCallHandled(true)
    launchCall()
  }, [activePhone, autoCallHandled, lead, linkedLeadId, params])
  // oxlint-enable react-hooks/exhaustive-deps

  if (config.isPending || campaigns.isPending) return <div className="console-state-shell" aria-label="Loading Console"><div className="console-state-grid"><Skeleton /><Skeleton /><Skeleton /></div></div>
  if (config.error || campaigns.error) return <div className="console-state-shell console-state-error" role="alert"><strong>Console couldn’t load</strong><p>{(config.error || campaigns.error)?.message}</p><Button variant="outline" onClick={() => { void Promise.all([config.refetch(), campaigns.refetch()]) }}><RotateCcw />Retry</Button></div>

  const progress = activeCampaign?.progress || {}
  const campaignSummary = activeCampaign ? `${activeCampaign.name}: ${progress.todayCalls || 0}/${progress.dailyTarget || activeCampaign.dailyTarget || 0} today, ${progress.todayRemaining || 0} left. ${progress.totalCalls || 0} total calls logged.` : isSetter ? "No active campaign is assigned. Ask manager to assign your queue." : "No campaign selected. Sheet queue mode is active."
  const dm = dms[shownDmIndex]
  const reviewCount = lead?.reviewCount == null || ["", "null", "none", "nan"].includes(String(lead.reviewCount).trim().toLowerCase())
    ? undefined
    : lead.reviewCount
  const rating = [lead?.ratingNumber, lead?.googleRating, lead?.averageRating, lead?.yelpRating].find((value) => value !== "" && value !== undefined && value !== null)
  const latestHistory = history[0]
  const recorderLabel = recordingSaving ? "Saving" : recording ? "Recording" : recordingScheduled ? "Queued" : armed ? "Armed" : "Off"
  const recordingStatus = failedUpload ? failedUpload.message : recordingSaving ? "Saving recording" : recording ? "Recording current attempt" : recordingScheduled ? "Recording will start 5s after call launch." : armed ? "Recorder armed. Stay on Console while calling." : "Arm recorder once, choose Entire screen, and enable system audio."
  const shownStage = JOURNEY_STAGES.find((stage) => stage.id === outcomeGroup) || JOURNEY_STAGES[0]
  const journeyIndex = Math.max(0, JOURNEY_STAGES.findIndex((stage) => stage.id === shownStage.id))
  const followupValid = Boolean(selectedOutcome)
    && (!CALLBACK_OUTCOMES.has(selectedOutcome) || Boolean(callbackAt))
    && (!MEETING_OUTCOMES.has(selectedOutcome) || Boolean(meetingAt))
  const kpis = performance.data?.summary || {}
  const outcomeMix = performance.data?.breakdowns?.outcomes || []
  const gatekeepers = Number(kpis.gatekeepers) || outcomeMix.filter((item) => String(item.name || item.label || "").toLowerCase().includes("gatekeeper")).reduce((sum, item) => sum + Number(item.count || 0), 0)
  const performanceStats = [
    { label: "Calls", value: Number(kpis.totalCalls) || 0, icon: PhoneCall },
    { label: "Responses", value: Number(kpis.responses) || 0, icon: PhoneIncoming },
    { label: "DM reached", value: Number(kpis.dmReached) || 0, icon: UserRoundCheck },
    { label: "Pitched", value: Number(kpis.pitched) || 0, icon: Megaphone },
    { label: "Resonated", value: Number(kpis.resonated) || 0, icon: Sparkles },
    { label: "Booked", value: Number(kpis.booked) || 0, icon: CalendarCheck2 },
    { label: "Callbacks", value: Number(kpis.callbacks) || 0, icon: PhoneForwarded },
    { label: "Gatekeepers", value: gatekeepers, icon: ShieldCheck },
  ] as const
  const funnel = [
    ["Calls", Number(kpis.totalCalls) || 0, Number(kpis.totalCalls) || 0],
    ["Responses", Number(kpis.responses) || 0, Number(kpis.totalCalls) || 0],
    ["DM reached", Number(kpis.dmReached) || 0, Number(kpis.responses) || 0],
    ["Pitched", Number(kpis.pitched) || 0, Number(kpis.dmReached) || 0],
    ["Resonated", Number(kpis.resonated) || 0, Number(kpis.pitched) || 0],
    ["Booked", Number(kpis.booked) || 0, Number(kpis.pitched) || 0],
  ] as const
  const target = Number(progress.dailyTarget || activeCampaign?.dailyTarget || 200)
  const totalOutcomes = outcomeMix.reduce((sum, item) => sum + Number(item.count || 0), 0)
  const mixCount = (matches: (name: string) => boolean) => outcomeMix.reduce((sum, item) => sum + (matches(String(item.name || item.label || "").toLowerCase()) ? Number(item.count || 0) : 0), 0)
  const outcomeSummary = [
    ["Booked", mixCount((name) => name.includes("booked"))],
    ["Callbacks set", mixCount((name) => name.includes("callback"))],
    ["Not interested", mixCount((name) => name.includes("not interested"))],
    ["No answer", mixCount((name) => name.includes("no answer"))],
  ] as const
  const outcomeScale = Math.max(1, totalOutcomes)
  const bookedEnd = (outcomeSummary[0][1] / outcomeScale) * 100
  const callbacksEnd = bookedEnd + (outcomeSummary[1][1] / outcomeScale) * 100
  const notInterestedEnd = callbacksEnd + (outcomeSummary[2][1] / outcomeScale) * 100
  const noAnswerEnd = notInterestedEnd + (outcomeSummary[3][1] / outcomeScale) * 100
  const outcomeDonut = totalOutcomes ? `conic-gradient(var(--console-chart-1) 0 ${bookedEnd}%,var(--console-chart-2) ${bookedEnd}% ${callbacksEnd}%,var(--console-chart-3) ${callbacksEnd}% ${notInterestedEnd}%,var(--console-chart-4) ${notInterestedEnd}% ${noAnswerEnd}%,var(--console-chart-5) ${noAnswerEnd}% 100%)` : "var(--console-border)"
  const outcomeDonutLabel = `Outcome distribution. Booked ${percent(outcomeSummary[0][1], totalOutcomes)} (${outcomeSummary[0][1]}), callbacks set ${percent(outcomeSummary[1][1], totalOutcomes)} (${outcomeSummary[1][1]}), not interested ${percent(outcomeSummary[2][1], totalOutcomes)} (${outcomeSummary[2][1]}), no answer ${percent(outcomeSummary[3][1], totalOutcomes)} (${outcomeSummary[3][1]})`
  const renderQueueLead = (item: Lead) => {
    const itemState = queue.data?.leadState[item.id] || {}
    return (
      <button key={item.id} className={`console-lead-row${item.id === lead?.id ? " active" : ""}`} type="button" onClick={() => { void selectLead(item.id) }}>
        <span><strong>{item.businessName || "Unnamed lead"}</strong><small>{item.phone || item.category || `Row ${item.rowNumber}`}</small></span>
        <em className={itemState.terminal ? "terminal" : ""}>{itemState.lastOutcomeLabel || itemState.lastOutcome || "New"}</em>
      </button>
    )
  }

  return (
    <div className="console-shell">
      <section className={`console-workspace${queueCollapsed ? " queue-collapsed" : ""}`}>
        <aside className="console-queue-panel" aria-label="Calling runway">
          <div className="console-runway-head"><Button variant="outline" size="icon" aria-label={queueCollapsed ? "Expand calling runway" : "Collapse calling runway"} aria-expanded={!queueCollapsed} onClick={toggleQueue}>{queueCollapsed ? <ChevronRight aria-hidden="true" /> : <ChevronLeft aria-hidden="true" />}</Button>{!queueCollapsed ? <div><span>Calling runway</span><strong>{filtered.length} leads</strong></div> : null}</div>
          {queueCollapsed ? <div className="console-runway-rail"><div className="console-rail-count"><span>Queue</span><strong>{filtered.length}</strong></div>{filtered.slice(selectedIndex, selectedIndex + 3).map((item) => <button key={item.id} type="button" aria-label={`Select ${item.businessName || "lead"}`} onClick={() => { void selectLead(item.id) }}><span>{(item.businessName || "?").slice(0, 2).toUpperCase()}</span><i className={item.id === lead?.id ? "active" : ""} /></button>)}<div className="console-rail-nav"><Button variant="ghost" size="icon-xs" aria-label="Previous lead" disabled={!lead || selectedIndex === 0} onClick={() => { void move(-1) }}><ChevronUp /></Button><Button variant="ghost" size="icon-xs" aria-label="Next lead" disabled={!lead || selectedIndex >= filtered.length - 1} onClick={() => { void move(1) }}><ChevronDown /></Button></div></div> : null}
          <div className="console-control-stack">
            <ConsoleSelect label="Campaign" value={campaignId} disabled={unfinished || (isSetter && (campaigns.data?.campaigns?.length || 0) <= 1)} onValueChange={(value) => { setCampaignId(value); setSelectedId("") }} options={[{ value: "", label: sheet || "No campaign" }, ...(campaigns.data?.campaigns || []).filter((campaign) => campaign.status !== "archived").map((campaign) => ({ value: campaign.id, label: `${campaign.name} (${campaign.progress?.todayCalls || 0}/${campaign.progress?.dailyTarget || campaign.dailyTarget || 0} today)` }))]} />
            <p className="console-campaign-summary">{campaignSummary}</p>
            <ConsoleSelect label="Sheet" value={sheet} disabled={unfinished || Boolean(campaignId) || isSetter} onValueChange={(value) => { setSheet(value); setSelectedId("") }} options={(config.data?.sheets || []).map((item) => ({ value: item.name, label: `${item.name} (${item.callableCount || 0})` }))} />
            <label className="field console-search-field"><span>Search</span><Search aria-hidden="true" /><input type="search" value={search} placeholder="Search company, phone, city…" onChange={(event) => setSearch(event.target.value)} /></label>
            {!isSetter ? <Label className="console-toggle"><Checkbox checked={searchAllSheets} disabled={Boolean(campaignId)} onCheckedChange={(checked) => setSearchAllSheets(Boolean(checked))} /><span>Search across all sheets</span></Label> : null}
            <div className="console-queue-mode-row"><ConsoleSelect label="Queue" value={queueMode} onValueChange={setQueueMode} options={[{ value: "active", label: "Active" }, { value: "fresh", label: "Fresh" }, { value: "callbacks", label: "Callbacks" }, { value: "all", label: "All" }]} /><Button variant="outline" size="icon" aria-label="Advanced queue filters" aria-expanded={advancedOpen} onClick={() => setAdvancedOpen((value) => !value)}><Filter aria-hidden="true" /></Button></div>
            {!isSetter ? <div className="console-source-tabs" role="group" aria-label="Calling source"><Button variant={queueSource === "sheet" ? "default" : "ghost"} size="sm" onClick={() => { setQueueSource("sheet"); setPhoneOverride("") }}>Sheet</Button><Button variant={queueSource === "manual" ? "default" : "ghost"} size="sm" onClick={() => setQueueSource("manual")}>Manual</Button></div> : null}
            {queueSource === "manual" ? <div className="console-manual"><label className="field"><span>Manual phone</span><input type="tel" value={manualPhone} placeholder="+44…" onChange={(event) => setManualPhone(event.target.value)} /></label><button className="secondary-btn" type="button" onClick={useManualPhone}>Use number</button></div> : null}
            <div className={`console-advanced-controls${advancedOpen ? "" : " hidden"}`}><div className="console-sort-row"><ConsoleSelect label="Sort" value={sortBy} onValueChange={setSortBy} options={[{ value: "row", label: "Sheet order" }, { value: "reviews", label: "Reviews" }, { value: "rating", label: "Rating" }, { value: "business", label: "Business" }, { value: "city", label: "City" }]} /><ConsoleSelect label="Order" value={sortDir} onValueChange={setSortDir} options={[{ value: "desc", label: "Highest first" }, { value: "asc", label: "Lowest first" }]} /></div><Label className="console-toggle"><Checkbox checked={dmOnly} onCheckedChange={(checked) => setDmOnly(Boolean(checked))} /><span>Only leads with decision-maker name</span></Label></div>
          </div>
          <div className="console-queue-count"><span>Leads in queue</span><strong>{filtered.length}</strong></div>
          <div className="console-lead-list">{queue.isPending ? <div className="console-empty">Loading queue…</div> : null}{!queue.isPending && !filtered.length ? <div className="console-empty">No leads match current queue.</div> : null}{lead && matchedIndex >= 0 ? <section><span className="console-queue-group-label">Now</span>{renderQueueLead(lead)}</section> : null}{queueNext.length ? <section><span className="console-queue-group-label">Next</span>{queueNext.map(renderQueueLead)}</section> : null}{queueLater.length ? <section><span className="console-queue-group-label">Later</span>{queueLater.map(renderQueueLead)}</section> : null}</div>
          <div className="console-queue-footer"><span>{filtered.length ? `${safeQueuePage * queuePageSize + 1}-${Math.min((safeQueuePage + 1) * queuePageSize, filtered.length)} of ${filtered.length}` : "0-0 of 0"}</span><div><Button variant="ghost" size="icon-xs" aria-label="Previous queue page" disabled={safeQueuePage === 0} onClick={() => setQueuePage((page) => Math.max(0, page - 1))}><ChevronLeft /></Button><Button variant="ghost" size="icon-xs" aria-label="Next queue page" disabled={safeQueuePage >= queuePageCount - 1} onClick={() => setQueuePage((page) => Math.min(queuePageCount - 1, page + 1))}><ChevronRight /></Button></div></div>
        </aside>

        <section className="console-call-column">
          {error ? <div className="error-box console-recovery" role="alert"><span>{error}</span>{failedUpload ? <button className="secondary-btn compact-btn" type="button" disabled={recordingSaving} onClick={() => { void retryRecordingUpload() }}><RotateCcw />Retry recording save</button> : null}</div> : null}
          <article className="console-lead-card">
            <div className="console-lead-pager"><span>{filtered.length ? `${selectedIndex + 1} / ${filtered.length}` : "0 / 0"}</span><div><Button variant="ghost" size="icon-sm" aria-label="Previous lead" disabled={!lead || selectedIndex === 0 || savingAttempt} onClick={() => { void move(-1) }}><ChevronLeft /></Button><Button variant="ghost" size="icon-sm" aria-label="Next lead" disabled={!lead || selectedIndex >= filtered.length - 1 || savingAttempt} onClick={() => { void move(1) }}><ChevronRight /></Button></div></div>
            <div className="console-lead-title"><div className="console-company-mark"><Building2 aria-hidden="true" /></div><div className="console-lead-identity"><h2>{lead?.businessName || (isSetter && !campaignId ? "No campaign assigned" : "No leads in queue")}</h2><p><UserRound aria-hidden="true" />{dm ? [dm.name, dm.role].filter(Boolean).join(" · ") : "No decision maker listed"}<Button variant="ghost" size="xs" disabled={dms.length <= 1} onClick={cycleDm}>{dms.length ? `${shownDmIndex + 1}/${dms.length}` : "0/0"}</Button></p></div><div className="console-lead-score"><span>Lead score</span><strong>{lead?.priority?.score ?? "-"}</strong></div></div>
            <dl className="console-lead-details">
              <div><dt>Phone</dt><dd><Phone aria-hidden="true" /><span className="mono-value">{phoneOverride || phones[shownPhoneIndex]?.value || "-"}</span><Button variant="ghost" size="xs" disabled={phones.length <= 1} onClick={cyclePhone}>{phones.length ? `${shownPhoneIndex + 1}/${phones.length}` : "0/0"}</Button></dd></div>
              <div><dt>Local time</dt><dd><Clock3 aria-hidden="true" /><span>-<small>{lead?.city || "Location unavailable"}</small></span></dd></div>
              <div><dt>Reviews</dt><dd>{reviewCount !== undefined ? `${reviewCount}` : "-"}</dd></div>
              <div><dt>Rating</dt><dd><Star aria-hidden="true" />{rating !== undefined ? `${rating}` : "-"}</dd></div>
              <div className="wide"><dt>Address</dt><dd><MapPin aria-hidden="true" /><span>{lead?.address || lead?.city || "-"}</span></dd></div>
              <div className="console-context-links"><dt>Business</dt><dd>{lead?.website ? <a href={lead.website} target="_blank" rel="noreferrer"><Globe2 />Website<ExternalLink /></a> : <span>Website unavailable</span>}{lead?.googleMapsUrl ? <a href={lead.googleMapsUrl} target="_blank" rel="noreferrer"><MapPin />Maps<ExternalLink /></a> : null}<button type="button" onClick={() => setHistoryOpen(true)}><Clock3 />History</button></dd></div>
            </dl>
          </article>

          <section className="console-call-controls">
            <div className="console-call-head"><span>Call controls</span><div role="status">{status}</div></div>
            <div className="console-action-row">
              <ConsoleSelect label="Provider" value={provider} onValueChange={setProvider} options={[{ value: "zoom", label: "Zoom Phone" }, { value: "quo", label: "Quo" }]} />
              <Button variant="outline" disabled={!lead || armed || recording || recordingSaving} onClick={() => { void armRecorder() }}><Square />{armed ? "Recorder armed" : "Arm recorder"}</Button>
              <Label className="console-auto-record"><Checkbox checked={autoRecord} onCheckedChange={(checked) => setAutoRecord(Boolean(checked))} /><span>Record 5 seconds after call</span></Label>
              <div className={`console-recorder-state ${recorderLabel.toLowerCase()}`}><span className="record-dot" />{recorderLabel}</div>
              <Button className="console-call-primary" disabled={!lead || callActive || savingAttempt} onClick={() => launchCall()}><Phone />Call lead</Button>
              <Button variant="outline" disabled={!lead || (!callActive && !recording && !recordingScheduled)} onClick={() => { void endAttempt() }}>End attempt</Button>
              <Button variant="outline" disabled={!lead || savingAttempt} onClick={() => { void callNext() }}>Call next</Button>
            </div>
          </section>

          <section className="console-outcome-panel">
            <div className="console-outcome-head"><div><span>Call journey</span><strong>{selectedOutcome ? OUTCOME_LABELS[selectedOutcome] : "Select stage, then exact outcome"}</strong></div><span>{journeyIndex + 1} / {JOURNEY_STAGES.length}</span></div>
            <div className="console-outcome-workflow">
              <div className="console-outcome-picker"><div className="console-journey-steps" aria-label="Call journey stages">{JOURNEY_STAGES.map((stage, index) => <Button key={stage.id} variant="ghost" className={`${index < journeyIndex ? "complete " : ""}${stage.id === shownStage.id ? "current" : ""}`} aria-current={stage.id === shownStage.id ? "step" : undefined} onClick={() => { setOutcomeGroup(stage.id); if (selectedOutcome && outcomeBranch(selectedOutcome) !== stage.id) { setSelectedOutcome(""); setOutcomeDirty(false); setCallbackAt(""); setMeetingAt("") } }}><i>{index < journeyIndex ? <Check aria-hidden="true" /> : index + 1}</i><span>{stage.label}</span></Button>)}</div><div className="console-stage-head"><h3>{shownStage.label} outcomes</h3><p>{shownStage.prompt}</p></div><RadioGroup className="console-outcome-grid" aria-label={`${shownStage.label} outcomes`} value={selectedOutcome} onValueChange={(value) => { void chooseOutcome(String(value)) }}>{shownStage.outcomes.map(([value, label, description]) => <Label className="console-outcome-tile" key={value}><Radio value={value} disabled={!lead || savingAttempt} /><span><strong>{label}</strong><small>{description}</small></span></Label>)}</RadioGroup><footer className="console-journey-actions"><Button variant="outline" disabled={journeyIndex === 0} onClick={() => setOutcomeGroup(JOURNEY_STAGES[journeyIndex - 1].id)}>Back</Button><Button disabled={journeyIndex === JOURNEY_STAGES.length - 1} onClick={() => setOutcomeGroup(JOURNEY_STAGES[Math.min(JOURNEY_STAGES.length - 1, journeyIndex + 1)].id)}>Next: {JOURNEY_STAGES[Math.min(JOURNEY_STAGES.length - 1, journeyIndex + 1)].label}<ChevronRight /></Button></footer></div>
              <section className="console-notes-panel"><Tabs value={notesTab} onValueChange={setNotesTab}><TabsList variant="underline"><TabsTab value="notes">Notes</TabsTab><TabsTab value="followup">Follow-up</TabsTab></TabsList><TabsPanel value="notes"><Field className="console-notes-field"><FieldLabel>Call notes</FieldLabel><Textarea className={largeNotes ? "large-note-text" : ""} rows={8} maxLength={500} value={notes} placeholder="Objections, pains, next step" onChange={(event) => { setNotes(event.target.value); setNotesTouched(true) }} /></Field><div className="console-notes-meta"><span>{notes.length} / 500</span><strong>{notesTouched ? "Draft kept locally" : current.lastOutcome ? "Saved" : "Not saved yet"}</strong></div><div className="console-notes-toolbar"><Button variant="ghost" size="xs" aria-pressed={largeNotes} onClick={() => setLargeNotes((value) => !value)}>Tt</Button><Button variant="ghost" size="xs" onClick={insertBullet}><List />List</Button><Button variant="ghost" size="xs" onClick={() => attachmentInputRef.current?.click()}><Paperclip />Attach</Button><input ref={attachmentInputRef} className="sr-only" type="file" onChange={(event) => { attachReference(event.target.files?.[0]); event.target.value = "" }} /></div>{attachmentName ? <div className="console-attachment">Attached reference: {attachmentName}</div> : null}</TabsPanel><TabsPanel value="followup"><div className="console-followup">{CALLBACK_OUTCOMES.has(selectedOutcome) || MEETING_OUTCOMES.has(selectedOutcome) ? <><div className="console-followup-title"><CalendarClock aria-hidden="true" /><span><strong>{MEETING_OUTCOMES.has(selectedOutcome) ? "Booked meeting" : "Scheduled callback"}</strong><small>Exact date, time, and reason are required.</small></span></div><div className="console-followup-grid"><Field className="console-field"><FieldLabel>Date</FieldLabel><input type="date" value={(MEETING_OUTCOMES.has(selectedOutcome) ? meetingAt : callbackAt).slice(0, 10)} onChange={(event) => setFollowupDate(event.target.value)} /></Field><Field className="console-field"><FieldLabel>Time</FieldLabel><input type="time" value={(MEETING_OUTCOMES.has(selectedOutcome) ? meetingAt : callbackAt).slice(11, 16)} onChange={(event) => setFollowupTime(event.target.value)} /></Field></div><Field className="console-field"><FieldLabel>Time zone</FieldLabel><input value={callbackTimezone} onChange={(event) => setCallbackTimezone(event.target.value)} /></Field><Field className="console-field"><FieldLabel>Reason</FieldLabel><input value={MEETING_OUTCOMES.has(selectedOutcome) ? meetingNote : callbackReason} placeholder="Why and what happens next" onChange={(event) => setFollowupReason(event.target.value)} /></Field><Field className="console-notes-field"><FieldLabel>Notes</FieldLabel><Textarea rows={4} maxLength={500} value={notes} onChange={(event) => { setNotes(event.target.value); setNotesTouched(true) }} /></Field>{!followupValid ? <p className="console-validation" role="alert">Choose exact date and time before saving.</p> : null}</> : <div className="console-followup-empty"><CalendarClock aria-hidden="true" /><strong>No follow-up required</strong><p>Select callback or booked outcome to schedule next touch.</p></div>}</div></TabsPanel></Tabs><div className={`console-recording-status${failedUpload ? " warning" : ""}`}><span>{recordingStatus}</span>{activeRecording?.recordingId ? <audio controls preload="metadata" src={`/api/recording-audio?recordingId=${encodeURIComponent(activeRecording.recordingId)}`} /> : null}</div><footer className="console-save-actions"><Button variant="ghost" disabled={!selectedOutcome || savingAttempt} onClick={() => { setSelectedOutcome(""); setOutcomeDirty(false); setCallbackAt(""); setMeetingAt(""); setStatus("Outcome cleared. Notes were kept.") }}>Cancel</Button><Button variant="outline" loading={savingAttempt} disabled={!lead || !followupValid || Boolean(failedUpload)} onClick={() => { void (current.lastOutcome && !outcomeDirty && (CALLBACK_OUTCOMES.has(selectedOutcome) || MEETING_OUTCOMES.has(selectedOutcome)) ? saveFollowup() : saveAttempt()) }}>Save attempt</Button><Button loading={savingAttempt} disabled={!lead || !followupValid || Boolean(failedUpload)} onClick={() => { void callNext() }}>Save & call next<ChevronRight /></Button></footer></section>
            </div>
          </section>
        </section>

        <aside className="console-performance-rail" aria-label="Console analytics">
          <section className="console-rail-card console-performance-card" aria-labelledby="console-live-performance-title" aria-busy={performance.isFetching}>
            <div className="console-performance-head"><div><h2 id="console-live-performance-title">Live performance</h2>{performance.isPending ? <span role="status">Loading period</span> : null}</div><div><ConsoleSelect label="Period" value={statsRange} popupClassName="console-period-popup" alignItemWithTrigger={false} onValueChange={setStatsRange} options={[{ value: "today", label: "Today" }, { value: "yesterday", label: "Yesterday" }, { value: "this_week", label: "This week" }, { value: "last_week", label: "Last week" }, { value: "all", label: "All time" }]} /><Button variant="outline" size="icon" aria-label="Refresh performance" loading={performance.isFetching} onClick={() => { void performance.refetch() }}><RefreshCw aria-hidden="true" /></Button></div></div>
            {performance.error ? <div className="console-rail-error" role="alert">{performance.error.message}</div> : null}
            <div className="console-performance-grid">{performanceStats.map(({ label, value, icon: Icon }) => <div className="console-stat" key={label}><span><Icon aria-hidden="true" />{label}</span><strong>{value}</strong></div>)}</div>
          </section>
          <section className="console-rail-card console-funnel" aria-labelledby="console-call-funnel-title"><div className="console-rail-section-head"><h3 id="console-call-funnel-title">Call funnel</h3><a href="/kpis">Open KPIs</a></div>{funnel.map(([label, value, base], index) => <div className="console-funnel-stage" key={label}><div className="console-funnel-meta"><span>{label}</span><strong>{value}</strong><small>{label === "Calls" ? "100%" : percent(value, base)}</small></div><div className="console-funnel-track"><i style={{ width: `${base ? Math.max(value ? 3 : 0, Math.min(100, (value / base) * 100)) : 0}%` }} /></div>{index < funnel.length - 1 ? <ChevronDown className="console-funnel-arrow" aria-hidden="true" /> : null}</div>)}</section>
          <section className="console-rail-card console-goal-card" aria-label="Session goal and outcome mix">
            <div className="console-progress"><div className="console-rail-section-head"><h3>Session goal</h3><Target aria-hidden="true" /></div><div className="console-progress-value"><strong>{Number(kpis.totalCalls) || 0} / {target} calls</strong><small>{percent(Number(kpis.totalCalls) || 0, target)}</small></div><div className="console-progress-track"><i style={{ width: `${Math.min(100, ((Number(kpis.totalCalls) || 0) / Math.max(1, target)) * 100)}%` }} /></div></div>
            <div className="console-outcome-mix"><div className="console-rail-section-head"><h3>Outcome mix</h3><a href="/logs">Open logs</a></div><div className="console-outcome-layout"><div className="console-outcome-legend">{outcomeSummary.map(([label, value], index) => <div key={label}><span><i className={`tone-${index + 1}`} aria-hidden="true" />{label}</span><strong>{percent(value, totalOutcomes)} ({value})</strong></div>)}</div><div className="console-outcome-donut" role="img" aria-label={outcomeDonutLabel} style={{ background: outcomeDonut }}><span aria-hidden="true" /></div></div></div>
          </section>
        </aside>
      </section>

      <Sheet open={canManageSheets && ["sync", "export"].includes(params.get("tool") || "")} onOpenChange={(open) => { if (!open) closeTool() }}>
        <SheetPopup side="left">
          <SheetHeader>
            <SheetTitle>{params.get("tool") === "sync" ? "Sync" : "Export"}</SheetTitle>
            <SheetDescription>{params.get("tool") === "sync" ? "Manage Google Sheets connections and run syncs." : "Download Console data for the selected period."}</SheetDescription>
          </SheetHeader>
          <SheetPanel className="console-tool-panel">
            {params.get("tool") === "sync" ? <>{syncPanel("kpi", "Performance sheet", kpiSheets.data)}{syncPanel("transcript", "Transcript sheet", transcriptSheets.data)}{sheetMessage ? <p className="console-sync-message" role="status">{sheetMessage}</p> : null}</> : <form className="console-export-form" method="get" action="/api/export/console"><label className="field"><span>Data</span><select name="type" value={exportType} onChange={(event) => { setExportType(event.target.value); if (event.target.value === "everything" && exportFormat === "csv") setExportFormat("xlsx") }}><option value="performance">Performance</option><option value="logs">Logs</option><option value="transcriptions">Transcriptions</option><option value="analysis_pack">Call analysis pack</option><option value="everything">Everything</option></select></label><label className="field"><span>Format</span><select name="format" value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}><option value="xlsx">Excel</option>{exportType !== "everything" ? <option value="csv">CSV</option> : null}<option value="json">JSON</option></select></label><label className="field"><span>Period</span><select name="range" value={exportRange} onChange={(event) => setExportRange(event.target.value)}><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="this_week">This week</option><option value="last_week">Last week</option><option value="all_time">All time</option><option value="custom">Custom</option></select></label>{exportRange === "custom" ? <div className="console-export-dates"><label className="field"><span>From</span><input name="from" type="date" required /></label><label className="field"><span>To</span><input name="to" type="date" required /></label></div> : null}<button className="primary-btn" type="submit">Download</button></form>}
          </SheetPanel>
        </SheetPopup>
      </Sheet>

      {historyOpen ? <div className="console-history-modal" role="dialog" aria-modal="true" aria-labelledby="console-history-title"><button className="console-history-backdrop" type="button" aria-label="Close history" onClick={() => setHistoryOpen(false)} /><section><header><div><span>Lead activity</span><h2 id="console-history-title">{lead?.businessName || "Lead history"}</h2><p>{lead ? `${lead.sheetName || "-"} · Row ${lead.rowNumber || "-"}` : "No lead selected"}</p></div><button className="secondary-btn compact-btn" type="button" onClick={() => setHistoryOpen(false)}>Close</button></header><div className="console-history-metrics"><div><span>Attempts</span><strong>{history.filter((log) => log.outcome !== "skipped").length}</strong></div><div><span>Latest outcome</span><strong>{latestHistory?.outcomeLabel || OUTCOME_LABELS[latestHistory?.outcome || ""] || "-"}</strong></div><div><span>Callback</span><strong>{current.callbackAt ? formatDateTime(current.callbackAt) : "Not set"}</strong></div></div><div className="console-history-list">{!history.length ? <div className="console-history-empty">No previous attempts for this lead.</div> : history.map((log, index) => <article key={log.id || `${log.createdAt}-${index}`}><div><strong>Attempt {history.length - index}</strong><span>{log.outcomeLabel || OUTCOME_LABELS[log.outcome || ""] || log.outcome || "-"}</span></div><dl><div><dt>Time</dt><dd>{formatDateTime(log.createdAt)}</dd></div><div><dt>Duration</dt><dd>{formatTimer(Number(log.durationSec) || 0)}</dd></div></dl><p>{log.notes || "No notes."}</p>{log.callbackAt || log.meetingAt ? <small>{[log.callbackAt ? `Callback: ${formatDateTime(log.callbackAt)}` : "", log.meetingAt ? `Meeting: ${formatDateTime(log.meetingAt)}` : ""].filter(Boolean).join(" · ")}</small> : null}{log.recordingId ? <a href={`/api/recording-audio?recordingId=${encodeURIComponent(log.recordingId)}`} target="_blank" rel="noreferrer">Open recording</a> : null}</article>)}</div></section></div> : null}
    </div>
  )
}
