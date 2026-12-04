import { useEffect, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useSearchParams } from "react-router-dom"

import { Download } from "lucide-react"

import { LabeledField, Pill } from "@/components/product/page"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Sheet, SheetDescription, SheetHeader, SheetPanel, SheetPopup, SheetTitle } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"
import { cn } from "@/lib/utils"
import { formatDateTime } from "./format"
import type { SheetsStatus } from "./types"

// Side panel opened from the sidebar (?tool=sync or ?tool=export).
export function ConsoleTools() {
  const user = useCurrentUser().data!
  const [params, setParams] = useSearchParams()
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
    setSheetMessage(history ? "Syncing KPI history…" : `Syncing ${kind === "kpi" ? "KPI" : "transcript"} rows…`)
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
    const statusLabel = sync?.ready ? "Ready" : sync?.configured ? "Credentials needed" : "Setup needed"
    return (
      <section className="flex flex-col gap-3 rounded-xl border p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <strong className="text-sm font-semibold">{label}</strong>
            <span className="font-mono text-xs text-muted-foreground">{sync?.lastSyncAt ? `Last sync ${formatDateTime(sync.lastSyncAt)}` : "Never synced"}{typeof sync?.pendingRows === "number" ? ` - ${sync.pendingRows} pending` : ""}</span>
          </div>
          <Pill tone={sync?.ready ? "success" : "warning"}>{statusLabel}</Pill>
        </div>
        {user.role === "owner" ? <>
          <LabeledField label="Spreadsheet ID"><Input className="font-mono [&_input]:text-xs" value={sheetId} autoComplete="off" onChange={(event) => isKpi ? setKpiSheetId(event.target.value) : setTranscriptSheetId(event.target.value)} /></LabeledField>
          <LabeledField label="Auto sync"><NativeSelect value={interval} onChange={(event) => isKpi ? setKpiSheetInterval(event.target.value) : setTranscriptSheetInterval(event.target.value)}><option value="0">Off</option><option value="10">Every 10 minutes</option><option value="15">Every 15 minutes</option><option value="30">Every 30 minutes</option><option value="60">Every hour</option></NativeSelect></LabeledField>
          <label className="flex cursor-pointer items-center gap-2.5 text-[13px]"><Switch checked={enabled} onCheckedChange={(checked) => isKpi ? setKpiSheetEnabled(checked) : setTranscriptSheetEnabled(checked)} />Run while VoiceCake is open</label>
        </> : null}
        <div className="flex flex-wrap gap-2">
          {user.role === "owner" ? <Button variant="outline" type="button" disabled={sheetBusy} onClick={() => { void saveSheetSettings(kind) }}>Save</Button> : null}
          <Button type="button" disabled={sheetBusy} onClick={() => { void runSheetSync(kind) }}>Sync now</Button>
          {isKpi ? <Button variant="outline" type="button" disabled={sheetBusy} onClick={() => { void runSheetSync(kind, true) }}>Sync all history</Button> : null}
        </div>
      </section>
    )
  }

  function closeTool() {
    setParams((currentParams) => {
      const next = new URLSearchParams(currentParams)
      next.delete("tool")
      return next
    }, { replace: true })
  }

  return (
      <Sheet open={canManageSheets && ["sync", "export"].includes(params.get("tool") || "")} onOpenChange={(open) => { if (!open) closeTool() }}>
        <SheetPopup side="left" className="vc-tokens">
          <SheetHeader>
            <SheetTitle>{params.get("tool") === "sync" ? "Sync" : "Export"}</SheetTitle>
            <SheetDescription>{params.get("tool") === "sync" ? "Manage Google Sheets connections and run syncs." : "Download Console data for the selected period."}</SheetDescription>
          </SheetHeader>
          <SheetPanel className="flex flex-col gap-4">
            {params.get("tool") === "sync" ? <>
              {syncPanel("kpi", "Performance sheet", kpiSheets.data)}
              {syncPanel("transcript", "Transcript sheet", transcriptSheets.data)}
              {sheetMessage ? <p className={cn("font-mono text-xs", sheetBusy ? "text-muted-foreground" : /finished|saved/.test(sheetMessage) ? "text-success-foreground" : "text-destructive-foreground")} role="status">{sheetMessage}</p> : null}
            </> : (
              <form className="flex flex-col gap-3.5" method="get" action="/api/export/console">
                <LabeledField label="Data"><NativeSelect name="type" value={exportType} onChange={(event) => { setExportType(event.target.value); if (event.target.value === "everything" && exportFormat === "csv") setExportFormat("xlsx") }}><option value="performance">Performance</option><option value="logs">Logs</option><option value="transcriptions">Transcriptions</option><option value="analysis_pack">Call analysis pack</option><option value="everything">Everything</option></NativeSelect></LabeledField>
                <LabeledField label="Format"><NativeSelect name="format" value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}><option value="xlsx">Excel</option>{exportType !== "everything" ? <option value="csv">CSV</option> : null}<option value="json">JSON</option></NativeSelect></LabeledField>
                <LabeledField label="Period"><NativeSelect name="range" value={exportRange} onChange={(event) => setExportRange(event.target.value)}><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="this_week">This week</option><option value="last_week">Last week</option><option value="all_time">All time</option><option value="custom">Custom</option></NativeSelect></LabeledField>
                {exportRange === "custom" ? <div className="grid grid-cols-2 gap-2.5"><LabeledField label="From"><Input name="from" type="date" required /></LabeledField><LabeledField label="To"><Input name="to" type="date" required /></LabeledField></div> : null}
                <Button type="submit" size="lg" className="mt-1"><Download aria-hidden="true" />Download</Button>
              </form>
            )}
          </SheetPanel>
        </SheetPopup>
      </Sheet>
  )
}
