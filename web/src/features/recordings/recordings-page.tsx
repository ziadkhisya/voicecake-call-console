import { useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { Recording } from "@shared/api"

import { Field, PageHead, Select, Stats } from "@/components/kit"
import { confirmAction } from "@/components/product/confirm-action"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"
import { optionsFrom, useFilters } from "@/lib/filters"
import { dateTime, localDay, personLabel, plural, toDate } from "@/lib/format"

const TRANSCRIPT = [["done", "Transcribed"], ["queued", "Queued"], ["processing", "Transcribing"], ["deferred", "Waiting (daily limit)"], ["failed", "Failed"], ["pending_log", "Waiting for call log"]] as const
const REVIEW = [["reviewed", "Reviewed"], ["good_call", "Good call"], ["needs_coaching", "Needs coaching"], ["bad_audio", "Bad audio"]] as const
const EMPTY = { search: "", outcome: "", sheet: "", from: "", to: "", source: "", review: "", transcript: "" }
const label = (pairs: readonly (readonly [string, string])[], key: string) => pairs.find(([value]) => value === key)?.[1] || key
const transcriptLabel = (recording: Recording) => label(TRANSCRIPT, recording.transcription.status) || "Not queued"
const totalSize = (rows: Recording[]) => bytes(rows.reduce((sum, row) => sum + row.sizeBytes, 0))
const post = <T,>(path: string, body: object) => apiRequest<T>(path, { method: "POST", body: JSON.stringify(body) })

function bytes(value = 0) {
  const units = ["B", "KB", "MB", "GB"]
  const power = Math.min(3, Math.floor(Math.log(Math.max(1, value)) / Math.log(1024)))
  return power ? `${(value / 1024 ** power).toFixed(1)} ${units[power]}` : `${value} B`
}

function matches(row: Recording, f: typeof EMPTY) {
  const term = f.search.trim().toLowerCase()
  const day = localDay(row.createdAt)
  return (!term || [row.businessName, personLabel(row), row.phone, row.notes, row.outcomeLabel, row.sheetName].join(" ").toLowerCase().includes(term))
    && (!f.outcome || row.outcome === f.outcome) && (!f.sheet || row.sheetName === f.sheet)
    && (!f.source || (f.source === "missing" ? !row.exists : row.source === f.source))
    && (!f.review || (f.review === "unreviewed" ? !row.reviewStatus : row.reviewStatus === f.review))
    && (!f.transcript || row.transcription.status === f.transcript)
    && (!f.from || day >= f.from) && (!f.to || day <= f.to)
}

export function RecordingsPage() {
  const user = useCurrentUser().data!
  const isOwner = user.role === "owner"
  const isSetter = user.role === "setter"
  const canQa = Boolean(user.capabilities.reviewAllSetters || isOwner || user.role === "manager")
  const queryClient = useQueryClient()
  const audio = useRef<HTMLAudioElement>(null)
  const [filters, set, reset] = useFilters(EMPTY)
  const [selectedId, setSelectedId] = useState("")
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [draft, setDraft] = useState({ id: "", status: "", notes: "" })
  const [status, setStatus] = useState("")
  const [due, setDue] = useState<{ count: number; bytes: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const query = useQuery({
    queryKey: ["recordings"],
    queryFn: () => apiRequest<{ recordings: Recording[] }>("/api/recordings"),
    refetchInterval: (current) => current.state.data?.recordings.some((row) => ["queued", "processing"].includes(row.transcription.status)) ? 6000 : false,
  })
  const recordings = query.data?.recordings || []
  const rows = recordings.filter((row) => matches(row, filters)).sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0))
  const selected = rows.find((row) => row.id === selectedId) || rows[0]
  const marked = recordings.filter((row) => checked.has(row.id) && row.exists)
  const review = draft.id === selected?.id ? draft : { id: selected?.id || "", status: selected?.reviewStatus || "", notes: selected?.reviewNotes || "" }
  const transcript = selected?.transcription
  const playable = Boolean(selected?.exists && selected.audioUrl)

  // Runs an action, shows its result or error, then reloads the list.
  async function run(action: () => Promise<string | undefined>) {
    setBusy(true)
    try { const message = await action(); if (message) setStatus(message); await queryClient.invalidateQueries({ queryKey: ["recordings"] }) }
    catch (error) { setStatus(error instanceof Error ? error.message : "Request failed.") }
    finally { setBusy(false) }
  }
  const deleteMarked = () => run(async () => {
    if (!confirmAction(`Permanently delete ${plural(marked.length, "audio file")}?\n\nTranscript text stays available. This frees about ${totalSize(marked)}.`)) return
    const result = await post<{ deletedCount?: number; bytesFreed?: number; skippedCount?: number }>("/api/recording-delete", { confirm: true, recordingIds: marked.map((row) => row.id) })
    setChecked(new Set())
    return `Deleted ${plural(result.deletedCount || 0, "recording")}, freed ${bytes(result.bytesFreed)}${result.skippedCount ? `, skipped ${result.skippedCount}` : ""}.`
  })
  const checkDue = () => run(async () => { const report = await post<{ count: number; bytes: number }>("/api/recording-retention-cleanup", { dryRun: true }); setDue(report); return `${plural(report.count, "due file")} / ${bytes(report.bytes)}.` })
  const deleteDue = () => run(async () => {
    if (!due?.count || !confirmAction(`Delete ${plural(due.count, "reported audio file")}? Transcript text remains available.`)) return
    const result = await post<{ deleted: unknown[]; skipped: unknown[] }>("/api/recording-retention-cleanup", { dryRun: false, confirm: true })
    setDue(null)
    return `Deleted ${plural(result.deleted.length, "file")}${result.skipped.length ? `, skipped ${result.skipped.length}` : ""}.`
  })
  const skip = (seconds: number) => { if (audio.current?.src) audio.current.currentTime = Math.max(0, audio.current.currentTime + seconds) }
  const go = (href: string) => () => { window.location.href = href }

  return <div className="page">
    <PageHead eyebrow="Call audio" title="Recordings" sub={status || (query.isPending ? "Loading recordings" : `${plural(recordings.length, "saved recording")}${isSetter ? " from your calls" : ""}`)} />
    {query.error ? <div className="error">{query.error.message}</div> : null}
    <section className="split">
      <aside className="panel">
        <Field label="Search"><input type="search" placeholder="Business, phone, note" value={filters.search} onChange={(event) => set("search")(event.target.value)} /></Field>
        <Select label="Outcome" all="All outcomes" value={filters.outcome} onChange={set("outcome")} options={optionsFrom(recordings, (row) => [row.outcome, row.outcomeLabel])} />
        <Select label="Sheet" all="All sheets" value={filters.sheet} onChange={set("sheet")} options={optionsFrom(recordings, (row) => [row.sheetName, row.sheetName])} />
        <div className="row two"><Field label="From"><input type="date" value={filters.from} onChange={(event) => set("from")(event.target.value)} /></Field><Field label="To"><input type="date" value={filters.to} onChange={(event) => set("to")(event.target.value)} /></Field></div>
        <Select label="Source" all="All recordings" value={filters.source} onChange={set("source")} options={[["log", "Linked to logs"], ["upload", "Unlinked uploads"], ["missing", "Missing files"]]} />
        {canQa ? <Select label="Review" all="All review states" value={filters.review} onChange={set("review")} options={[["unreviewed", "Unreviewed"], ...REVIEW]} /> : null}
        <Select label="Transcript" all="All transcript states" value={filters.transcript} onChange={set("transcript")} options={TRANSCRIPT} />
        <button className="btn" type="button" onClick={() => { reset(); setSelectedId("") }}>Clear filters</button>
      </aside>
      <section className="panel stack">
        <Stats items={[["Visible", rows.length], ["Linked calls", rows.filter((row) => row.source === "log").length], ["Total size", totalSize(rows)], ["Missing", rows.filter((row) => !row.exists).length], ["Transcribed", rows.filter((row) => row.transcription.status === "done").length]]} />
        {isOwner ? <div className="card">
          <span className="eyebrow">Cleanup selection</span><strong>{marked.length} selected / {totalSize(marked)}</strong>
          <div className="row">
            <button className="btn small" type="button" disabled={!rows.length} onClick={() => setChecked(new Set(rows.filter((row) => row.exists).map((row) => row.id)))}>Select visible</button>
            <button className="btn small" type="button" disabled={!checked.size} onClick={() => setChecked(new Set())}>Clear selection</button>
            <button className="btn small danger" type="button" disabled={!marked.length || busy} onClick={deleteMarked}>Delete selected</button>
            <button className="btn small" type="button" disabled={busy} onClick={checkDue}>Review due audio</button>
            <button className="btn small danger" type="button" disabled={!due?.count || busy} onClick={deleteDue}>Delete reported audio</button>
          </div>
        </div> : null}
        <div className="list">{rows.length ? rows.map((row) => <article key={row.id} className={`card pick${row.id === selected?.id ? " selected" : ""}`} tabIndex={0} onClick={() => setSelectedId(row.id)} onKeyDown={(event) => { if (event.key === "Enter") setSelectedId(row.id) }}>
          <div className="row">
            {isOwner ? <input type="checkbox" className="check" checked={checked.has(row.id)} disabled={!row.exists} title="Select for cleanup" onClick={(event) => event.stopPropagation()} onChange={(event) => setChecked((current) => { const next = new Set(current); if (event.target.checked) next.add(row.id); else next.delete(row.id); return next })} /> : null}
            <strong>{row.businessName || "Recording"}</strong><span className="muted push">{row.exists ? label(REVIEW, row.reviewStatus) || transcriptLabel(row) : "Missing file"}</span>
          </div>
          <span className="muted">{[dateTime(row.createdAt), row.sheetName || "Unlinked", personLabel(row), bytes(row.sizeBytes), transcriptLabel(row)].filter((item) => item !== "-").join(" · ")}</span>
          <p>{row.notes || "No notes attached."}</p>
        </article>) : <p className="empty">{query.isPending ? "Loading recordings." : isSetter ? "No recordings yet. They appear here after a saved call includes audio." : "No recordings match these filters."}</p>}</div>
      </section>
      <aside className="panel">
        <div><span className="eyebrow">Selected recording</span><h2>{selected ? [selected.businessName || "Recording", personLabel(selected)].filter((item) => item !== "-").join(" · ") : "Select a recording"}</h2></div>
        <dl className="meta"><div><dt>Outcome</dt><dd>{selected?.outcomeLabel || "-"}</dd></div><div><dt>Time</dt><dd>{dateTime(selected?.createdAt)}</dd></div><div><dt>Size</dt><dd>{selected ? bytes(selected.sizeBytes) : "-"}</dd></div></dl>
        <audio key={selected?.audioUrl || "none"} ref={audio} controls={playable} preload="metadata" src={playable ? selected?.audioUrl : undefined} />
        <div className="row two">{[-10, -5, 5, 10].map((seconds) => <button key={seconds} className="btn small" type="button" disabled={!playable} onClick={() => skip(seconds)}>{seconds > 0 ? "+" : ""}{seconds}s</button>)}</div>
        <div className="row two">
          <a className="btn small" aria-disabled={!playable} href={selected ? `/api/recording-audio?recordingId=${encodeURIComponent(selected.id)}` : undefined} target="_blank" rel="noopener">Open audio</a>
          {canQa ? <button className="btn small" type="button" disabled={!selected?.leadId} onClick={go(`/leads?leadId=${encodeURIComponent(selected?.leadId || "")}`)}>Open lead</button> : null}
          <button className="btn small" type="button" disabled={!selected?.leadId} onClick={go(`/?leadId=${encodeURIComponent(selected?.leadId || "")}&phone=${encodeURIComponent(selected?.phone || "")}&autocall=1`)}>Call lead</button>
        </div>
        <div className="card">
          <span className="eyebrow">Transcript · {selected ? transcriptLabel(selected) : "Not queued"}</span>
          <div className="row">
            {canQa ? <button className="btn small" type="button" disabled={!selected?.exists || busy} onClick={() => run(async () => { await post("/api/transcription-job", { recordingId: selected!.id, force: true }); return "Transcription queued." })}>{transcript?.status === "failed" ? "Retry" : "Transcribe now"}</button> : null}
            {(["txt", "json"] as const).map((format) => <a key={format} className="btn small" aria-disabled={!transcript?.hasTranscript} href={`/api/transcript-download?id=${encodeURIComponent(transcript?.id || "")}&format=${format}`}>{format.toUpperCase()}</a>)}
          </div>
          <span className="muted">{transcript ? [transcript.provider && `${transcript.provider} / ${transcript.model}`, transcript.updatedAt && `Updated ${dateTime(transcript.updatedAt)}`, transcript.error && `Error: ${transcript.error}`].filter(Boolean).join(" · ") || "No transcript job exists yet." : "Select a recording to see its transcript."}</span>
          <pre className="transcript">{transcript?.transcriptText || (transcript?.status === "done" ? "Transcript exists, but no preview text was saved." : "No transcript loaded.")}</pre>
        </div>
        {canQa && selected ? <div className="card">
          <span className="eyebrow">Audio retention</span>
          <p>{[selected.retention.status || "temporary", selected.retention.deleteAfter && `due ${dateTime(selected.retention.deleteAfter)}`, selected.retention.reason].filter(Boolean).join(" · ")}</p>
          <button className="btn small" type="button" disabled={!selected.exists || ["kept", "deleted"].includes(selected.retention.status) || busy} onClick={() => run(async () => { await post("/api/recording-retention-keep", { recordingId: selected.id }); return "Audio retention set to keep." })}>Keep audio</button>
        </div> : null}
        {canQa && selected ? <div className="card">
          <Select label="Review status" all="Unreviewed" value={review.status} onChange={(value) => setDraft({ ...review, status: value })} options={REVIEW} />
          <Field label="Review notes"><textarea rows={3} placeholder="Coaching notes, audio issues, useful moments" value={review.notes} onChange={(event) => setDraft({ ...review, notes: event.target.value })} /></Field>
          <button className="btn small" type="button" disabled={busy} onClick={() => run(async () => { await post("/api/recording-review", { recordingKey: selected.id, reviewStatus: review.status, reviewNotes: review.notes.trim() }); return "Recording review saved." })}>Save review</button>
        </div> : null}
        <div><span className="eyebrow">Notes</span><p>{selected?.notes || "Select a recording to see its call notes."}</p></div>
      </aside>
    </section>
  </div>
}
