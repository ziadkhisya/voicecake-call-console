import { useEffect, useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useSearchParams } from "react-router-dom"

import { Field, Select } from "@/components/kit"
import { useHoldSession } from "@/features/auth/tab-session"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"
import { ConsoleTools, HistoryModal, PerformanceRail } from "./console-side"
import { callbackInputValue, callbackIso, cleanPhone, decisionMakers, localStamp, normalizedBusiness, numeric, phoneOptions } from "./format"
import { CALLBACK_OUTCOMES, JOURNEY_STAGES, MEETING_OUTCOMES, OUTCOME_LABELS, TERMINAL_OUTCOMES, outcomeBranch } from "./outcomes"
import type { Campaign, Lead, LeadState, Log, Recording } from "./types"

type CampaignsPayload = { campaigns?: Campaign[]; activeCampaignId?: string }
type QueuePayload = { leads?: Lead[]; state?: { leadState?: Record<string, LeadState> }; campaign?: Campaign }
type LogsPayload = { logs?: Log[]; leadState?: Record<string, LeadState> }
type FailedUpload = { blob: Blob; headers: Record<string, string>; message: string }
type Preferences = { campaignId?: string; queueMode?: string; search?: string; queueSortBy?: string; queueSortDir?: string; dmNameOnly?: boolean; queueSource?: string; callProvider?: string }

const PREFS_KEY = "voicecake.console.preferences"
const PAGE = 8
const QUEUE_MODES = [["active", "Active"], ["fresh", "Fresh"], ["callbacks", "Callbacks"], ["all", "All"]] as const
const SORTS = [["row", "Sheet order"], ["reviews", "Reviews"], ["rating", "Rating"], ["business", "Business"], ["city", "City"]] as const
const ORDERS = [["desc", "Highest first"], ["asc", "Lowest first"]] as const
const PROVIDERS = [["zoom", "Zoom Phone"], ["quo", "Quo"]] as const
const draftKey = (id: string) => `voicecake.callNotesDraft.${id}`
const failure = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback
const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
const ratings = (lead?: Lead) => [lead?.ratingNumber, lead?.googleRating, lead?.averageRating, lead?.yelpRating]

// localStorage can be blocked: reads fall back to "", writes are best effort. null removes the key.
function storage(key: string, value?: string | null) {
  try { if (value === undefined) return localStorage.getItem(key) || ""; if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) } catch { /* best effort */ }
  return ""
}

