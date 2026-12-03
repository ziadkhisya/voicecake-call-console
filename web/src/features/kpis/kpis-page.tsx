import { useState, type ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"

import { Field, PageHead, Select, Stats, Table, type Column } from "@/components/kit"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"

type OptionRow = { id?: string; name: string; count?: number; selectedCount?: number }
type Metric = { key: string; label: string; value: number; suffix?: string; helper?: string; delta?: { label?: string; tone?: string } }
type Point = { label: string; [key: string]: string | number | undefined }
type Breakdown = { name: string; calls?: number; responseRate?: number; dmReached?: number; pitched?: number; resonated?: number; booked?: number }
type Payload = {
  filters?: { from?: string; to?: string }; summary?: { totalCalls?: number }; cards?: Metric[]; trend?: Point[]
  funnel?: { label: string; value?: number; fromPrevious?: number; fromCalls?: number }[]; groups?: { title: string; items: Metric[] }[]
  breakdowns?: { setters?: Breakdown[]; campaigns?: Breakdown[]; days?: Breakdown[]; sheets?: Breakdown[]; categories?: Breakdown[]; outcomes?: { label: string; count: number; rate?: number }[] }
  quality?: { qaQueue?: { businessName?: string; setterName?: string; campaignName?: string; transcriptStatus?: string; outcomeLabel?: string }[] }
}
type Options = Partial<Record<"campaigns" | "setters" | "sheets" | "categories" | "phoneTypes", OptionRow[]>>

const SERIES = [["Response", "responseRate", "#2f7558"], ["Pitch", "pitchRate", "#b2873d"], ["Booking", "bookingRateFromPitched", "#a85243"]] as const
const daysAgo = (days: number) => { const date = new Date(); date.setDate(date.getDate() - days); return date.toLocaleDateString("en-CA") }
const number = (value?: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: (Number(value) || 0) >= 10 ? 0 : 1 }).format(Number(value) || 0)
const choices = (rows: OptionRow[] = []) => rows.map((row) => [row.id || row.name, `${row.name}${row.count || row.selectedCount ? ` (${row.count || row.selectedCount})` : ""}`] as const)
const RATES: Column<Breakdown>[] = [["Name", (row) => <strong>{row.name}</strong>], ["Calls", (row) => number(row.calls)], ["Response", (row) => `${number(row.responseRate)}%`], ["Pitched", (row) => number(row.pitched)], ["Booked", (row) => number(row.booked)]]
const PEOPLE: Column<Breakdown>[] = [["Name", (row) => <strong>{row.name}</strong>], ["Calls", (row) => number(row.calls)], ["DM", (row) => number(row.dmReached)], ["Pitched", (row) => number(row.pitched)], ["Booked", (row) => number(row.booked)]]
const CATEGORY: Column<Breakdown>[] = [...RATES.slice(0, 4), ["Resonated", (row) => number(row.resonated)], RATES[4]]

function TrendChart({ points }: { points: Point[] }) {
  if (!points.length) return <p className="empty">No calls match this period yet.</p>
  const [w, h, left, top, bottom] = [800, 320, 42, 28, 38]
  const x = (i: number) => left + (points.length > 1 ? (i * (w - left - 18)) / (points.length - 1) : (w - left - 18) / 2)
  const y = (v: number) => top + (1 - Math.min(100, Math.max(0, v)) / 100) * (h - top - bottom)
  const every = Math.ceil(points.length / 10)
  return <svg className="chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="KPI trend chart">
    {[0, 25, 50, 75, 100].map((tick) => <g key={tick}><line x1={left} x2={w - 18} y1={y(tick)} y2={y(tick)} stroke="rgba(113,109,98,.18)" /><text x={left - 8} y={y(tick) + 4} textAnchor="end">{tick}%</text></g>)}
    {points.map((point, i) => i % every ? null : <text key={i} x={x(i)} y={h - 14} textAnchor="middle">{point.label}</text>)}
    {SERIES.map(([name, key, color]) => <g key={key} stroke={color} fill={color}>
      <polyline fill="none" strokeWidth={2} points={points.map((point, i) => `${x(i)},${y(Number(point[key]) || 0)}`).join(" ")} />
      {points.map((point, i) => <circle key={i} cx={x(i)} cy={y(Number(point[key]) || 0)} r={3.5}><title>{`${point.label} · ${name} ${number(Number(point[key]))}%`}</title></circle>)}
    </g>)}
  </svg>
}

const Bar = ({ label, value, percent, note }: { label: ReactNode; value: ReactNode; percent?: number; note?: ReactNode }) =>
  <div className="list"><div className="row"><strong>{label}</strong><span className="muted push">{note}</span></div><div className="row"><div className="bar"><i style={{ width: `${Math.max(2, percent || 0)}%` }} /></div><span className="mono">{value}</span></div></div>

const Panel = ({ eyebrow, title, children, wide }: { eyebrow: string; title: string; children: ReactNode; wide?: boolean }) =>
  <article className={`panel stack${wide ? " wide" : ""}`}><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div>{children}</article>

const named = (rows: Breakdown[] = []) => rows.map((row) => ({ ...row, id: row.name }))

