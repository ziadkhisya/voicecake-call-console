import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { ColumnDef } from "@tanstack/react-table"

import { DataTable } from "@/components/product/data-patterns"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"

type DecisionMaker = { name?: string; role?: string }
type Log = {
  id: string; leadId: string; businessName?: string; decisionMakerName?: string; decisionMakerRole?: string; decisionMakers?: DecisionMaker[]
  phone?: string; notes?: string; outcome?: string; outcomeLabel?: string; sheetName?: string; address?: string; category?: string; website?: string
  createdAt?: string; durationSec?: number; recordingId?: string; qaStatus?: string; qaNotes?: string; callbackAt?: string; callbackTimezone?: string; meetingAt?: string
  recyclingQueue?: { key?: string; label?: string }
}
type LogsPayload = { logs?: Log[]; outcomes?: Record<string, string> }
type Filters = { search: string; outcome: string; sheet: string; from: string; to: string; recording: string; queue: string; qa: string }
const emptyFilters: Filters = { search: "", outcome: "", sheet: "", from: "", to: "", recording: "", queue: "", qa: "" }
const noResponse = new Set(["no_answer", "voicemail", "busy"])
const LEGACY_ORIGIN = "http://127.0.0.1:8765"

function parseDate(value?: string) { const date = value ? new Date(value) : null; return date && !Number.isNaN(date.getTime()) ? date : null }
function formatDateTime(value?: string) { const date = parseDate(value); return date ? new Intl.DateTimeFormat(undefined, { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date) : "-" }
function formatDuration(value?: number) { const seconds = Math.max(0, Number(value) || 0); return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}` }
function decisionMakerLabel(log: Log) { const direct = [log.decisionMakerName, log.decisionMakerRole].filter(Boolean).join(" / "); if (direct) return direct; const dm = log.decisionMakers?.find((item) => item.name || item.role); return dm ? [dm.name, dm.role].filter(Boolean).join(" / ") : "-" }
function callbackDisplay(value?: string, timeZone = "") {
  if (!value) return ""
  const local = formatDateTime(value)
  if (!timeZone) return local
  try { const date = parseDate(value); const prospect = date ? new Intl.DateTimeFormat(undefined, { timeZone, month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZoneName: "short" }).format(date) : ""; return prospect && prospect !== local ? `${prospect} / ${local} local` : prospect || local } catch { return local }
}

export function LogsPage() {
  const user = useCurrentUser().data!
  const queryClient = useQueryClient()
  const canReview = user.role === "owner" || user.role === "manager"
  const isSetter = user.role === "setter"
  const [filters, setFilters] = useState(emptyFilters)
  const [selectedLeadId, setSelectedLeadId] = useState("")
  const [status, setStatus] = useState("")
  const query = useQuery({ queryKey: ["logs"], queryFn: () => apiRequest<LogsPayload>("/api/logs") })
  const review = useMutation({ mutationFn: (body: { logId: string; qaStatus: string; qaNotes: string }) => apiRequest<{ review: { qaStatus: string; qaNotes: string } }>("/api/log-review", { method: "POST", body: JSON.stringify(body) }) })
  const logs = query.data?.logs || []
  const outcomes = query.data?.outcomes || {}
  const update = (key: keyof Filters, value: string) => setFilters((current) => ({ ...current, [key]: value }))
  const filtered = useMemo(() => logs.filter((log) => {
    const term = filters.search.trim().toLowerCase()
    if (term && ![log.businessName, log.decisionMakerName, log.decisionMakerRole, ...(log.decisionMakers || []).map((dm) => `${dm.name || ""} ${dm.role || ""}`), log.phone, log.notes, log.outcomeLabel, log.sheetName, log.address, log.category, log.website].join(" ").toLowerCase().includes(term)) return false
    if (filters.outcome && log.outcome !== filters.outcome) return false
    if (filters.sheet && log.sheetName !== filters.sheet) return false
    if (filters.recording === "yes" && !log.recordingId) return false
    if (filters.recording === "no" && log.recordingId) return false
    if (filters.queue && log.recyclingQueue?.key !== filters.queue) return false
    if (filters.qa === "unreviewed" && log.qaStatus) return false
    if (filters.qa && filters.qa !== "unreviewed" && log.qaStatus !== filters.qa) return false
    const date = parseDate(log.createdAt)
    if (filters.from && (!date || date < new Date(`${filters.from}T00:00:00`))) return false
    if (filters.to) { const end = new Date(`${filters.to}T00:00:00`); end.setDate(end.getDate() + 1); if (!date || date >= end) return false }
    return true
  }).sort((a, b) => (parseDate(b.createdAt)?.getTime() || 0) - (parseDate(a.createdAt)?.getTime() || 0)), [filters, logs])
  const activeLeadId = selectedLeadId || filtered[0]?.leadId || ""
  const history = useMemo(() => logs.filter((log) => log.leadId === activeLeadId).sort((a, b) => (parseDate(a.createdAt)?.getTime() || 0) - (parseDate(b.createdAt)?.getTime() || 0)).map((log, index) => ({ ...log, attemptNumber: index + 1 })).reverse(), [activeLeadId, logs])
  const latest = history[0]
  const outcomeOptions = [...new Map(logs.filter((log) => log.outcome).map((log) => [log.outcome!, log.outcomeLabel || outcomes[log.outcome!] || log.outcome!])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const sheets = [...new Set(logs.map((log) => log.sheetName).filter(Boolean) as string[])].sort()
  const queues = [...new Map(logs.filter((log) => log.recyclingQueue?.key).map((log) => [log.recyclingQueue!.key!, log.recyclingQueue!.label || log.recyclingQueue!.key!])).entries()].sort((a, b) => a[1].localeCompare(b[1]))

  async function saveReview(log: Log, qaStatus: string) {
    try { await review.mutateAsync({ logId: log.id, qaStatus, qaNotes: log.qaNotes || "" }); setStatus("QA status saved."); await queryClient.invalidateQueries({ queryKey: ["logs"] }) } catch (error) { setStatus(error instanceof Error ? error.message : "Request failed.") }
  }

  const columns = useMemo<ColumnDef<Log>[]>(() => {
    const list: ColumnDef<Log>[] = [
      { id: "time", header: "Time", cell: ({ row }) => <span className="mono-cell">{formatDateTime(row.original.createdAt)}</span> },
      { id: "business", header: "Business", cell: ({ row }) => row.original.businessName || "Lead" },
      { id: "decisionMaker", header: "Decision maker", cell: ({ row }) => decisionMakerLabel(row.original) },
      { id: "phone", header: "Phone", cell: ({ row }) => <span className="mono-cell">{row.original.phone || "-"}</span> },
      { id: "outcome", header: "Outcome", cell: ({ row }) => row.original.outcomeLabel || outcomes[row.original.outcome || ""] || row.original.outcome || "-" },
      { id: "duration", header: "Duration", cell: ({ row }) => <span className="mono-cell">{formatDuration(row.original.durationSec)}</span> },
      { id: "queue", header: "Queue", cell: ({ row }) => <span className="mono-cell">{row.original.recyclingQueue?.label || "-"}</span> },
      { id: "notes", header: "Notes", cell: ({ row }) => row.original.notes || "-" },
      { id: "recording", header: "Recording", cell: ({ row }) => row.original.recordingId ? <button className="mini-recording-btn" type="button" onClick={(event) => { event.stopPropagation(); if (isSetter) window.location.href = "/recordings"; else window.open(`/api/recording-audio?recordingId=${encodeURIComponent(row.original.recordingId!)}`, "_blank", "noopener") }}>{isSetter ? "View recording" : "Open recording"}</button> : "-" },
    ]
    if (canReview) list.splice(7, 0, { id: "qa", header: "QA", cell: ({ row }) => <select className="mini-select" value={row.original.qaStatus || ""} disabled={review.isPending} onClick={(event) => event.stopPropagation()} onChange={(event) => { event.stopPropagation(); void saveReview(row.original, event.target.value) }}><option value="">Unreviewed</option><option value="good">Good</option><option value="needs_review">Needs review</option><option value="bad_recording">Bad recording</option></select> })
    return list
  }, [canReview, isSetter, outcomes, review.isPending])
  const callLogs = filtered.filter((log) => log.outcome !== "skipped")
  const duration = callLogs.reduce((sum, log) => sum + (Number(log.durationSec) || 0), 0)

  return <div className="logs-shell"><header className="topbar"><div className="brand"><span className="brand-mark">VC</span><div><span className="brand-kicker">Call history</span><h1>Logs and lead history</h1><p>{status || (query.isPending ? "Loading logs" : isSetter ? `${logs.length} saved call${logs.length === 1 ? "" : "s"} in your history` : `${logs.length} total saved log${logs.length === 1 ? "" : "s"}`)}</p></div></div>{canReview ? <div className="top-actions"><button className="ghost-btn" type="button" onClick={() => window.open("/api/export/logs.csv", "_blank", "noopener,noreferrer")}>Export CSV</button><button className="ghost-btn" type="button" onClick={() => window.open("/api/export/updated.xlsx", "_blank", "noopener,noreferrer")}>Export XLSX</button></div> : null}</header>
    {query.error ? <div className="error-box">{query.error.message}</div> : null}
    <section className="logs-layout"><aside className="logs-filters"><label className="field"><span>Search</span><input type="search" placeholder="Business, phone, note" autoComplete="off" value={filters.search} onChange={(event) => update("search", event.target.value)} /></label><label className="field"><span>Outcome</span><select value={filters.outcome} onChange={(event) => update("outcome", event.target.value)}><option value="">All outcomes</option>{outcomeOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="field"><span>Sheet</span><select value={filters.sheet} onChange={(event) => update("sheet", event.target.value)}><option value="">All sheets</option>{sheets.map((sheet) => <option key={sheet}>{sheet}</option>)}</select></label><div className="date-grid"><label className="field"><span>From</span><input type="date" value={filters.from} onChange={(event) => update("from", event.target.value)} /></label><label className="field"><span>To</span><input type="date" value={filters.to} onChange={(event) => update("to", event.target.value)} /></label></div><label className="field"><span>Recording</span><select value={filters.recording} onChange={(event) => update("recording", event.target.value)}><option value="">All calls</option><option value="yes">Has recording</option><option value="no">No recording</option></select></label><label className="field"><span>Recycle queue</span><select value={filters.queue} onChange={(event) => update("queue", event.target.value)}><option value="">All queues</option>{queues.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>{canReview ? <label className="field"><span>QA</span><select value={filters.qa} onChange={(event) => update("qa", event.target.value)}><option value="">All QA states</option><option value="unreviewed">Unreviewed</option><option value="good">Good call</option><option value="needs_review">Needs review</option><option value="bad_recording">Bad recording</option></select></label> : null}<button className="secondary-btn" type="button" onClick={() => { setFilters(emptyFilters); setSelectedLeadId("") }}>Clear filters</button></aside>
      <section className="logs-main"><section className="logs-kpis"><div className="stat-tile"><span>Visible logs</span><strong>{filtered.length}</strong></div><div className="stat-tile"><span>Total calls</span><strong>{callLogs.length}</strong></div><div className="stat-tile"><span>Responses</span><strong>{callLogs.filter((log) => !noResponse.has(log.outcome || "")).length}</strong></div><div className="stat-tile"><span>Call time</span><strong>{formatDuration(duration)}</strong></div></section><div className="logs-table-wrap"><DataTable className="logs-table" columns={columns} data={filtered} selectedId={filtered.find((log) => log.leadId === activeLeadId)?.id} onRowClick={(log) => setSelectedLeadId(log.leadId)} emptyMessage={query.isPending ? "Loading saved calls." : isSetter ? "No saved calls yet. Your completed calls will appear here." : "No logs match the current filters."} /></div></section>
      <aside className="lead-history-panel"><div className="history-head"><span>Selected lead</span><strong>{latest?.businessName || "Select a log"}</strong></div><dl className="history-meta"><div><dt>Attempts</dt><dd>{history.filter((log) => log.outcome !== "skipped").length}</dd></div><div><dt>Last outcome</dt><dd>{latest?.outcomeLabel || (latest?.outcome ? outcomes[latest.outcome] : "") || latest?.outcome || "-"}</dd></div><div><dt>Phone</dt><dd>{latest?.phone || "-"}</dd></div><div><dt>Decision maker</dt><dd>{latest ? decisionMakerLabel(latest) : "-"}</dd></div></dl><div className="history-list">{history.length ? history.map((log) => <article className="history-item" key={log.id}><strong>Attempt {log.attemptNumber} · {log.outcomeLabel || log.outcome}</strong><span>{[formatDateTime(log.createdAt), log.sheetName || "-", decisionMakerLabel(log), formatDuration(log.durationSec)].filter((item) => item && item !== "-").join(" · ")}</span><p>{log.notes || "No notes."}</p><div className="mini-history-followup">{log.recyclingQueue?.label || "Review"} · QA: {log.qaStatus || "Unreviewed"}</div>{log.callbackAt || log.meetingAt || log.outcome === "callback" ? <div className="mini-history-followup">{[log.callbackAt ? `Callback: ${callbackDisplay(log.callbackAt, log.callbackTimezone) || log.callbackAt}` : "Callback: time not set", log.meetingAt ? `Meeting: ${formatDateTime(log.meetingAt)}` : ""].filter(Boolean).join(" · ")}</div> : null}{log.recordingId ? <button className="mini-recording-btn" type="button" onClick={() => isSetter ? window.location.href = "/recordings" : window.open(`/api/recording-audio?recordingId=${encodeURIComponent(log.recordingId!)}`, "_blank", "noopener")}>{isSetter ? "View recording" : "Open recording"}</button> : null}</article>) : <div className="history-empty">Click a row to inspect that lead&apos;s full call history.</div>}</div><div className="history-actions">{canReview ? <button className="secondary-btn" type="button" disabled={!latest} onClick={() => { if (latest) window.location.href = `/leads?leadId=${encodeURIComponent(latest.leadId)}` }}>Open Lead</button> : null}<button className="primary-btn" type="button" disabled={!latest} onClick={() => { if (latest) window.location.href = `${LEGACY_ORIGIN}/?leadId=${encodeURIComponent(latest.leadId)}&phone=${encodeURIComponent(latest.phone || "")}&autocall=1` }}>Call Lead</button></div></aside>
    </section></div>
}
