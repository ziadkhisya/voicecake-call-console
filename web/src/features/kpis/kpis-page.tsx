import type * as React from "react"
import { useEffect, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { LineChart } from "echarts/charts"
import { GridComponent, TooltipComponent } from "echarts/components"
import * as echarts from "echarts/core"
import { CanvasRenderer } from "echarts/renderers"

import { EmptyState, Eyebrow, FilterPanel, LabeledField, Page, PageHeader, Panel, PanelHeader, Pill } from "@/components/product/page"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Skeleton } from "@/components/ui/skeleton"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"
import { cn } from "@/lib/utils"

echarts.use([LineChart, GridComponent, TooltipComponent, CanvasRenderer])

type OptionRow = { id?: string; name: string; count?: number; selectedCount?: number }
type Filters = { from: string; to: string; period: string; campaignId: string; setterUserId: string; sheet: string; category: string; phoneType: string }
type Metric = { key: string; label: string; value: number; suffix?: string; helper?: string; delta?: { label?: string; tone?: string } }
type TrendPoint = { label: string; calls?: number; responseRate?: number; pitchRate?: number; bookingRateFromPitched?: number; [key: string]: string | number | undefined }
type Breakdown = { name: string; calls?: number; responseRate?: number; dmReached?: number; pitched?: number; resonated?: number; booked?: number }
type KpiPayload = {
  filters?: { from?: string; to?: string }
  summary?: { totalCalls?: number }
  cards?: Metric[]
  trend?: TrendPoint[]
  funnel?: Array<{ label: string; value?: number; fromPrevious?: number; fromCalls?: number }>
  groups?: Array<{ title: string; items: Metric[] }>
  breakdowns?: { setters?: Breakdown[]; campaigns?: Breakdown[]; days?: Breakdown[]; sheets?: Breakdown[]; categories?: Breakdown[]; outcomes?: Array<{ label: string; count: number; rate?: number }> }
  quality?: { qaQueue?: Array<{ businessName?: string; setterName?: string; campaignName?: string; transcriptStatus?: string; outcomeLabel?: string }> }
}
type KpiOptions = { campaigns?: OptionRow[]; setters?: OptionRow[]; sheets?: OptionRow[]; categories?: OptionRow[]; phoneTypes?: OptionRow[] }

function isoDate(daysAgo = 0) {
  const date = new Date()
  date.setDate(date.getDate() - daysAgo)
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function number(value?: number) {
  const numeric = Number(value) || 0
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: numeric >= 10 ? 0 : 1 }).format(numeric)
}

/** Reads the chart colours from the page tokens so the canvas chart follows light and dark mode. */
function chartPalette(element: HTMLElement) {
  const style = getComputedStyle(element)
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  return {
    series: [read("--chart-1", "#0b8f7d"), read("--chart-2", "#2563eb"), read("--chart-3", "#c2410c")],
    muted: read("--muted-foreground", "#5f6964"),
    border: read("--border", "#dfe5e1"),
    card: read("--popover", "#fff"),
    text: read("--foreground", "#141916"),
  }
}

function TrendChart({ points }: { points: TrendPoint[] }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = ref.current
    if (!element || !points.length) return
    const chart = echarts.init(element)
    const render = () => {
      const palette = chartPalette(element)
      chart.setOption({
        animation: false,
        color: palette.series,
        grid: { left: 42, right: 18, top: 20, bottom: 32 },
        tooltip: { trigger: "axis", backgroundColor: palette.card, borderColor: palette.border, textStyle: { color: palette.text, fontSize: 12 }, valueFormatter: (value: number) => `${value}%` },
        legend: { show: false },
        xAxis: { type: "category", data: points.map((point) => point.label), axisLabel: { color: palette.muted, hideOverlap: true, fontFamily: "Geist Mono, ui-monospace, monospace", fontSize: 10 }, axisLine: { lineStyle: { color: palette.border } }, axisTick: { show: false } },
        yAxis: { type: "value", min: 0, max: 100, axisLabel: { color: palette.muted, formatter: "{value}%", fontFamily: "Geist Mono, ui-monospace, monospace", fontSize: 10 }, splitLine: { lineStyle: { color: palette.border } } },
        series: [
          { name: "Response", type: "line", smooth: false, symbolSize: 6, lineStyle: { width: 2.25 }, data: points.map((point) => point.responseRate || 0) },
          { name: "Pitch", type: "line", smooth: false, symbolSize: 6, lineStyle: { width: 2.25 }, data: points.map((point) => point.pitchRate || 0) },
          { name: "Booking", type: "line", smooth: false, symbolSize: 6, lineStyle: { width: 2.25, type: [5, 4] }, data: points.map((point) => point.bookingRateFromPitched || 0) },
        ],
      })
    }
    render()
    const themeObserver = new MutationObserver(render)
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-vc-theme", "class"] })
    const resize = () => chart.resize()
    window.addEventListener("resize", resize)
    return () => { themeObserver.disconnect(); window.removeEventListener("resize", resize); chart.dispose() }
  }, [points])
  return points.length ? <div ref={ref} className="h-[260px] w-full" role="img" aria-label="KPI trend chart" /> : <EmptyState title="No calls match this period yet." />
}

