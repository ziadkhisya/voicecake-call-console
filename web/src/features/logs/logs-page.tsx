import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { CallLog } from "@shared/api"

import { Field, PageHead, Select, Stats, Table, type Column } from "@/components/kit"
import { optionsFrom, useFilters } from "@/lib/filters"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"
import { callbackTime, dateTime, duration, localDay, personLabel, plural, toDate } from "@/lib/format"

const NO_RESPONSE = new Set(["no_answer", "voicemail", "busy"])
const QA = [["good", "Good call"], ["needs_review", "Needs review"], ["bad_recording", "Bad recording"]] as const
const EMPTY = { search: "", outcome: "", sheet: "", from: "", to: "", recording: "", qa: "" }
const time = (log: CallLog) => toDate(log.createdAt)?.getTime() || 0

function matches(log: CallLog, f: typeof EMPTY) {
  const term = f.search.trim().toLowerCase()
  const day = localDay(log.createdAt)
  return (!term || [log.businessName, personLabel(log), log.phone, log.notes, log.outcomeLabel, log.sheetName, log.address, log.category, log.website].join(" ").toLowerCase().includes(term))
    && (!f.outcome || log.outcome === f.outcome) && (!f.sheet || log.sheetName === f.sheet)
    && (!f.recording || (f.recording === "yes") === Boolean(log.recordingId))
    && (!f.qa || (f.qa === "unreviewed" ? !log.qaStatus : log.qaStatus === f.qa))
    && (!f.from || day >= f.from) && (!f.to || day <= f.to)
}

