import { useMemo, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { Phone } from "lucide-react"

import { confirmAction } from "@/components/product/confirm-action"
import { EmptyState, Eyebrow, FactGrid, FilterPanel, LabeledField, Page, PageHeader, Panel, PanelSection, Pill, StatGrid, StatTile, type Tone } from "@/components/product/page"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"
import { cn } from "@/lib/utils"
import type { Recording, Transcription } from "@shared/api"

type RecordingsPayload = { recordings?: Recording[] }
type Filters = { search: string; outcome: string; sheet: string; from: string; to: string; source: string; review: string; transcript: string }
const emptyFilters: Filters = { search: "", outcome: "", sheet: "", from: "", to: "", source: "", review: "", transcript: "" }
const noRecordings: Recording[] = []

function parseDate(value?: string) { const date = value ? new Date(value) : null; return date && !Number.isNaN(date.getTime()) ? date : null }
function formatDateTime(value?: string) { const date = parseDate(value); return date ? new Intl.DateTimeFormat(undefined, { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date) : "-" }
function formatBytes(bytes?: number) { const value = Number(bytes) || 0; if (value < 1024) return `${value} B`; if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`; if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`; return `${(value / 1024 ** 3).toFixed(1)} GB` }
function decisionMakerLabel(recording: Recording) { const dm = recording.decisionMakers[0]; return dm ? [dm.name, dm.role].filter(Boolean).join(" / ") : "-" }
const TRANSCRIPT_LABELS: Record<string, string> = { none: "Not queued", pending_log: "Waiting for call log", queued: "Queued", processing: "Transcribing", deferred: "Waiting (daily limit)", done: "Transcribed", failed: "Failed" }
function transcriptBadge(recording: Recording) { return TRANSCRIPT_LABELS[recording.transcription.status] || recording.transcription.status }
const TRANSCRIPT_TONE: Record<string, Tone> = { done: "success", queued: "info", processing: "info", deferred: "warning", failed: "danger", pending_log: "warning" }
const REVIEW_TONE: Record<string, Tone> = { good_call: "success", reviewed: "info", needs_coaching: "warning", bad_audio: "danger" }
const REVIEW_LABELS: Record<string, string> = { reviewed: "Reviewed", good_call: "Good call", needs_coaching: "Needs coaching", bad_audio: "Bad audio" }
/** Keeps the stored review value readable (good_call becomes "Good call"); unknown values pass through. */
function reviewLabel(value?: string) { return value ? REVIEW_LABELS[value] || value : "" }
function recordingTone(recording: Recording): Tone {
  if (!recording.exists) return "danger"
  if (recording.reviewStatus) return REVIEW_TONE[recording.reviewStatus] || "neutral"
  return TRANSCRIPT_TONE[recording.transcription.status] || "neutral"
}

export function RecordingsPage() {
  const user = useCurrentUser().data!
  const queryClient = useQueryClient()
  const audioRef = useRef<HTMLAudioElement>(null)
  const isOwner = user.role === "owner"
  const isSetter = user.role === "setter"
  const canManageQa = Boolean(user.capabilities.reviewAllSetters || isOwner || user.role === "manager")
  const [filters, setFilters] = useState(emptyFilters)
  const [selectedId, setSelectedId] = useState("")
  const [cleanupIds, setCleanupIds] = useState<Set<string>>(new Set())
  const [status, setStatus] = useState("")
  const [retentionStatus, setRetentionStatus] = useState("Review due audio before any retention cleanup.")
  const [cleanupReport, setCleanupReport] = useState<{ count: number; bytes: number } | null>(null)
  const query = useQuery({
    queryKey: ["recordings"],
    queryFn: () => apiRequest<RecordingsPayload>("/api/recordings"),
    refetchInterval: (current) => (current.state.data?.recordings || []).some((recording) => ["queued", "processing"].includes(recording.transcription.status)) ? 6000 : false,
  })
  const recordings = query.data?.recordings || noRecordings
  const update = (key: keyof Filters, value: string) => setFilters((current) => ({ ...current, [key]: value }))
  const filtered = useMemo(() => recordings.filter((recording) => {
    const term = filters.search.trim().toLowerCase()
    if (term && ![recording.businessName, ...recording.decisionMakers.map((dm) => `${dm.name} ${dm.role}`), recording.phone, recording.notes, recording.outcomeLabel, recording.sheetName].join(" ").toLowerCase().includes(term)) return false
    if (filters.outcome && recording.outcome !== filters.outcome) return false
    if (filters.sheet && recording.sheetName !== filters.sheet) return false
    if (filters.source === "log" && recording.source !== "log") return false
    if (filters.source === "upload" && recording.source !== "upload") return false
    if (filters.source === "missing" && recording.exists) return false
    if (filters.review === "unreviewed" && recording.reviewStatus) return false
    if (filters.review && filters.review !== "unreviewed" && recording.reviewStatus !== filters.review) return false
    if (filters.transcript && recording.transcription.status !== filters.transcript) return false
    const date = parseDate(recording.createdAt)
    if (filters.from && (!date || date < new Date(`${filters.from}T00:00:00`))) return false
    if (filters.to) { const end = new Date(`${filters.to}T00:00:00`); end.setDate(end.getDate() + 1); if (!date || date >= end) return false }
    return true
  }).sort((a, b) => (parseDate(b.createdAt)?.getTime() || 0) - (parseDate(a.createdAt)?.getTime() || 0)), [filters, recordings])
  const activeId = filtered.some((item) => item.id === selectedId) ? selectedId : filtered[0]?.id || ""
  const selected = recordings.find((recording) => recording.id === activeId) || null
  const selectedCleanup = recordings.filter((recording) => cleanupIds.has(recording.id))
  const outcomes = [...new Map(recordings.filter((item) => item.outcome).map((item) => [item.outcome, item.outcomeLabel || item.outcome])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const sheets = [...new Set(recordings.map((item) => item.sheetName).filter(Boolean))].sort()

  async function refresh(message?: string) { await queryClient.invalidateQueries({ queryKey: ["recordings"] }); if (message) setStatus(message) }
  const reviewMutation = useMutation({ mutationFn: (body: object) => apiRequest<{ review: { reviewStatus: string; reviewNotes: string } }>("/api/recording-review", { method: "POST", body: JSON.stringify(body) }) })
  const transcriptMutation = useMutation({ mutationFn: (body: object) => apiRequest("/api/transcription-job", { method: "POST", body: JSON.stringify(body) }) })
  const [reviewStatus, setReviewStatus] = useState("")
  const [reviewNotes, setReviewNotes] = useState("")
  const shownReviewStatus = selectedId === activeId ? reviewStatus : selected?.reviewStatus || ""
  const shownReviewNotes = selectedId === activeId ? reviewNotes : selected?.reviewNotes || ""

  function chooseRecording(recording: Recording) { setSelectedId(recording.id); setReviewStatus(recording.reviewStatus || ""); setReviewNotes(recording.reviewNotes || "") }
  function toggleCleanup(id: string, checked: boolean) { setCleanupIds((current) => { const next = new Set(current); if (checked) next.add(id); else next.delete(id); return next }) }
  function skipAudio(seconds: number) { if (audioRef.current?.src) audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime + seconds) }
  async function queueTranscript() { if (!selected || !canManageQa) return; setStatus("Queuing transcription..."); await transcriptMutation.mutateAsync({ recordingId: selected.id, force: true }); await refresh("Transcription queued.") }
  async function saveReview() { if (!selected || !canManageQa) return; await reviewMutation.mutateAsync({ recordingKey: selected.id, reviewStatus: shownReviewStatus, reviewNotes: shownReviewNotes.trim() }); await refresh("Recording review saved.") }
  async function keepAudio() { if (!selected || !canManageQa) return; await apiRequest("/api/recording-retention-keep", { method: "POST", body: JSON.stringify({ recordingId: selected.id }) }); await refresh("Audio retention set to keep.") }
  async function deleteSelected() {
    const rows = selectedCleanup.filter((recording) => recording.exists)
    const bytes = rows.reduce((sum, recording) => sum + (Number(recording.sizeBytes) || 0), 0)
    if (!rows.length || !confirmAction(`Permanently delete ${rows.length} audio file(s)?\n\nTranscript text stays available. This frees about ${formatBytes(bytes)}.`)) return
    const payload = await apiRequest<{ deletedCount?: number; bytesFreed?: number; skippedCount?: number }>("/api/recording-delete", { method: "POST", body: JSON.stringify({ confirm: true, recordingIds: rows.map((recording) => recording.id) }) })
    setCleanupIds(new Set()); setSelectedId(""); await refresh(`Deleted ${payload.deletedCount || 0} recording(s), freed ${formatBytes(payload.bytesFreed)}${payload.skippedCount ? `, skipped ${payload.skippedCount}` : ""}.`)
  }
  async function previewCleanup() { setRetentionStatus("Checking due audio..."); const report = await apiRequest<{ count: number; bytes: number }>("/api/recording-retention-cleanup", { method: "POST", body: JSON.stringify({ dryRun: true }) }); setCleanupReport(report); setRetentionStatus(`${report.count} due file${report.count === 1 ? "" : "s"} / ${formatBytes(report.bytes)}. Review complete.`) }
  async function runCleanup() { if (!cleanupReport?.count || !confirmAction(`Delete ${cleanupReport.count} reported audio file${cleanupReport.count === 1 ? "" : "s"}? Transcript text remains available.`)) return; const result = await apiRequest<{ deleted: unknown[]; skipped: unknown[] }>("/api/recording-retention-cleanup", { method: "POST", body: JSON.stringify({ dryRun: false, confirm: true }) }); setCleanupReport(null); setRetentionStatus(`Deleted ${result.deleted.length} file${result.deleted.length === 1 ? "" : "s"}${result.skipped.length ? `, skipped ${result.skipped.length}` : ""}.`); await refresh() }
  const transcript: Partial<Transcription> = selected?.transcription || {}
  const retention = selected?.retention
  const audioAvailable = Boolean(selected?.exists && selected.audioUrl)

  const totalBytes = (rows: Recording[]) => formatBytes(rows.reduce((sum, item) => sum + (Number(item.sizeBytes) || 0), 0))

  return (
    <Page>
      <PageHeader
        kicker="Call audio"
        title="Recordings"
        status={status || (query.isPending ? "Loading recordings" : isSetter ? `${recordings.length} saved recording${recordings.length === 1 ? "" : "s"} from your calls` : `${recordings.length} saved recording${recordings.length === 1 ? "" : "s"}`)}
      />
      {query.error ? <Alert variant="error"><AlertDescription>{query.error.message}</AlertDescription></Alert> : null}

      <FilterPanel>
        <LabeledField label="Search" className="col-span-2"><Input type="search" placeholder="Business, phone, note" autoComplete="off" value={filters.search} onChange={(event) => update("search", event.target.value)} /></LabeledField>
        <LabeledField label="Outcome"><NativeSelect value={filters.outcome} onChange={(event) => update("outcome", event.target.value)}><option value="">All outcomes</option>{outcomes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeSelect></LabeledField>
        <LabeledField label="Sheet"><NativeSelect value={filters.sheet} onChange={(event) => update("sheet", event.target.value)}><option value="">All sheets</option>{sheets.map((sheet) => <option key={sheet}>{sheet}</option>)}</NativeSelect></LabeledField>
        <LabeledField label="From"><Input type="date" value={filters.from} onChange={(event) => update("from", event.target.value)} /></LabeledField>
        <LabeledField label="To"><Input type="date" value={filters.to} onChange={(event) => update("to", event.target.value)} /></LabeledField>
        <LabeledField label="Source"><NativeSelect value={filters.source} onChange={(event) => update("source", event.target.value)}><option value="">All recordings</option><option value="log">Linked to logs</option><option value="upload">Unlinked uploads</option><option value="missing">Missing files</option></NativeSelect></LabeledField>
        {canManageQa ? <LabeledField label="Review"><NativeSelect value={filters.review} onChange={(event) => update("review", event.target.value)}><option value="">All review states</option><option value="unreviewed">Unreviewed</option><option value="reviewed">Reviewed</option><option value="good_call">Good call</option><option value="needs_coaching">Needs coaching</option><option value="bad_audio">Bad audio</option></NativeSelect></LabeledField> : null}
        <LabeledField label="Transcript"><NativeSelect value={filters.transcript} onChange={(event) => update("transcript", event.target.value)}><option value="">All transcript states</option><option value="done">Transcribed</option><option value="queued">Queued</option><option value="processing">Transcribing</option><option value="deferred">Waiting (daily limit)</option><option value="failed">Failed</option><option value="pending_log">Waiting for call log</option></NativeSelect></LabeledField>
        <Button variant="outline" type="button" onClick={() => { setFilters(emptyFilters); setSelectedId("") }}>Clear filters</Button>
      </FilterPanel>

      <StatGrid aria-label="Totals">
        <StatTile label="Visible" value={filtered.length} />
        <StatTile label="Linked calls" value={filtered.filter((item) => item.source === "log").length} />
        <StatTile label="Total size" value={totalBytes(filtered)} />
        <StatTile label="Missing" value={filtered.filter((item) => !item.exists).length} />
        <StatTile label="Transcribed" value={filtered.filter((item) => item.transcription.status === "done").length} />
      </StatGrid>

      <div className="flex flex-wrap items-start gap-4">
        <section aria-label="Recordings" className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
          {isOwner ? (
            <Panel className="flex flex-col gap-2.5 px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-col gap-0.5"><Eyebrow>Cleanup selection</Eyebrow><strong className="font-mono text-[13px] font-semibold tabular-nums">{selectedCleanup.length} selected / {totalBytes(selectedCleanup)}</strong></div>
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" variant="outline" type="button" disabled={!filtered.length} onClick={() => setCleanupIds(new Set(filtered.filter((item) => item.exists).map((item) => item.id)))}>Select Visible</Button>
                  <Button size="sm" variant="outline" type="button" disabled={!cleanupIds.size} onClick={() => setCleanupIds(new Set())}>Clear Selection</Button>
                  <Button size="sm" variant="destructive-outline" type="button" disabled={!cleanupIds.size} onClick={() => void deleteSelected()}>Delete Selected</Button>
                  <Button size="sm" variant="outline" type="button" onClick={() => void previewCleanup()}>Review Due Audio</Button>
                  <Button size="sm" variant="destructive-outline" type="button" disabled={!cleanupReport?.count} onClick={() => void runCleanup()}>Delete Reported Audio</Button>
                </div>
              </div>
              <p className="font-mono text-xs text-muted-foreground" role="status">{retentionStatus}</p>
            </Panel>
          ) : null}

          {query.isPending ? (
            <Panel><EmptyState title="Loading recordings">Checking authorized call audio and transcripts.</EmptyState></Panel>
          ) : filtered.length ? filtered.map((recording) => {
            const active = recording.id === activeId
            return (
              <div
                key={recording.id}
                tabIndex={0}
                role="button"
                aria-pressed={active}
                className={cn(
                  "flex cursor-pointer flex-col gap-1.5 rounded-xl border bg-card px-3.5 py-3 shadow-xs/5 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring",
                  active && "border-primary bg-[var(--vc-selected)] hover:bg-[var(--vc-selected)]",
                  !recording.exists && "border-dashed",
                  cleanupIds.has(recording.id) && "ring-1 ring-destructive/40",
                )}
                onClick={() => chooseRecording(recording)}
                onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); chooseRecording(recording) } }}
              >
                <div className="flex items-center gap-2.5">
                  {isOwner ? <input className="size-4 shrink-0 cursor-pointer" type="checkbox" checked={cleanupIds.has(recording.id)} disabled={!recording.exists} title="Select for cleanup" aria-label={`Select ${recording.businessName || "recording"} for cleanup`} onClick={(event) => event.stopPropagation()} onChange={(event) => toggleCleanup(recording.id, event.target.checked)} /> : null}
                  <strong className="me-auto min-w-0 truncate text-sm font-semibold">{recording.businessName || "Recording"}</strong>
                  <Pill tone={recordingTone(recording)}>{recording.exists ? reviewLabel(recording.reviewStatus) || transcriptBadge(recording) || recording.outcomeLabel || "Recording" : "Missing file"}</Pill>
                </div>
                <span className="font-mono text-xs text-muted-foreground">{[formatDateTime(recording.createdAt), recording.sheetName || "Unlinked", decisionMakerLabel(recording), formatBytes(recording.sizeBytes), transcriptBadge(recording)].filter((item) => item && item !== "-").join(" · ")}</span>
                <p className="text-[13px]">{recording.notes || "No notes attached."}</p>
              </div>
            )
          }) : (
            <Panel><EmptyState title={`No recordings ${isSetter ? "yet" : "found"}`}>{isSetter ? "Your authorized call recordings and transcripts will appear here after a saved call includes audio." : "Recorded calls will appear here after a call is saved with an attached audio file."}</EmptyState></Panel>
          )}
        </section>

        <Panel aria-label="Selected recording" className="flex max-w-full flex-[1_1_380px] flex-col xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] xl:overflow-y-auto">
          <div className="flex flex-col gap-3 px-4 py-3.5">
            <div className="flex min-w-0 flex-col gap-1"><Eyebrow>Selected recording</Eyebrow><strong className="text-[17px] font-semibold">{selected ? [selected.businessName || "Recording", decisionMakerLabel(selected) !== "-" ? decisionMakerLabel(selected) : ""].filter(Boolean).join(" · ") : "Select a recording"}</strong></div>
            <FactGrid className="grid-cols-3" items={[
              ["Outcome", selected?.outcomeLabel || "-"],
              ["Time", <span key="time" className="font-mono text-[13px]">{selected ? formatDateTime(selected.createdAt) : "-"}</span>],
              ["Size", <span key="size" className="font-mono text-[13px]">{selected ? formatBytes(selected.sizeBytes) : "-"}</span>],
            ]} />
            <div className={cn("rounded-xl border bg-muted/40 p-2", !audioAvailable && "hidden")}>
              <audio key={selected?.audioUrl || "none"} ref={audioRef} className="block h-10 w-full" controls={audioAvailable} preload="metadata" src={audioAvailable ? selected?.audioUrl : undefined} />
            </div>
            {!audioAvailable ? <p className="rounded-xl border border-dashed px-3 py-3 text-center text-[13px] text-muted-foreground">{selected ? "Audio file is not available." : "Select a recording to play it."}</p> : null}
            <div className="grid grid-cols-4 gap-1.5">{[-10, -5, 5, 10].map((seconds) => <Button key={seconds} size="sm" variant="outline" className="font-mono" type="button" disabled={!audioAvailable} onClick={() => skipAudio(seconds)}>{seconds > 0 ? "+" : ""}{seconds}s</Button>)}</div>
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" type="button" disabled={!audioAvailable} onClick={() => selected && window.open(`/api/recording-audio?recordingId=${encodeURIComponent(selected.id)}`, "_blank", "noopener")}>Open Audio</Button>
              {canManageQa ? <Button size="sm" variant="outline" type="button" disabled={!selected?.leadId} onClick={() => { if (selected?.leadId) window.location.href = `/leads?leadId=${encodeURIComponent(selected.leadId)}` }}>Open Lead</Button> : null}
              <Button size="sm" variant="outline" type="button" disabled={!selected?.leadId} onClick={() => { if (selected?.leadId) window.location.href = `/?leadId=${encodeURIComponent(selected.leadId)}&phone=${encodeURIComponent(selected.phone || "")}&autocall=1` }}><Phone aria-hidden="true" />Call Lead</Button>
            </div>
          </div>

          <section className="flex flex-col gap-2.5 border-t px-4 py-3.5">
            <div className="flex items-center justify-between gap-2"><Eyebrow>Transcript</Eyebrow><Pill tone={TRANSCRIPT_TONE[transcript.status || ""] || "neutral"}>{selected ? transcriptBadge(selected) : "Not queued"}</Pill></div>
            <div className="flex flex-wrap gap-1.5">
              {canManageQa ? <>
                <Button size="sm" variant="outline" type="button" disabled={!selected?.exists || transcriptMutation.isPending} onClick={() => void queueTranscript()}>Transcribe Now</Button>
                <Button size="sm" variant="outline" type="button" disabled={!selected?.exists || !["failed", "pending_log"].includes(transcript.status || "") || transcriptMutation.isPending} onClick={() => void queueTranscript()}>Retry</Button>
              </> : null}
              <Button size="sm" variant="outline" type="button" disabled={!transcript.hasTranscript} onClick={() => { if (transcript.id) window.location.href = `/api/transcript-download?id=${encodeURIComponent(transcript.id)}&format=txt` }}>TXT</Button>
              <Button size="sm" variant="outline" type="button" disabled={!transcript.hasTranscript} onClick={() => { if (transcript.id) window.location.href = `/api/transcript-download?id=${encodeURIComponent(transcript.id)}&format=json` }}>JSON</Button>
            </div>
            <p className="font-mono text-xs text-muted-foreground">{selected ? [transcript.provider && transcript.model ? `${transcript.provider} / ${transcript.model}` : "", transcript.updatedAt ? `Updated ${formatDateTime(transcript.updatedAt)}` : "", transcript.error ? `Error: ${transcript.error}` : ""].filter(Boolean).join(" · ") || "No transcript job exists yet." : "Select a recording to inspect its transcript state."}</p>
            <pre className="max-h-[200px] overflow-auto whitespace-pre-wrap rounded-[10px] border bg-[var(--vc-soft)] px-3 py-2.5 font-mono text-xs leading-relaxed">{transcript.transcriptText || (transcript.status === "done" ? "Transcript file exists, but no preview text was saved." : "No transcript loaded.")}</pre>
          </section>

          {canManageQa ? <>
            <PanelSection title="Audio retention">
              <p className="text-[13px]">{selected ? [retention?.status || "temporary", retention?.deleteAfter ? `due ${formatDateTime(retention.deleteAfter)}` : "", retention?.reason || ""].filter(Boolean).join(" · ") || "Metadata will appear after a saved recording is linked to its call." : "Select a recording to inspect retention."}</p>
              <Button variant="outline" className="self-start" type="button" disabled={!selected?.exists || retention?.status === "kept" || retention?.status === "deleted"} onClick={() => void keepAudio()}>Keep Audio</Button>
            </PanelSection>
            <PanelSection>
              <LabeledField label="Review status"><NativeSelect value={shownReviewStatus} disabled={!selected} onChange={(event) => { setSelectedId(activeId); setReviewStatus(event.target.value) }}><option value="">Unreviewed</option><option value="reviewed">Reviewed</option><option value="good_call">Good call</option><option value="needs_coaching">Needs coaching</option><option value="bad_audio">Bad audio</option></NativeSelect></LabeledField>
              <LabeledField label="Review notes"><Textarea rows={3} placeholder="Coaching notes, audio issues, useful moments" value={shownReviewNotes} disabled={!selected} onChange={(event) => { setSelectedId(activeId); setReviewNotes(event.target.value) }} /></LabeledField>
              <Button variant="outline" className="self-start" type="button" disabled={!selected || reviewMutation.isPending} onClick={() => void saveReview()}>Save Review</Button>
            </PanelSection>
          </> : null}

          <PanelSection title="Notes" className="pb-4"><p className="text-[13px]">{selected?.notes || "Select a recording to inspect its call notes and playback."}</p></PanelSection>
        </Panel>
      </div>
    </Page>
  )
}