function SelectOptions({ rows = [], placeholder }: { rows?: OptionRow[]; placeholder: string }) {
  return <><option value="">{placeholder}</option>{rows.map((row) => <option key={row.id || row.name} value={row.id || row.name}>{row.name}{row.count || row.selectedCount ? ` (${row.count || row.selectedCount})` : ""}</option>)}</>
}

const DELTA_TONE: Record<string, string> = { positive: "text-success-foreground", negative: "text-destructive-foreground" }

function TableCard({ eyebrow, title, actions, className, children }: { eyebrow: string; title: string; actions?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <Panel className={cn("overflow-hidden", className)}>
      <PanelHeader eyebrow={eyebrow} title={title} actions={actions} className="pb-1.5" />
      {children}
    </Panel>
  )
}

const TH = "whitespace-nowrap px-3 py-2 text-right font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground first:text-left"
const TD = "border-t px-3 py-2 text-right font-mono text-xs tabular-nums first:text-left first:font-sans first:text-[13px]"

function BreakdownTable({ title, eyebrow, rows = [], mode = "rates" }: { title: string; eyebrow: string; rows?: Breakdown[]; mode?: "rates" | "performance" | "category" }) {
  const head = mode === "performance" ? ["DM", "Pitch", "Book"] : mode === "category" ? ["Response rate", "DM pitched", "Resonated", "Booked"] : ["Resp.", "Pitch", "Book"]
  return (
    <TableCard eyebrow={eyebrow} title={title} className={mode === "category" ? "col-span-full" : ""}>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead><tr><th scope="col" className={TH}>Name</th><th scope="col" className={TH}>Calls</th>{head.map((label) => <th key={label} scope="col" className={TH}>{label}</th>)}</tr></thead>
          <tbody>
            {rows.length ? rows.map((row) => (
              <tr key={row.name}>
                <td className={TD}><strong className="font-semibold">{row.name}</strong></td>
                <td className={TD}>{number(row.calls)}</td>
                {mode === "performance" ? <><td className={TD}>{number(row.dmReached)}</td><td className={TD}>{number(row.pitched)}</td><td className={TD}>{number(row.booked)}</td></>
                  : mode === "category" ? <><td className={TD}>{number(row.responseRate)}%</td><td className={TD}>{number(row.pitched)}</td><td className={TD}>{number(row.resonated)}</td><td className={TD}>{number(row.booked)}</td></>
                  : <><td className={TD}>{number(row.responseRate)}%</td><td className={TD}>{number(row.pitched)}</td><td className={TD}>{number(row.booked)}</td></>}
              </tr>
            )) : <tr><td className="border-t px-3 py-8 text-center text-sm text-muted-foreground" colSpan={6}>No data for these filters.</td></tr>}
          </tbody>
        </table>
      </div>
    </TableCard>
  )
}