export function LogsPage() {
  const user = useCurrentUser().data!
  const canReview = user.role === "owner" || user.role === "manager"
  const isSetter = user.role === "setter"
  const queryClient = useQueryClient()
  const [filters, set, reset] = useFilters(EMPTY)
  const [leadId, setLeadId] = useState("")
  const [status, setStatus] = useState("")
  const query = useQuery({ queryKey: ["logs"], queryFn: () => apiRequest<{ logs: CallLog[] }>("/api/logs") })
  const review = useMutation({
    mutationFn: (body: { logId: string; qaStatus: string; qaNotes: string }) => apiRequest("/api/log-review", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => { setStatus("QA status saved."); return queryClient.invalidateQueries({ queryKey: ["logs"] }) },
    onError: (error) => setStatus(error.message),
  })
  const logs = query.data?.logs || []
  const rows = logs.filter((log) => matches(log, filters)).sort((a, b) => time(b) - time(a))
  const calls = rows.filter((log) => log.outcome !== "skipped")
  const activeLead = leadId || rows[0]?.leadId || ""
  const history = logs.filter((log) => log.leadId === activeLead).sort((a, b) => time(b) - time(a))
  const latest = history[0]

  const openRecording = (log: CallLog) => isSetter ? (window.location.href = "/recordings") : window.open(`/api/recording-audio?recordingId=${encodeURIComponent(log.recordingId)}`, "_blank", "noopener")
  const recordingButton = (log: CallLog) => log.recordingId ? <button className="btn small" type="button" onClick={(event) => { event.stopPropagation(); openRecording(log) }}>{isSetter ? "View recording" : "Open recording"}</button> : "-"
  const columns: Column<CallLog>[] = [
    ["Time", (log) => <span className="mono">{dateTime(log.createdAt)}</span>],
    ["Business", (log) => log.businessName || "Lead"],
    ["Decision maker", personLabel],
    ["Phone", (log) => <span className="mono">{log.phone || "-"}</span>],
    ["Outcome", (log) => log.outcomeLabel || "-"],
    ["Duration", (log) => <span className="mono">{duration(log.durationSec)}</span>],
    ...canReview ? [["QA", (log: CallLog) => <select value={log.qaStatus} disabled={review.isPending} onClick={(event) => event.stopPropagation()} onChange={(event) => review.mutate({ logId: log.id, qaStatus: event.target.value, qaNotes: log.qaNotes })}><option value="">Unreviewed</option>{QA.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>] as const] : [],
    ["Notes", (log) => log.notes || "-"],
    ["Recording", recordingButton],
  ]

  return <div className="page">
    <PageHead eyebrow="Call history" title="Logs and lead history" sub={status || (query.isPending ? "Loading logs" : `${plural(logs.length, isSetter ? "saved call" : "saved log")}${isSetter ? " in your history" : ""}`)}>
      {canReview ? <a className="btn" href="/api/export/logs.csv" download>Export CSV</a> : null}
    </PageHead>
    {query.error ? <div className="error">{query.error.message}</div> : null}
    <section className="split">
      <aside className="panel">
        <Field label="Search"><input type="search" placeholder="Business, phone, note" value={filters.search} onChange={(event) => set("search")(event.target.value)} /></Field>
        <Select label="Outcome" all="All outcomes" value={filters.outcome} onChange={set("outcome")} options={optionsFrom(logs, (log) => [log.outcome, log.outcomeLabel])} />
        <Select label="Sheet" all="All sheets" value={filters.sheet} onChange={set("sheet")} options={optionsFrom(logs, (log) => [log.sheetName, log.sheetName])} />
        <div className="row two"><Field label="From"><input type="date" value={filters.from} onChange={(event) => set("from")(event.target.value)} /></Field><Field label="To"><input type="date" value={filters.to} onChange={(event) => set("to")(event.target.value)} /></Field></div>
        <Select label="Recording" all="All calls" value={filters.recording} onChange={set("recording")} options={[["yes", "Has recording"], ["no", "No recording"]]} />
        {canReview ? <Select label="QA" all="All QA states" value={filters.qa} onChange={set("qa")} options={[["unreviewed", "Unreviewed"], ...QA]} /> : null}
        <button className="btn" type="button" onClick={() => { reset(); setLeadId("") }}>Clear filters</button>
      </aside>
      <section className="panel stack">
        <Stats items={[["Visible logs", rows.length], ["Total calls", calls.length], ["Responses", calls.filter((log) => !NO_RESPONSE.has(log.outcome)).length], ["Call time", duration(calls.reduce((sum, log) => sum + log.durationSec, 0))]]} />
        <Table columns={columns} rows={rows} selected={rows.find((log) => log.leadId === activeLead)?.id} onSelect={(log) => setLeadId(log.leadId)}
          empty={query.isPending ? "Loading saved calls." : isSetter ? "No saved calls yet. Your completed calls will appear here." : "No logs match the current filters."} />
      </section>
      <aside className="panel">
        <div><span className="eyebrow">Selected lead</span><h2>{latest?.businessName || "Select a log"}</h2></div>
        <dl className="meta">
          <div><dt>Attempts</dt><dd>{history.filter((log) => log.outcome !== "skipped").length}</dd></div>
          <div><dt>Last outcome</dt><dd>{latest?.outcomeLabel || "-"}</dd></div>
          <div><dt>Phone</dt><dd>{latest?.phone || "-"}</dd></div>
          <div><dt>Decision maker</dt><dd>{latest ? personLabel(latest) : "-"}</dd></div>
        </dl>
        <div className="list">{history.length ? history.map((log, index) => <article className="card" key={log.id}>
          <strong>Attempt {history.length - index} · {log.outcomeLabel}</strong>
          <span className="muted">{[dateTime(log.createdAt), log.sheetName, personLabel(log), duration(log.durationSec)].filter((item) => item && item !== "-").join(" · ")}</span>
          <p>{log.notes || "No notes."}</p>
          <span className="muted">QA: {QA.find(([value]) => value === log.qaStatus)?.[1] || "Unreviewed"}</span>
          {log.callbackAt || log.meetingAt || log.outcome === "callback" ? <span className="muted">{[`Callback: ${log.callbackAt ? callbackTime(log.callbackAt, log.callbackTimezone) : "time not set"}`, log.meetingAt && `Meeting: ${dateTime(log.meetingAt)}`].filter(Boolean).join(" · ")}</span> : null}
          {log.recordingId ? recordingButton(log) : null}
        </article>) : <p className="empty">Click a row to see that lead&apos;s full call history.</p>}</div>
        <div className="row two">
          {canReview ? <a className="btn" aria-disabled={!latest} href={latest ? `/leads?leadId=${encodeURIComponent(latest.leadId)}` : undefined}>Open lead</a> : null}
          <a className="btn primary" aria-disabled={!latest} href={latest ? `/?leadId=${encodeURIComponent(latest.leadId)}&phone=${encodeURIComponent(latest.phone)}&autocall=1` : undefined}>Call lead</a>
        </div>
      </aside>
    </section>
  </div>
}
