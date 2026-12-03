// Console side pieces: live performance rail, lead history modal, and the Sync / Export tools modal.
import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useSearchParams } from "react-router-dom"

import { Bar, Field, Modal, Select, Stats } from "@/components/kit"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"
import { dateTime, duration, plural } from "@/lib/format"
import { useRun } from "@/lib/hooks"
import { kpiPath, percent } from "./format"
import { OUTCOME_LABELS } from "./outcomes"
import type { KpiPayload, Lead, Log, SheetsStatus } from "./types"

const n = (value?: number | string) => Number(value) || 0
const RANGES = [["today", "Today"], ["yesterday", "Yesterday"], ["this_week", "This week"], ["last_week", "Last week"], ["all", "All time"]] as const
const MIX = [["Booked", "booked"], ["Callbacks set", "callback"], ["Not interested", "not interested"], ["No answer", "no answer"]] as const

export function PerformanceRail({ target }: { target: number }) {
  const [range, setRange] = useState("today")
  const query = useQuery({ queryKey: ["console-performance", range], queryFn: () => apiRequest<KpiPayload>(kpiPath(range)) })
  const k = query.data?.summary || {}
  const mix = query.data?.breakdowns?.outcomes || []
  const count = (word: string) => mix.reduce((sum, item) => sum + (String(item.name || item.label || "").toLowerCase().includes(word) ? n(item.count) : 0), 0)
  const total = mix.reduce((sum, item) => sum + n(item.count), 0)
  const calls = n(k.totalCalls)
  const funnel = [["Calls", calls, calls], ["Responses", n(k.responses), calls], ["DM reached", n(k.dmReached), n(k.responses)], ["Pitched", n(k.pitched), n(k.dmReached)], ["Resonated", n(k.resonated), n(k.pitched)], ["Booked", n(k.booked), n(k.pitched)]] as const
  return <aside className="panel rail" aria-label="Console analytics" aria-busy={query.isFetching}>
    <section className="list">
      <div className="row"><Select label="Live performance" value={range} onChange={setRange} options={RANGES} /><button className="btn" type="button" aria-label="Refresh performance" disabled={query.isFetching} onClick={() => void query.refetch()}>↻</button></div>
      {query.error ? <div className="error">{query.error.message}</div> : null}
      <div className="row"><span className="eyebrow">Call funnel</span><a className="push muted" href="/kpis">Open KPIs</a></div>
      {funnel.map(([label, value, base]) => <Bar key={label} label={label} note={value} value={label === "Calls" ? "100%" : percent(value, base)} percent={base ? (value / base) * 100 : 0} />)}
    </section>
    <section className="list">
      <Stats items={[["Callbacks", n(k.callbacks)], ["Gatekeepers", n(k.gatekeepers) || count("gatekeeper")]]} />
      <Bar label="Session goal" note={`${calls} / ${target} calls`} value={percent(calls, target)} percent={(calls / Math.max(1, target)) * 100} />
    </section>
    <section className="list">
      <div className="row"><span className="eyebrow">Outcome mix</span><a className="push muted" href="/logs">Open logs</a></div>
      {MIX.map(([label, word]) => { const value = count(word); return <Bar key={label} label={label} note={value} value={percent(value, total)} percent={total ? (value / total) * 100 : 0} /> })}
    </section>
  </aside>
}

const outcomeLabel = (log?: Log) => OUTCOME_LABELS[log?.outcome || ""] || log?.outcomeLabel || log?.outcome || "-"

export function HistoryModal({ open, lead, history, callbackAt, onClose }: { open: boolean; lead?: Lead; history: Log[]; callbackAt?: string; onClose: () => void }) {
  return <Modal open={open} onClose={onClose} title={lead?.businessName || "Lead history"} sub={lead ? `${lead.sheetName || "-"} · Row ${lead.rowNumber || "-"}` : "No lead selected"}>
    <section>
      <Stats items={[["Attempts", history.filter((log) => log.outcome !== "skipped").length], ["Latest outcome", outcomeLabel(history[0])], ["Callback", callbackAt ? dateTime(callbackAt) : "Not set"]]} />
      {history.length ? history.map((log, index) => <article className="card" key={log.id || `${log.createdAt}-${index}`}>
        <div className="row"><strong>Attempt {history.length - index}</strong><span className="chip push">{outcomeLabel(log)}</span></div>
        <span className="muted">{dateTime(log.createdAt)} · {duration(n(log.durationSec))}</span>
        <p>{log.notes || "No notes."}</p>
        {log.callbackAt ? <small>Callback: {dateTime(log.callbackAt)}</small> : null}
        {log.meetingAt ? <small>Meeting: {dateTime(log.meetingAt)}</small> : null}
        {log.recordingId ? <a href={`/api/recording-audio?recordingId=${encodeURIComponent(log.recordingId)}`} target="_blank" rel="noreferrer">Open recording</a> : null}
      </article>) : <p className="empty">No previous attempts for this lead.</p>}
    </section>
  </Modal>
}