export function KpisPage() {
  const user = useCurrentUser().data!
  const initial = (): Filters => ({ from: isoDate(user.role === "setter" ? 6 : 29), to: isoDate(), period: "day", campaignId: "", setterUserId: "", sheet: "", category: "", phoneType: "" })
  const [filters, setFilters] = useState<Filters>(initial)
  const [applied, setApplied] = useState<Filters>(initial)
  const options = useQuery({ queryKey: ["kpi-options"], queryFn: () => apiRequest<KpiOptions>("/api/kpi-options") })
  const query = useQuery({
    queryKey: ["kpis", applied],
    queryFn: () => {
      const params = new URLSearchParams({ from: applied.from, to: applied.to, period: applied.period })
      Object.entries(applied).forEach(([key, value]) => { if (!["from", "to", "period"].includes(key) && value) params.set(key, value) })
      return apiRequest<KpiPayload>(`/api/kpis?${params}`)
    },
  })
  const payload = query.data
  const update = (key: keyof Filters, value: string, autoApply = false) => {
    const next = { ...filters, [key]: value }
    setFilters(next)
    if (autoApply) setApplied(next)
  }
  const reset = () => { const next = initial(); setFilters(next); setApplied(next) }
  const error = query.error || options.error

  return (
    <Page>
      <PageHeader
        kicker="Analytics room"
        title="Cold calling KPIs"
        status={query.isPending ? "Loading funnel data" : user.role === "setter" ? `${number(payload?.summary?.totalCalls)} of your calls from ${payload?.filters?.from} to ${payload?.filters?.to}` : `${number(payload?.summary?.totalCalls)} calls from ${payload?.filters?.from} to ${payload?.filters?.to}`}
        actions={<>
          <Button variant="outline" type="button" onClick={reset}>Reset</Button>
          <Button type="button" disabled={query.isFetching} onClick={() => setApplied(filters)}>Apply filters</Button>
        </>}
      />

      <FilterPanel aria-label="KPI filters" className="grid-cols-[repeat(auto-fit,minmax(140px,1fr))]">
        <LabeledField label="From"><Input type="date" value={filters.from} onChange={(event) => update("from", event.target.value)} /></LabeledField>
        <LabeledField label="To"><Input type="date" value={filters.to} onChange={(event) => update("to", event.target.value)} /></LabeledField>
        <LabeledField label="Group by"><NativeSelect value={filters.period} onChange={(event) => update("period", event.target.value, true)}><option value="day">Days</option><option value="week">Weeks</option><option value="month">Months</option></NativeSelect></LabeledField>
        <LabeledField label="Campaign"><NativeSelect value={filters.campaignId} onChange={(event) => update("campaignId", event.target.value, true)}><SelectOptions placeholder="All campaigns" rows={options.data?.campaigns} /></NativeSelect></LabeledField>
        {user.role !== "setter" ? <LabeledField label="Setter"><NativeSelect value={filters.setterUserId} onChange={(event) => update("setterUserId", event.target.value, true)}><SelectOptions placeholder="All setters" rows={options.data?.setters} /></NativeSelect></LabeledField> : null}
        <LabeledField label="Sheet"><NativeSelect value={filters.sheet} onChange={(event) => update("sheet", event.target.value, true)}><SelectOptions placeholder="All sheets" rows={options.data?.sheets} /></NativeSelect></LabeledField>
        <LabeledField label="Category"><NativeSelect value={filters.category} onChange={(event) => update("category", event.target.value, true)}><SelectOptions placeholder="All categories" rows={options.data?.categories} /></NativeSelect></LabeledField>
        <LabeledField label="Phone type"><NativeSelect value={filters.phoneType} onChange={(event) => update("phoneType", event.target.value, true)}><SelectOptions placeholder="All types" rows={options.data?.phoneTypes} /></NativeSelect></LabeledField>
      </FilterPanel>

      {error ? <Alert variant="error"><AlertDescription>{error.message}</AlertDescription></Alert> : null}

      <section className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3" aria-label="Headline KPIs">
        {query.isPending ? [1, 2, 3].map((item) => <Skeleton key={item} className="h-[124px] rounded-xl" />) : (payload?.cards || []).map((card) => (
          <Panel key={card.key} className="flex flex-col gap-1.5 p-4">
            <div className="flex items-start justify-between gap-2"><Eyebrow>{card.label}</Eyebrow>{card.delta?.label ? <span className={cn("shrink-0 font-mono text-[11px] font-semibold", DELTA_TONE[card.delta.tone || ""] || "text-muted-foreground")}>{card.delta.label}</span> : null}</div>
            <strong className="font-mono text-[32px] font-semibold leading-10 tracking-[-0.02em] tabular-nums">{number(card.value)}{card.suffix}</strong>
            {card.helper ? <span className="text-[13px] text-muted-foreground">{card.helper}</span> : null}
          </Panel>
        ))}
      </section>

      <section className="flex flex-wrap gap-4">
        <Panel className="flex flex-[2_1_560px] flex-col gap-3 p-4">
          <div className="flex flex-wrap justify-between gap-2">
            <div className="flex flex-col gap-1"><Eyebrow>Trend</Eyebrow><strong className="text-base font-semibold">Funnel rates over time</strong></div>
            <div className="flex items-center gap-3.5 text-xs text-muted-foreground" aria-hidden="true">
              {[["Response", "var(--chart-1)"], ["Pitch", "var(--chart-2)"], ["Booking", "var(--chart-3)"]].map(([label, color]) => <span key={label} className="inline-flex items-center gap-1.5"><i className="inline-block h-[3px] w-2.5 rounded-sm" style={{ background: color }} />{label}</span>)}
            </div>
          </div>
          <TrendChart points={payload?.trend || []} />
        </Panel>
        <Panel className="flex flex-[1_1_340px] flex-col gap-3.5 p-4">
          <div className="flex flex-col gap-1"><Eyebrow>Drop-off</Eyebrow><strong className="text-base font-semibold">Call to booking funnel</strong></div>
          {(payload?.funnel || []).length ? payload?.funnel?.map((stage) => (
            <div key={stage.label} className="grid grid-cols-[minmax(0,1fr)_52px] items-center gap-x-3 gap-y-1">
              <div className="min-w-0"><strong className="text-[13px] font-semibold">{stage.label}</strong> <span className="font-mono text-xs text-muted-foreground">{number(stage.value)} total / {number(stage.fromPrevious)}% from previous</span></div>
              <em className="text-right font-mono text-[13px] font-semibold not-italic tabular-nums">{number(stage.fromCalls)}%</em>
              <div className="col-span-2 h-2 rounded bg-[var(--vc-track)]"><i className="block h-full rounded bg-primary" style={{ width: `${Math.max(2, stage.fromCalls || 0)}%` }} /></div>
            </div>
          )) : <EmptyState title="No funnel data yet." />}
        </Panel>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-1"><Eyebrow>Diagnostic layers</Eyebrow><h2 className="font-heading text-lg font-bold">Where the cold-call process is winning or leaking</h2></div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-3">
          {(payload?.groups || []).map((group) => (
            <Panel key={group.title} className="flex flex-col gap-2.5 p-4">
              <h3 className="text-sm font-bold">{group.title}</h3>
              {group.items.map((item) => (
                <div key={`${group.title}-${item.key}-${item.label}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-t pt-2">
                  <span className="text-[13px]">{item.label}</span>
                  <strong className="font-mono text-sm font-semibold tabular-nums">{number(item.value)}{item.suffix}</strong>
                  {item.helper ? <small className="col-span-2 text-xs text-muted-foreground">{item.helper}</small> : null}
                </div>
              ))}
            </Panel>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-[repeat(auto-fit,minmax(min(420px,100%),1fr))] gap-4">
        {user.role !== "setter" ? <BreakdownTable eyebrow="Setters" title="Setter performance" rows={payload?.breakdowns?.setters} mode="performance" /> : null}
        <BreakdownTable eyebrow="Campaigns" title="Campaign performance" rows={payload?.breakdowns?.campaigns} />
        <BreakdownTable eyebrow="Daily calls" title="Calls by day" rows={payload?.breakdowns?.days} mode="performance" />
        <BreakdownTable eyebrow="Lists" title="Sheet performance" rows={payload?.breakdowns?.sheets} />
        <BreakdownTable eyebrow="Categories" title="Business category performance" rows={payload?.breakdowns?.categories} mode="category" />
        <Panel className="flex flex-col gap-2.5 px-4 py-3.5">
          <div className="flex flex-col gap-1 pb-1"><Eyebrow>Outcomes</Eyebrow><strong className="text-base font-semibold">Outcome mix</strong></div>
          {(payload?.breakdowns?.outcomes || []).length ? payload?.breakdowns?.outcomes?.slice(0, 10).map((row) => (
            <div key={row.label} className="grid grid-cols-[minmax(0,1fr)_40px_minmax(60px,140px)_44px] items-center gap-2.5 text-[13px]">
              <span className="truncate">{row.label}</span>
              <strong className="text-right font-mono text-xs font-semibold tabular-nums">{number(row.count)}</strong>
              <div className="h-1.5 rounded-full bg-[var(--vc-track)]"><i className="block h-full rounded-full bg-[var(--chart-2)]" style={{ width: `${Math.max(4, row.rate || 0)}%` }} /></div>
              <small className="text-right font-mono text-xs text-muted-foreground tabular-nums">{number(row.rate)}%</small>
            </div>
          )) : <EmptyState title="No outcomes in this range." />}
        </Panel>
        {user.role !== "setter" ? (
          <TableCard eyebrow="QA queue" title="Authorized unreviewed recordings" className="col-span-full" actions={<Button size="sm" variant="outline" render={<a href="/recordings" />}>Open recordings</Button>}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-[13px]">
                <thead><tr>{["Lead", "Setter", "Campaign", "Transcript", "Outcome"].map((label) => <th key={label} scope="col" className="whitespace-nowrap px-3 py-2 text-left font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{label}</th>)}</tr></thead>
                <tbody>
                  {(payload?.quality?.qaQueue || []).length ? payload?.quality?.qaQueue?.map((row, index) => (
                    <tr key={`${row.businessName}-${index}`}>
                      <td className="border-t px-3 py-2"><strong className="font-semibold">{row.businessName}</strong></td>
                      <td className="border-t px-3 py-2">{row.setterName}</td>
                      <td className="border-t px-3 py-2">{row.campaignName}</td>
                      <td className="border-t px-3 py-2 font-mono text-xs">{row.transcriptStatus}</td>
                      <td className="border-t px-3 py-2"><Pill>{row.outcomeLabel || "-"}</Pill></td>
                    </tr>
                  )) : <tr><td className="border-t px-3 py-8 text-center text-sm text-muted-foreground" colSpan={5}>No authorized recordings waiting for QA.</td></tr>}
                </tbody>
              </table>
            </div>
          </TableCard>
        ) : null}
      </section>
    </Page>
  )
}