export function KpisPage() {
  const user = useCurrentUser().data!
  const isSetter = user.role === "setter"
  const initial = () => ({ from: daysAgo(isSetter ? 6 : 29), to: daysAgo(0), period: "day", campaignId: "", setterUserId: "", sheet: "", category: "", phoneType: "" })
  const [filters, setFilters] = useState(initial)
  const [applied, setApplied] = useState(initial)
  const options = useQuery({ queryKey: ["kpi-options"], queryFn: () => apiRequest<Options>("/api/kpi-options") })
  const query = useQuery({ queryKey: ["kpis", applied], queryFn: () => apiRequest<Payload>(`/api/kpis?${new URLSearchParams(Object.entries(applied).filter(([, value]) => value))}`) })
  const data = query.data
  // Dropdowns apply at once; dates wait for "Apply filters".
  const pick = (key: keyof ReturnType<typeof initial>, apply = true) => (value: string) => { const next = { ...filters, [key]: value }; setFilters(next); if (apply) setApplied(next) }
  const reset = () => { setFilters(initial()); setApplied(initial()) }
  const error = query.error || options.error

  return <div className="page">
    <PageHead eyebrow="Analytics room" title="Cold calling KPIs" sub={query.isPending ? "Loading funnel data" : `${number(data?.summary?.totalCalls)} ${isSetter ? "of your calls" : "calls"} from ${data?.filters?.from} to ${data?.filters?.to}`}>
      <button className="btn" type="button" onClick={reset}>Reset</button>
      <button className="btn primary" type="button" disabled={query.isFetching} onClick={() => setApplied(filters)}>Apply filters</button>
    </PageHead>
    <section className="panel filters" aria-label="KPI filters">
      <Field label="From"><input type="date" value={filters.from} onChange={(event) => pick("from", false)(event.target.value)} /></Field>
      <Field label="To"><input type="date" value={filters.to} onChange={(event) => pick("to", false)(event.target.value)} /></Field>
      <Select label="Group by" value={filters.period} onChange={pick("period")} options={[["day", "Days"], ["week", "Weeks"], ["month", "Months"]]} />
      <Select label="Campaign" all="All campaigns" value={filters.campaignId} onChange={pick("campaignId")} options={choices(options.data?.campaigns)} />
      {isSetter ? null : <Select label="Setter" all="All setters" value={filters.setterUserId} onChange={pick("setterUserId")} options={choices(options.data?.setters)} />}
      <Select label="Sheet" all="All sheets" value={filters.sheet} onChange={pick("sheet")} options={choices(options.data?.sheets)} />
      <Select label="Category" all="All categories" value={filters.category} onChange={pick("category")} options={choices(options.data?.categories)} />
      <Select label="Phone type" all="All types" value={filters.phoneType} onChange={pick("phoneType")} options={choices(options.data?.phoneTypes)} />
    </section>
    {error ? <div className="error">{error.message}</div> : null}
    <Stats items={(data?.cards || []).map((card) => [card.label, `${number(card.value)}${card.suffix || ""}`, <><b className={card.delta?.tone}>{card.delta?.label}</b> {card.helper}</>])} />
    <section className="grid2 kpi">
      <Panel eyebrow="Trend" title="Funnel rates over time"><div className="row">{SERIES.map(([name, , color]) => <span key={name} className="muted"><i className="dot" style={{ background: color }} /> {name}</span>)}</div><TrendChart points={data?.trend || []} /></Panel>
      <Panel eyebrow="Drop-off" title="Call to booking funnel">{data?.funnel?.length ? data.funnel.map((stage) => <Bar key={stage.label} label={stage.label} value={`${number(stage.fromCalls)}%`} percent={stage.fromCalls} note={`${number(stage.value)} total / ${number(stage.fromPrevious)}% from previous`} />) : <p className="empty">No funnel data yet.</p>}</Panel>
    </section>
    <section className="grid3">{(data?.groups || []).map((group) => <Panel key={group.title} eyebrow="Diagnostic" title={group.title}>
      <dl className="meta">{group.items.map((item) => <div key={item.key + item.label}><dt>{item.label}</dt><dd><strong>{number(item.value)}{item.suffix}</strong> <small className="muted">{item.helper}</small></dd></div>)}</dl>
    </Panel>)}</section>
    <section className="grid2">
      {isSetter ? null : <Panel eyebrow="Setters" title="Setter performance"><Table columns={PEOPLE} rows={named(data?.breakdowns?.setters)} empty="No data for these filters." /></Panel>}
      <Panel eyebrow="Campaigns" title="Campaign performance"><Table columns={RATES} rows={named(data?.breakdowns?.campaigns)} empty="No data for these filters." /></Panel>
      <Panel eyebrow="Daily calls" title="Calls by day"><Table columns={PEOPLE} rows={named(data?.breakdowns?.days)} empty="No data for these filters." /></Panel>
      <Panel eyebrow="Lists" title="Sheet performance"><Table columns={RATES} rows={named(data?.breakdowns?.sheets)} empty="No data for these filters." /></Panel>
      <Panel eyebrow="Categories" title="Business category performance" wide><Table columns={CATEGORY} rows={named(data?.breakdowns?.categories)} empty="No data for these filters." /></Panel>
      <Panel eyebrow="Outcomes" title="Outcome mix">{data?.breakdowns?.outcomes?.length ? data.breakdowns.outcomes.slice(0, 10).map((row) => <Bar key={row.label} label={row.label} value={`${number(row.rate)}%`} percent={row.rate} note={number(row.count)} />) : <p className="empty">No outcomes in this range.</p>}</Panel>
      {isSetter ? null : <Panel eyebrow="QA queue" title="Recordings waiting for review" wide>
        <Table columns={[["Lead", (row) => <strong>{row.businessName}</strong>], ["Setter", (row) => row.setterName], ["Campaign", (row) => row.campaignName], ["Transcript", (row) => row.transcriptStatus], ["Outcome", (row) => row.outcomeLabel || "-"]]}
          rows={(data?.quality?.qaQueue || []).map((row, index) => ({ ...row, id: String(index) }))} empty="No recordings waiting for QA." />
        <a className="btn small" href="/recordings">Open recordings</a>
      </Panel>}
    </section>
  </div>
}