const SYNC = { kpi: ["/api/google-sheets-sync", "Performance sheet", "KPI"], transcript: ["/api/google-transcript-sheets-sync", "Transcript sheet", "Transcript"] } as const
const INTERVALS = [["0", "Off"], ["10", "Every 10 minutes"], ["15", "Every 15 minutes"], ["30", "Every 30 minutes"], ["60", "Every hour"]] as const
type SyncForm = { spreadsheetId: string; enabled: boolean; autoSyncMinutes: string }

function SyncSection({ kind, owner }: { kind: keyof typeof SYNC; owner: boolean }) {
  const [endpoint, title, short] = SYNC[kind]
  const status = useQuery({ queryKey: ["console-sheets", kind], queryFn: () => apiRequest<SheetsStatus>(endpoint) })
  const data = status.data
  const [form, setForm] = useState<SyncForm | null>(null)
  const shown = form || { spreadsheetId: data?.spreadsheetId || "", enabled: data?.enabled !== false, autoSyncMinutes: String(data?.autoSyncMinutes || 0) }
  const edit = (patch: Partial<SyncForm>) => setForm({ ...shown, ...patch })
  const { busy, message, error, run } = useRun(() => status.refetch())
  const save = () => apiRequest(endpoint, { method: "POST", body: JSON.stringify({ ...shown, spreadsheetId: shown.spreadsheetId.trim(), autoSyncMinutes: Number(shown.autoSyncMinutes) }) })
  // Owners save the form first so a sync always uses what is on screen.
  const sync = (history = false) => run(async () => {
    if (owner) await save()
    const result = await apiRequest<{ written?: number; rowCounts?: Record<string, number> }>(`${endpoint}/run`, { method: "POST", body: JSON.stringify(history ? { mode: "history" } : {}) })
    const written = result.written ?? Object.values(result.rowCounts || {}).reduce((sum, value) => sum + n(value), 0)
    return `${history ? "History sync" : "Sync"} finished: ${plural(written, "row")} written.`
  })
  return <section className="card">
    <div className="row"><strong>{title}</strong><span className="chip push">{data?.ready ? "Ready" : data?.configured ? "Credentials needed" : "Setup needed"}</span></div>
    <small className="muted">{data?.lastSyncAt ? `Last sync ${dateTime(data.lastSyncAt)}` : "Never synced"}{typeof data?.pendingRows === "number" ? ` - ${data.pendingRows} pending` : ""}</small>
    {owner ? <>
      <Field label="Spreadsheet ID"><input value={shown.spreadsheetId} autoComplete="off" onChange={(event) => edit({ spreadsheetId: event.target.value })} /></Field>
      <Select label="Auto sync" value={shown.autoSyncMinutes} onChange={(value) => edit({ autoSyncMinutes: value })} options={INTERVALS} />
      <label className="row"><input className="check" type="checkbox" checked={shown.enabled} onChange={(event) => edit({ enabled: event.target.checked })} />Run while VoiceCake is open</label>
    </> : null}
    <div className="row">
      {owner ? <button className="btn" type="button" disabled={busy} onClick={() => void run(async () => { await save(); return `${short} Sheets settings saved.` })}>Save</button> : null}
      <button className="btn" type="button" disabled={busy} onClick={() => void sync()}>Sync now</button>
      {kind === "kpi" ? <button className="btn" type="button" disabled={busy} onClick={() => void sync(true)}>Sync all history</button> : null}
    </div>
    {busy ? <p className="muted" role="status">Working…</p> : error ? <div className="error">{error}</div> : message ? <p className="muted" role="status">{message}</p> : null}
  </section>
}

// Opened from the sidebar (?tool=sync or ?tool=export) for owners and managers.
export function ConsoleTools() {
  const user = useCurrentUser().data!
  const [params, setParams] = useSearchParams()
  const tool = params.get("tool")
  const owner = user.role === "owner"
  const close = () => setParams((current) => { const next = new URLSearchParams(current); next.delete("tool"); return next }, { replace: true })
  return <Modal open={(owner || user.role === "manager") && (tool === "sync" || tool === "export")} onClose={close} title={tool === "sync" ? "Sync" : "Export"} sub={tool === "sync" ? "Manage Google Sheets connections and run syncs." : "Every saved call log you can see, as a CSV file."}>
    {tool === "sync" ? <section><SyncSection kind="kpi" owner={owner} /><SyncSection kind="transcript" owner={owner} /></section> : <a className="btn primary" href="/api/export/logs.csv" download>Download CSV</a>}
  </Modal>
}
