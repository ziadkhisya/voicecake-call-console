import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { ColumnDef } from "@tanstack/react-table"

import { Download, Phone, Play } from "lucide-react"

import { DataTable } from "@/components/product/data-patterns"
import { Eyebrow, FactGrid, FilterPanel, LabeledField, Page, PageHeader, Panel, Pill, StatGrid, StatTile, outcomeTone } from "@/components/product/page"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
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
const LEGACY_ORIGIN = ""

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
      { id: "time", header: "Time", cell: ({ row }) => <span className="whitespace-nowrap font-mono text-xs text-muted-foreground tabular-nums">{formatDateTime(row.original.createdAt)}</span> },
      { id: "business", header: "Business", cell: ({ row }) => <strong className="font-semibold">{row.original.businessName || "Lead"}</strong> },
      { id: "decisionMaker", header: "Decision maker", cell: ({ row }) => <span className="text-muted-foreground">{decisionMakerLabel(row.original)}</span> },
      { id: "phone", header: "Phone", cell: ({ row }) => <span className="whitespace-nowrap font-mono text-xs tabular-nums">{row.original.phone || "-"}</span> },
      { id: "outcome", header: "Outcome", cell: ({ row }) => <Pill tone={outcomeTone(row.original.outcome)}>{row.original.outcomeLabel || outcomes[row.original.outcome || ""] || row.original.outcome || "-"}</Pill> },
      { id: "duration", header: "Duration", cell: ({ row }) => <span className="font-mono text-xs tabular-nums">{formatDuration(row.original.durationSec)}</span> },
      { id: "queue", header: "Queue", cell: ({ row }) => <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">{row.original.recyclingQueue?.label || "-"}</span> },
      { id: "notes", header: "Notes", cell: ({ row }) => <span className="line-clamp-3 max-w-64 text-muted-foreground">{row.original.notes || "-"}</span> },
      { id: "recording", header: "Recording", cell: ({ row }) => row.original.recordingId ? <Button size="xs" variant="outline" onClick={(event) => { event.stopPropagation(); if (isSetter) window.location.href = "/recordings"; else window.open(`/api/recording-audio?recordingId=${encodeURIComponent(row.original.recordingId!)}`, "_blank", "noopener") }}><Play aria-hidden="true" />{isSetter ? "View recording" : "Open recording"}</Button> : <span className="text-muted-foreground">-</span> },
    ]
    if (canReview) list.splice(7, 0, { id: "qa", header: "QA", cell: ({ row }) => <NativeSelect size="sm" className="w-36" aria-label={`QA for ${row.original.businessName || "call"}`} value={row.original.qaStatus || ""} disabled={review.isPending} onClick={(event) => event.stopPropagation()} onChange={(event) => { event.stopPropagation(); void saveReview(row.original, event.target.value) }}><option value="">Unreviewed</option><option value="good">Good</option><option value="needs_review">Needs review</option><option value="bad_recording">Bad recording</option></NativeSelect> })
    return list
  }, [canReview, isSetter, outcomes, review.isPending])
  const callLogs = filtered.filter((log) => log.outcome !== "skipped")
  const duration = callLogs.reduce((sum, log) => sum + (Number(log.durationSec) || 0), 0)
  const statusLine = status || (query.isPending ? "Loading logs" : isSetter ? `${logs.length} saved call${logs.length === 1 ? "" : "s"} in your history` : `${logs.length} total saved log${logs.length === 1 ? "" : "s"}`)

  return (
    <Page>
      <PageHeader
        kicker="Call history"
        title="Logs and lead history"
        status={statusLine}
        actions={canReview ? <>
          <Button variant="outline" onClick={() => window.open("/api/export/logs.csv", "_blank", "noopener,noreferrer")}><Download aria-hidden="true" />Export CSV</Button>
          <Button variant="outline" onClick={() => window.open("/api/export/updated.xlsx", "_blank", "noopener,noreferrer")}><Download aria-hidden="true" />Export XLSX</Button>
        </> : null}
      />
      {query.error ? <Alert variant="error"><AlertDescription>{query.error.message}</AlertDescription></Alert> : null}

      <FilterPanel>
        <LabeledField label="Search" className="col-span-2">
          <Input type="search" placeholder="Business, phone, note" autoComplete="off" value={filters.search} onChange={(event) => update("search", event.target.value)} />
        </LabeledField>
        <LabeledField label="Outcome"><NativeSelect value={filters.outcome} onChange={(event) => update("outcome", event.target.value)}><option value="">All outcomes</option>{outcomeOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeSelect></LabeledField>
        <LabeledField label="Sheet"><NativeSelect value={filters.sheet} onChange={(event) => update("sheet", event.target.value)}><option value="">All sheets</option>{sheets.map((sheet) => <option key={sheet}>{sheet}</option>)}</NativeSelect></LabeledField>
        <LabeledField label="From"><Input type="date" value={filters.from} onChange={(event) => update("from", event.target.value)} /></LabeledField>
        <LabeledField label="To"><Input type="date" value={filters.to} onChange={(event) => update("to", event.target.value)} /></LabeledField>
        <LabeledField label="Recording"><NativeSelect value={filters.recording} onChange={(event) => update("recording", event.target.value)}><option value="">All calls</option><option value="yes">Has recording</option><option value="no">No recording</option></NativeSelect></LabeledField>
        <LabeledField label="Recycle queue"><NativeSelect value={filters.queue} onChange={(event) => update("queue", event.target.value)}><option value="">All queues</option>{queues.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeSelect></LabeledField>
        {canReview ? <LabeledField label="QA"><NativeSelect value={filters.qa} onChange={(event) => update("qa", event.target.value)}><option value="">All QA states</option><option value="unreviewed">Unreviewed</option><option value="good">Good call</option><option value="needs_review">Needs review</option><option value="bad_recording">Bad recording</option></NativeSelect></LabeledField> : null}
        <Button variant="outline" onClick={() => { setFilters(emptyFilters); setSelectedLeadId("") }}>Clear filters</Button>
      </FilterPanel>

      <StatGrid aria-label="Totals">
        <StatTile label="Visible logs" value={filtered.length} />
        <StatTile label="Total calls" value={callLogs.length} />
        <StatTile label="Responses" value={callLogs.filter((log) => !noResponse.has(log.outcome || "")).length} />
        <StatTile label="Call time" value={formatDuration(duration)} />
      </StatGrid>

      <div className="flex flex-wrap items-start gap-4">
        <Panel aria-label="Call logs" className="flex-[999_1_640px] overflow-hidden">
          <DataTable columns={columns} data={filtered} minWidth="1080px" selectedId={filtered.find((log) => log.leadId === activeLeadId)?.id} onRowClick={(log) => setSelectedLeadId(log.leadId)} emptyMessage={query.isPending ? "Loading saved calls." : isSetter ? "No saved calls yet. Your completed calls will appear here." : "No logs match the current filters."} />
        </Panel>

        <Panel aria-label="Selected lead" className="flex max-w-full flex-[1_1_340px] flex-col xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] xl:overflow-y-auto">
          <div className="flex flex-col gap-3 px-4 py-3.5">
            <div className="flex min-w-0 flex-col gap-1"><Eyebrow>Selected lead</Eyebrow><strong className="truncate text-[17px] font-semibold">{latest?.businessName || "Select a log"}</strong></div>
            <FactGrid items={[
              ["Attempts", <span key="attempts" className="font-mono tabular-nums">{history.filter((log) => log.outcome !== "skipped").length}</span>],
              ["Last outcome", latest ? <Pill tone={outcomeTone(latest.outcome)}>{latest.outcomeLabel || (latest.outcome ? outcomes[latest.outcome] : "") || latest.outcome || "-"}</Pill> : "-"],
              ["Phone", <span key="phone" className="font-mono text-[13px] tabular-nums">{latest?.phone || "-"}</span>],
              ["Decision maker", latest ? decisionMakerLabel(latest) : "-"],
            ]} />
          </div>
          <ol className="flex flex-col border-t px-4">
            {history.length ? history.map((log) => (
              <li key={log.id} className="flex flex-col gap-1.5 border-b py-3 last:border-b-0">
                <div className="flex items-center justify-between gap-2"><strong className="text-[13px] font-semibold">Attempt {log.attemptNumber}</strong><Pill tone={outcomeTone(log.outcome)}>{log.outcomeLabel || log.outcome}</Pill></div>
                <span className="font-mono text-xs text-muted-foreground">{[formatDateTime(log.createdAt), log.sheetName || "-", decisionMakerLabel(log), formatDuration(log.durationSec)].filter((item) => item && item !== "-").join(" · ")}</span>
                <p className="text-[13px] leading-relaxed">{log.notes || "No notes."}</p>
                <span className="font-mono text-xs text-muted-foreground">{log.recyclingQueue?.label || "Review"} · QA: {log.qaStatus || "Unreviewed"}</span>
                {log.callbackAt || log.meetingAt || log.outcome === "callback" ? <span className="font-mono text-xs text-info-foreground">{[log.callbackAt ? `Callback: ${callbackDisplay(log.callbackAt, log.callbackTimezone) || log.callbackAt}` : "Callback: time not set", log.meetingAt ? `Meeting: ${formatDateTime(log.meetingAt)}` : ""].filter(Boolean).join(" · ")}</span> : null}
                {log.recordingId ? <Button size="xs" variant="outline" className="self-start" onClick={() => isSetter ? window.location.href = "/recordings" : window.open(`/api/recording-audio?recordingId=${encodeURIComponent(log.recordingId!)}`, "_blank", "noopener")}><Play aria-hidden="true" />{isSetter ? "View recording" : "Open recording"}</Button> : null}
              </li>
            )) : <li className="py-6 text-center text-sm text-muted-foreground">Click a row to inspect that lead&apos;s full call history.</li>}
          </ol>
          <div className="mt-auto flex gap-2 border-t px-4 py-3.5">
            {canReview ? <Button variant="outline" className="flex-1" disabled={!latest} onClick={() => { if (latest) window.location.href = `/leads?leadId=${encodeURIComponent(latest.leadId)}` }}>Open Lead</Button> : null}
            <Button className="flex-1" disabled={!latest} onClick={() => { if (latest) window.location.href = `${LEGACY_ORIGIN}/?leadId=${encodeURIComponent(latest.leadId)}&phone=${encodeURIComponent(latest.phone || "")}&autocall=1` }}><Phone aria-hidden="true" />Call Lead</Button>
          </div>
        </Panel>
      </div>
    </Page>
  )
}