export function ConsolePage() {
  const user = useCurrentUser().data!
  const isSetter = user.role === "setter"
  const [prefs] = useState<Preferences>(() => { try { return JSON.parse(storage(PREFS_KEY) || "{}") } catch { return {} } })
  const [params] = useSearchParams()
  const linkedLeadId = params.get("leadId") || ""
  const [campaignId, setCampaignId] = useState(params.get("campaignId") || prefs.campaignId || "")
  const [search, setSearch] = useState(prefs.search || "")
  const [queueMode, setQueueMode] = useState(prefs.queueMode || "active")
  const [sortBy, setSortBy] = useState(prefs.queueSortBy || "row")
  const [sortDir, setSortDir] = useState(prefs.queueSortDir || "desc")
  const [dmOnly, setDmOnly] = useState(Boolean(prefs.dmNameOnly))
  const [queueSource, setQueueSource] = useState(!isSetter && prefs.queueSource === "manual" ? "manual" : "sheet")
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
  const [callbackTimezone, setCallbackTimezone] = useState(localZone)
  const [callbackReason, setCallbackReason] = useState("")
  const [meetingAt, setMeetingAt] = useState("")
  const [meetingNote, setMeetingNote] = useState("")
  const [historyOpen, setHistoryOpen] = useState(false)
  const [queueCollapsed, setQueueCollapsed] = useState(() => storage("voicecake.queuePanelCollapsed") === "1")
  const [queuePage, setQueuePage] = useState(0)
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
  const attachmentInputRef = useRef<HTMLInputElement | null>(null)

  const campaigns = useQuery({ queryKey: ["console-campaigns"], queryFn: () => apiRequest<CampaignsPayload>("/api/campaigns") })

  // Pick the starting campaign once: a setter with one campaign gets it, otherwise saved choice or the active one.
  useEffect(() => {
    const rows = campaigns.data?.campaigns || []
    if (!campaigns.data || campaignInitialized.current) return
    campaignInitialized.current = true
    const next = isSetter ? (rows.length === 1 ? rows[0].id : campaigns.data.activeCampaignId || "") : campaignId || campaigns.data.activeCampaignId || ""
    if (next && !rows.some((campaign) => campaign.id === next)) setCampaignId("")
    else if (next !== campaignId) setCampaignId(next)
  }, [campaignId, campaigns.data, isSetter])

  const queue = useQuery({
    queryKey: ["console-queue", campaignId],
    enabled: Boolean(campaignId),
    queryFn: async () => {
      const [work, logs] = await Promise.all([apiRequest<QueuePayload>(`/api/campaign-leads?campaignId=${encodeURIComponent(campaignId)}`), apiRequest<LogsPayload>("/api/logs")])
      return { leads: work.leads || [], campaign: work.campaign, leadState: logs.leadState || work.state?.leadState || {}, logs: logs.logs || [] }
    },
  })
  const queueLeads = useMemo(() => queue.data?.leads || [], [queue.data?.leads])
  const leadState = queue.data?.leadState || {}

  const filtered = useMemo(() => {
    const state = queue.data?.leadState || {}
    // A phone or business already called under another lead marks a duplicate.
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
    const rows = queueLeads.filter((lead) => {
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
    const text = (key: "businessName" | "city") => (a: Lead, b: Lead) => String(a[key] || "").localeCompare(String(b[key] || ""))
    const compare = { reviews: (a: Lead, b: Lead) => numeric(a.reviewCount) - numeric(b.reviewCount), rating: (a: Lead, b: Lead) => numeric(...ratings(a)) - numeric(...ratings(b)), business: text("businessName"), city: text("city") }[sortBy]
    return rows.sort((a, b) => compare ? compare(a, b) * (sortDir === "asc" ? 1 : -1) || byRow(a, b) : byRow(a, b))
  }, [dmOnly, queue.data, queueLeads, queueMode, search, sortBy, sortDir])

  const matchedIndex = filtered.findIndex((item) => item.id === selectedId)
  const selectedIndex = Math.max(0, matchedIndex)
  const lead = matchedIndex >= 0 ? filtered[matchedIndex] : queueLeads.find((item) => item.id === selectedId) || filtered[0]
  const current = lead ? leadState[lead.id] || {} : {}
  const dms = decisionMakers(lead)
  const shownDmIndex = lead ? Math.min(dmIndex[lead.id] || 0, Math.max(0, dms.length - 1)) : 0
  const phones = phoneOptions(lead)
  const overrideIndex = phones.findIndex((phone) => phone.dial === phoneOverride)
  const primaryIndex = phones.findIndex((phone) => phone.primary)
  const shownPhoneIndex = Math.max(0, overrideIndex >= 0 ? overrideIndex : primaryIndex)
  const activePhone = phoneOverride || phones[shownPhoneIndex]?.dial || cleanPhone(lead?.phoneDial || lead?.phone)
  const activeCampaign = queue.data?.campaign || campaigns.data?.campaigns?.find((campaign) => campaign.id === campaignId)
  const history = useMemo(() => (queue.data?.logs || []).filter((log) => log.leadId === lead?.id).sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()), [lead?.id, queue.data?.logs])
  const unfinished = callActive || recording || recordingScheduled || recordingSaving || attemptEnded || outcomeDirty
  const navigationRisk = unfinished || armed
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE))
  const page = Math.min(queuePage, pageCount - 1)
  const isMeeting = MEETING_OUTCOMES.has(selectedOutcome)
  const needsFollowup = isMeeting || CALLBACK_OUTCOMES.has(selectedOutcome)

  useEffect(() => {
    if (!filtered.length && !queueLeads.some((item) => item.id === selectedId)) setSelectedId("")
    else if (!filtered.some((item) => item.id === selectedId) && !queueLeads.some((item) => item.id === selectedId)) setSelectedId(filtered[0].id)
  }, [filtered, queueLeads, selectedId])
  useEffect(() => { if (matchedIndex >= 0) setQueuePage(Math.floor(matchedIndex / PAGE)) }, [matchedIndex])
  useEffect(() => { setQueuePage(0) }, [campaignId, dmOnly, queueMode, search, sortBy, sortDir])
  // A deep-linked lead hidden by the current queue mode switches the queue to All.
  useEffect(() => {
    if (linkedLeadId && queue.data?.leads.some((item) => item.id === linkedLeadId) && !filtered.some((item) => item.id === linkedLeadId) && queueMode !== "all") setQueueMode("all")
  }, [filtered, linkedLeadId, queue.data?.leads, queueMode])
  useEffect(() => {
    storage(PREFS_KEY, JSON.stringify({ campaignId, queueMode, search, queueSortBy: sortBy, queueSortDir: sortDir, dmNameOnly: dmOnly, queueSource, callProvider: provider }))
  }, [campaignId, dmOnly, provider, queueMode, queueSource, search, sortBy, sortDir])

  // Load the saved state of a newly selected lead; query refreshes must not overwrite the active draft.
  // oxlint-disable react-hooks/exhaustive-deps
  useEffect(() => {
    if (!lead) { setNotes(""); setSelectedOutcome(""); return }
    const saved = leadState[lead.id] || {}
    setNotes(saved.notes || storage(draftKey(lead.id)) || lead.note || "")
    setNotesTouched(false)
    setSelectedOutcome(saved.lastOutcome || "")
    setOutcomeGroup(outcomeBranch(saved.lastOutcome))
    setOutcomeDirty(false)
    const savedTimezone = saved.callbackTimezone || localZone()
    setCallbackAt(callbackInputValue(saved.callbackAt || "", savedTimezone))
    setCallbackTimezone(savedTimezone)
    setMeetingAt((saved.meetingAt || "").slice(0, 16))
    setCallbackReason("")
    setMeetingNote("")
    setAttachmentName("")
    setRecordingResult(saved.recordingId ? { recordingId: saved.recordingId, fileName: saved.recordingFile || "Recording" } : null)
  }, [lead?.id])
  // oxlint-enable react-hooks/exhaustive-deps

  // Notes are kept as a local draft; once the lead has a saved outcome they also autosave to the server.
  useEffect(() => {
    if (!lead || !notesTouched) return
    storage(draftKey(lead.id), notes)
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
    const timer = window.setInterval(() => setElapsed(callStartedAtRef.current ? Math.max(0, Math.round((Date.now() - callStartedAtRef.current) / 1000)) : 0), 500)
    return () => window.clearInterval(timer)
  }, [callActive])

  // Leaving mid-attempt can stop capture or drop an unsaved outcome, so warn first.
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

  function clearOutcome() {
    setSelectedOutcome("")
    setOutcomeDirty(false)
    setCallbackAt("")
    setMeetingAt("")
  }

  function resetAttempt() {
    callStartedAtRef.current = null
    setCallActive(false)
    setAttemptEnded(false)
    setElapsed(0)
    clearOutcome()
    setOutcomeGroup("connection")
    setRecordingResult(null)
    setFailedUpload(null)
    setStatus("Ready to call.")
    setError("")
  }

  async function selectLead(id: string) {
    if (id === lead?.id) return
    if (callActive || recording || recordingScheduled || recordingSaving) return setError("End the active attempt before changing leads.")
    if (attemptEnded && !selectedOutcome) return setError("Select an outcome for the ended attempt before changing leads.")
    if (outcomeDirty && !(await saveAttempt())) return
    setSelectedId(id)
    setPhoneOverride("")
    setHistoryOpen(false)
    resetAttempt()
  }

  const move = (delta: number) => { const next = filtered[selectedIndex + delta]; if (next) void selectLead(next.id) }

  function cyclePhone() {
    const next = phones[(shownPhoneIndex + 1) % phones.length]
    setPhoneOverride(next.dial)
    setStatus(`Selected phone: ${next.value || next.dial}`)
  }

  function useManualPhone() {
    const phone = cleanPhone(manualPhone)
    if (!phone) return setError("Enter a valid phone number for manual mode.")
    setPhoneOverride(phone)
    setError("")
    setStatus(`Manual number loaded: ${phone}`)
  }

  // Mixes shared screen/system audio (the other side of the call) with the microphone into one stream.
  async function armRecorder() {
    setError("")
    if (!navigator.mediaDevices?.getDisplayMedia) return setError("Screen audio capture is not available in this browser.")
    try {
      displayStreamRef.current?.getTracks().forEach((track) => track.stop())
      micStreamRef.current?.getTracks().forEach((track) => track.stop())
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      let mic: MediaStream | null = null
      try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }) }
      catch { setError("Microphone was not added. Clip will use shared screen/system audio only.") }
      const context = new AudioContext()
      const destination = context.createMediaStreamDestination()
      const sources = [display, mic].filter((stream): stream is MediaStream => Boolean(stream?.getAudioTracks().length))
      if (!sources.length) {
        display.getTracks().forEach((track) => track.stop())
        mic?.getTracks().forEach((track) => track.stop())
        await context.close()
        return setError("No audio source was shared. Arm again and enable system audio.")
      }
      sources.forEach((stream) => context.createMediaStreamSource(stream).connect(destination))
      display.getVideoTracks().forEach((track) => track.addEventListener("ended", () => setArmed(false)))
      displayStreamRef.current = display
      micStreamRef.current = mic
      audioContextRef.current = context
      recordingStreamRef.current = destination.stream
      setArmed(true)
      setStatus("Recorder armed. Stay on Console while calling.")
      if (!display.getAudioTracks().length) setError("System audio was not shared. Re-arm if call audio is missing.")
    } catch (armError) { setError(failure(armError, "Recorder setup was cancelled.")) }
  }

  function startRecording() {
    if (!armed || !recordingStreamRef.current || recordingRef.current) return
    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "video/webm;codecs=opus", "video/webm"].find((item) => MediaRecorder.isTypeSupported(item)) || ""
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

  // Stops the recorder and uploads the clip; a failed upload is kept for "Retry recording save".
  function stopRecording() {
    if (!recordingRef.current || !mediaRecorderRef.current) return Promise.resolve(activeRecordingRef.current || {})
    const recorder = mediaRecorderRef.current
    const mimeType = recorder.mimeType || "audio/webm"
    const headers = {
      "Content-Type": mimeType,
      "X-VC-Company": encodeURIComponent(lead?.businessName || "lead"),
      "X-VC-Phone": encodeURIComponent(phoneOverride || lead?.phoneDial || lead?.phone || ""),
      "X-VC-Started-At": localStamp(new Date(callStartedAtRef.current || Date.now())),
      "X-VC-Extension": mimeType.includes("webm") ? "webm" : "dat",
      "X-VC-Campaign-ID": campaignId,
      "X-VC-Lead-ID": lead?.id || "",
    }
    const pending = new Promise<Recording>((resolve, reject) => {
      recorder.addEventListener("stop", async () => {
        const blob = new Blob(chunksRef.current, { type: mimeType })
        setRecordingSaving(true)
        try { resolve(await uploadRecording(blob, headers)) }
        catch (uploadError) { setFailedUpload({ blob, headers, message: failure(uploadError, "Recording upload failed.") }); reject(uploadError) }
        finally { pendingRecordingRef.current = null; setRecordingSaving(false) }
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
    catch (retryError) { setError(failure(retryError, "Recording upload failed again.")) }
    finally { setRecordingSaving(false) }
  }

  function cancelScheduledRecording() {
    if (recordingTimerRef.current) window.clearTimeout(recordingTimerRef.current)
    recordingTimerRef.current = null
    setRecordingScheduled(false)
  }

  // Recording starts 5 seconds after dialing so the provider app has time to connect.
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
    if (!targetLead) return setError("Select a lead before calling.")
    if (!targetPhone) return setError("This lead has no callable phone number.")
    if (autoRecord && (!armed || !recordingStreamRef.current)) {
      setError("Recorder is not armed. Arm recorder before dialing, or turn Auto record off to call without recording.")
      return setStatus("Dial paused. Arm recorder first, then call again.")
    }
    setError("")
    clearOutcome()
    setOutcomeGroup("connection")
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
    catch (endError) { setError(failure(endError, "Recording could not be saved.")); setStatus("Attempt ended with unsaved recording. Retry recording save before saving outcome.") }
  }

  async function chooseOutcome(outcome: string) {
    if (outcome === selectedOutcome) return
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
      setError(failure(captureError, "Recording could not be saved."))
      setStatus("Outcome selected, but recording save failed. Retry upload before saving attempt.")
    }
  }

  const buildNotes = () => [notes.trim(), CALLBACK_OUTCOMES.has(selectedOutcome) && callbackReason.trim() ? `Callback reason: ${callbackReason.trim()}` : "", isMeeting && meetingNote.trim() ? `Meeting note: ${meetingNote.trim()}` : ""].filter(Boolean).join("\n\n")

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
      const clip = activeRecordingRef.current
      const result = await apiRequest<{ state?: LogsPayload; log?: Log }>("/api/logs", {
        method: "POST",
        body: JSON.stringify({
          leadId: lead.id, sheetName: lead.sheetName, rowNumber: lead.rowNumber, businessName: lead.businessName,
          decisionMakerName: lead.decisionMakerName || "", decisionMakerRole: lead.decisionMakerRole || "", decisionMakers: lead.decisionMakers || [],
          category: lead.category, address: lead.address, phone: activePhone, website: lead.website, googleRating: lead.googleRating,
          googleMapsUrl: lead.googleMapsUrl, outcome: selectedOutcome, notes: buildNotes(), callbackAt: callbackIso(callbackAt, callbackTimezone),
          callbackTimezone, meetingAt, durationSec: elapsed, recordingFile: clip?.fileName || "", recordingPath: "", recordingId: clip?.recordingId || "", campaignId,
        }),
      })
      if (!result.state && !result.log) throw new Error("Attempt save returned no result.")
      storage(draftKey(lead.id), null)
      setNotesTouched(false)
      setOutcomeDirty(false)
      setAttemptEnded(false)
      setCallActive(false)
      callStartedAtRef.current = null
      setStatus(`Saved: ${OUTCOME_LABELS[selectedOutcome] || selectedOutcome}.`)
      await Promise.all([queue.refetch(), campaigns.refetch()])
      return true
    } catch (saveError) {
      setError(failure(saveError, "Outcome was not saved."))
      setStatus("Outcome was not saved. Fix error and retry; notes and selection remain here.")
      return false
    } finally { setSavingAttempt(false) }
  }

  // Follow-up edits on a lead whose outcome is already saved go to /api/lead-followup instead of a new attempt.
  async function saveFollowup() {
    setSavingAttempt(true)
    setError("")
    try {
      await apiRequest("/api/lead-followup", { method: "POST", body: JSON.stringify({ leadId: lead?.id, campaignId, callbackAt: callbackIso(callbackAt, callbackTimezone), callbackTimezone, meetingAt, notes: buildNotes(), updateNotes: true }) })
      setStatus("Follow-up details saved.")
      await queue.refetch()
    } catch (saveError) { setError(failure(saveError, "Follow-up was not saved.")); setStatus("Follow-up details remain here for retry.") }
    finally { setSavingAttempt(false) }
  }

  async function callNext() {
    if (callActive || recording || recordingScheduled || recordingSaving) return setError("End current attempt and select outcome before calling next lead.")
    if (attemptEnded && !selectedOutcome) return setError("Select outcome for ended attempt before calling next lead.")
    if (outcomeDirty && !(await saveAttempt())) return
    const next = filtered[selectedIndex + 1]
    if (!next) return setStatus("Attempt saved. No next lead is available in current queue.")
    const nextPhone = phoneOptions(next)[0]?.dial || cleanPhone(next.phoneDial || next.phone)
    setSelectedId(next.id)
    setPhoneOverride("")
    resetAttempt()
    window.setTimeout(() => launchCall(next, nextPhone), 0)
  }

  const editNotes = (update: (value: string) => string) => { setNotes(update); setNotesTouched(true) }

  function toggleQueue() {
    storage("voicecake.queuePanelCollapsed", queueCollapsed ? "0" : "1")
    setQueueCollapsed(!queueCollapsed)
  }

  // Deep-link autocall (?autocall=1) dials once.
  // oxlint-disable react-hooks/exhaustive-deps
  useEffect(() => {
    if (params.get("autocall") !== "1" || autoCallHandled || !lead || (linkedLeadId && lead.id !== linkedLeadId) || !activePhone) return
    setAutoCallHandled(true)
    launchCall()
  }, [activePhone, autoCallHandled, lead, linkedLeadId, params])
  // oxlint-enable react-hooks/exhaustive-deps

  if (campaigns.isPending) return <div className="page"><p className="empty">Loading Console…</p></div>
  if (campaigns.error) return <div className="page"><div className="error" role="alert">Console couldn’t load: {campaigns.error.message} <button className="btn small" type="button" onClick={() => void campaigns.refetch()}>Retry</button></div></div>

  const progress = activeCampaign?.progress || {}
  const dailyTarget = (campaign?: Campaign) => campaign?.progress?.dailyTarget || campaign?.dailyTarget || 0
  const dm = dms[shownDmIndex]
  const reviewCount = ["", "null", "none", "nan", "undefined"].includes(String(lead?.reviewCount ?? "").trim().toLowerCase()) ? "-" : lead?.reviewCount
  const rating = ratings(lead).find((value) => value !== "" && value !== undefined && value !== null) ?? "-"
  const recorderLabel = recordingSaving ? "Saving" : recording ? "Recording" : recordingScheduled ? "Queued" : armed ? "Armed" : "Off"
  const recordingStatus = failedUpload ? failedUpload.message : recordingSaving ? "Saving recording" : recording ? "Recording current attempt" : recordingScheduled ? "Recording will start 5s after call launch." : armed ? "Recorder armed. Stay on Console while calling." : "Arm recorder once, choose Entire screen, and enable system audio."
  const stage = JOURNEY_STAGES.find((item) => item.id === outcomeGroup) || JOURNEY_STAGES[0]
  const stageIndex = JOURNEY_STAGES.indexOf(stage)
  const followAt = isMeeting ? meetingAt : callbackAt
  const followupValid = Boolean(selectedOutcome) && (!needsFollowup || Boolean(followAt))
  const blocked = !lead || !followupValid || Boolean(failedUpload)
  const position = filtered.length ? `${selectedIndex + 1} / ${filtered.length}` : "0 / 0"

  return <div className="page">
    <div className={`split console${queueCollapsed ? " collapsed" : ""}`}>
      <aside className="panel" aria-label="Calling runway">
        <div className="row"><button className="btn small" type="button" aria-label={queueCollapsed ? "Expand calling runway" : "Collapse calling runway"} aria-expanded={!queueCollapsed} onClick={toggleQueue}>{queueCollapsed ? "»" : "«"}</button><strong>{filtered.length}{queueCollapsed ? "" : " leads"}</strong></div>
        {queueCollapsed ? <>
          <button className="btn small" type="button" aria-label="Previous lead" disabled={!lead || selectedIndex === 0} onClick={() => move(-1)}>▲</button>
          <button className="btn small" type="button" aria-label="Next lead" disabled={!lead || selectedIndex >= filtered.length - 1} onClick={() => move(1)}>▼</button>
        </> : <>
          <Select label="Campaign" value={campaignId} disabled={unfinished || (isSetter && (campaigns.data?.campaigns?.length || 0) <= 1)} onChange={(value) => { setCampaignId(value); setSelectedId("") }}
            all="No campaign" options={(campaigns.data?.campaigns || []).filter((campaign) => campaign.status !== "archived").map((campaign) => [campaign.id, `${campaign.name} (${campaign.progress?.todayCalls || 0}/${dailyTarget(campaign)} today)`] as const)} />
          <p className="muted">{activeCampaign ? `${activeCampaign.name}: ${progress.todayCalls || 0}/${dailyTarget(activeCampaign)} today, ${progress.todayRemaining || 0} left. ${progress.totalCalls || 0} total calls logged.` : isSetter ? "No active campaign is assigned. Ask manager to assign your queue." : "No campaign selected. Choose one to load its call queue."}</p>
          <Field label="Search"><input type="search" value={search} placeholder="Search company, phone, city…" onChange={(event) => setSearch(event.target.value)} /></Field>
          <div className="row two"><Select label="Queue" value={queueMode} onChange={setQueueMode} options={QUEUE_MODES} />{isSetter ? null : <Select label="Source" value={queueSource} onChange={(value) => { setQueueSource(value); if (value === "sheet") setPhoneOverride("") }} options={[["sheet", "Sheet"], ["manual", "Manual"]]} />}</div>
          {queueSource === "manual" ? <div className="row"><Field label="Manual phone"><input type="tel" value={manualPhone} placeholder="+44…" onChange={(event) => setManualPhone(event.target.value)} /></Field><button className="btn" type="button" onClick={useManualPhone}>Use number</button></div> : null}
          <div className="row two"><Select label="Sort" value={sortBy} onChange={setSortBy} options={SORTS} /><Select label="Order" value={sortDir} onChange={setSortDir} options={ORDERS} /></div>
          <label className="row"><input className="check" type="checkbox" checked={dmOnly} onChange={(event) => setDmOnly(event.target.checked)} />Only leads with decision-maker name</label>
          <div className="list">
            {queue.isLoading ? <p className="empty">Loading queue…</p> : !filtered.length ? <p className="empty">No leads match current queue.</p> : null}
            {filtered.slice(page * PAGE, (page + 1) * PAGE).map((item) => { const itemState = leadState[item.id] || {}; return <button key={item.id} type="button" className={`card pick${item.id === lead?.id ? " selected" : ""}`} onClick={() => void selectLead(item.id)}>
              <strong>{item.businessName || "Unnamed lead"}</strong>
              <span className="row muted">{item.phone || item.category || `Row ${item.rowNumber}`}<span className={`chip push${itemState.terminal ? " disabled" : ""}`}>{OUTCOME_LABELS[itemState.lastOutcome || ""] || itemState.lastOutcomeLabel || itemState.lastOutcome || "New"}</span></span>
            </button> })}
          </div>
          <div className="row"><span className="muted">{filtered.length ? `${page * PAGE + 1}-${Math.min((page + 1) * PAGE, filtered.length)} of ${filtered.length}` : "0-0 of 0"}</span>
            <button className="btn small push" type="button" aria-label="Previous queue page" disabled={page === 0} onClick={() => setQueuePage(page - 1)}>‹</button>
            <button className="btn small" type="button" aria-label="Next queue page" disabled={page >= pageCount - 1} onClick={() => setQueuePage(page + 1)}>›</button></div>
        </>}
      </aside>

      <section className="list">
        {error ? <div className="error row" role="alert"><span>{error}</span>{failedUpload ? <button className="btn small push" type="button" disabled={recordingSaving} onClick={() => void retryRecordingUpload()}>Retry recording save</button> : null}</div> : null}
        <article className="panel stack">
          <div className="row">
            <div><span className="eyebrow">{position}</span><h2>{lead?.businessName || (isSetter && !campaignId ? "No campaign assigned" : "No leads in queue")}</h2>
              <p className="muted">{dm ? [dm.name, dm.role].filter(Boolean).join(" · ") : "No decision maker listed"} <button className="btn small" type="button" disabled={dms.length <= 1} onClick={() => lead && setDmIndex((value) => ({ ...value, [lead.id]: (shownDmIndex + 1) % dms.length }))}>{dms.length ? `${shownDmIndex + 1}/${dms.length}` : "0/0"}</button></p></div>
            <span className="chip push">Score {lead?.priority?.score ?? "-"}</span>
            <button className="btn small" type="button" aria-label="Previous lead" disabled={!lead || selectedIndex === 0 || savingAttempt} onClick={() => move(-1)}>‹</button>
            <button className="btn small" type="button" aria-label="Next lead" disabled={!lead || selectedIndex >= filtered.length - 1 || savingAttempt} onClick={() => move(1)}>›</button>
          </div>
          <dl className="meta four">
            <div><dt>Phone</dt><dd className="mono">{phoneOverride || phones[shownPhoneIndex]?.value || "-"} <button className="btn small" type="button" disabled={phones.length <= 1} onClick={cyclePhone}>{phones.length ? `${shownPhoneIndex + 1}/${phones.length}` : "0/0"}</button></dd></div>
            <div><dt>Reviews</dt><dd>{reviewCount}</dd></div>
            <div><dt>Rating</dt><dd>{rating}</dd></div>
            <div><dt>Address</dt><dd>{lead?.address || lead?.city || "-"}</dd></div>
          </dl>
          <div className="row">
            {lead?.website ? <a className="btn small" href={lead.website} target="_blank" rel="noreferrer">Website ↗</a> : <span className="muted">Website unavailable</span>}
            {lead?.googleMapsUrl ? <a className="btn small" href={lead.googleMapsUrl} target="_blank" rel="noreferrer">Maps ↗</a> : null}
            <button className="btn small" type="button" disabled={!lead} onClick={() => setHistoryOpen(true)}>History</button>
          </div>
        </article>

        <section className="panel stack">
          <div className="row"><span className="eyebrow">Call controls</span><span className="muted push" role="status">{status}</span></div>
          <div className="row">
            <Select label="Provider" value={provider} onChange={setProvider} options={PROVIDERS} />
            <button className="btn" type="button" disabled={!lead || armed || recording || recordingSaving} onClick={() => void armRecorder()}>{armed ? "Recorder armed" : "Arm recorder"}</button>
            <label className="row"><input className="check" type="checkbox" checked={autoRecord} onChange={(event) => setAutoRecord(event.target.checked)} />Record 5 seconds after call</label>
            <span className={`chip rec ${recorderLabel.toLowerCase()}`}>● {recorderLabel}</span>
          </div>
          <div className="row">
            <button className="btn primary" type="button" disabled={!lead || callActive || savingAttempt} onClick={() => launchCall()}>Call lead</button>
            <button className="btn" type="button" disabled={!lead || (!callActive && !recording && !recordingScheduled)} onClick={() => void endAttempt()}>End attempt</button>
            <button className="btn" type="button" disabled={!lead || savingAttempt} onClick={() => void callNext()}>Call next</button>
          </div>
        </section>

        <div className="grid2 console-work">
          <section className="panel stack">
            <div><span className="eyebrow">Call journey · {stageIndex + 1} / {JOURNEY_STAGES.length}</span><h2>{selectedOutcome ? OUTCOME_LABELS[selectedOutcome] : "Select stage, then exact outcome"}</h2></div>
            <div className="row" aria-label="Call journey stages">{JOURNEY_STAGES.map((item, index) => <button key={item.id} type="button" className={`btn small${item === stage ? " primary" : ""}`} aria-current={item === stage ? "step" : undefined}
              onClick={() => { setOutcomeGroup(item.id); if (selectedOutcome && outcomeBranch(selectedOutcome) !== item.id) clearOutcome() }}>{index + 1}. {item.label}</button>)}</div>
            <p className="muted">{stage.prompt}</p>
            <div className="outcomes" role="radiogroup" aria-label={`${stage.label} outcomes`}>{stage.outcomes.map(([value, label, description]) =>
              <button key={value} type="button" role="radio" aria-checked={selectedOutcome === value} className={`card pick${selectedOutcome === value ? " selected" : ""}`} disabled={!lead || savingAttempt} onClick={() => void chooseOutcome(value)}><strong>{label}</strong><span className="muted">{description}</span></button>)}</div>
          </section>

          <section className="panel stack">
            <Field label="Call notes"><textarea className={largeNotes ? "large" : undefined} rows={8} maxLength={500} value={notes} placeholder="Objections, pains, next step" onChange={(event) => editNotes(() => event.target.value)} /></Field>
            <div className="row">
              <span className="muted">{notes.length} / 500</span>
              <button className="btn small" type="button" aria-pressed={largeNotes} onClick={() => setLargeNotes(!largeNotes)}>Tt</button>
              <button className="btn small" type="button" onClick={() => editNotes((value) => `${value}${value && !value.endsWith("\n") ? "\n" : ""}- `)}>List</button>
              <button className="btn small" type="button" onClick={() => attachmentInputRef.current?.click()}>Attach</button>
              <input ref={attachmentInputRef} type="file" hidden onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ""
                if (!file) return
                const line = `[Attachment reference: ${file.name}]`
                setAttachmentName(file.name)
                editNotes((value) => value.includes(line) ? value : `${value}${value.trim() ? "\n" : ""}${line}`)
              }} />
              <strong className="push">{notesTouched ? "Draft kept locally" : current.lastOutcome ? "Saved" : "Not saved yet"}</strong>
            </div>
            {attachmentName ? <p className="muted">Attached reference: {attachmentName}</p> : null}
            {needsFollowup ? <div className="card">
              <strong>{isMeeting ? "Booked meeting" : "Scheduled callback"}</strong><small className="muted">Exact date, time, and reason are required.</small>
              <div className="row two"><Field label="Date and time"><input type="datetime-local" value={followAt} onChange={(event) => (isMeeting ? setMeetingAt : setCallbackAt)(event.target.value)} /></Field><Field label="Time zone"><input value={callbackTimezone} onChange={(event) => setCallbackTimezone(event.target.value)} /></Field></div>
              <Field label="Reason"><input value={isMeeting ? meetingNote : callbackReason} placeholder="Why and what happens next" onChange={(event) => (isMeeting ? setMeetingNote : setCallbackReason)(event.target.value)} /></Field>
              {!followupValid ? <p className="error" role="alert">Choose exact date and time before saving.</p> : null}
            </div> : null}
            <p className={failedUpload ? "error" : "muted"}>{recordingStatus}</p>
            {activeRecording?.recordingId ? <audio controls preload="metadata" src={`/api/recording-audio?recordingId=${encodeURIComponent(activeRecording.recordingId)}`} /> : null}
            <div className="row">
              <button className="btn" type="button" disabled={!selectedOutcome || savingAttempt} onClick={() => { clearOutcome(); setStatus("Outcome cleared. Notes were kept.") }}>Cancel</button>
              <button className="btn push" type="button" disabled={blocked || savingAttempt} onClick={() => void (current.lastOutcome && !outcomeDirty && needsFollowup ? saveFollowup() : saveAttempt())}>{savingAttempt ? "Saving…" : "Save attempt"}</button>
              <button className="btn primary" type="button" disabled={blocked || savingAttempt} onClick={() => void callNext()}>Save & call next</button>
            </div>
          </section>
        </div>
      </section>

      <PerformanceRail target={Number(progress.dailyTarget || activeCampaign?.dailyTarget || 200)} />
    </div>
    <ConsoleTools />
    <HistoryModal open={historyOpen} lead={lead} history={history} callbackAt={current.callbackAt} onClose={() => setHistoryOpen(false)} />
  </div>
}
