import { useState } from "react"
import { useQuery } from "@tanstack/react-query"

import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"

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

const SERIES = [["Response", "responseRate", "#2f7558"], ["Pitch", "pitchRate", "#b2873d"], ["Booking", "bookingRateFromPitched", "#a85243"]] as const

function TrendChart({ points }: { points: TrendPoint[] }) {
  if (!points.length) return <div className="kpi-empty">No calls match this period yet.</div>
  const [w, h, left, top, bottom] = [800, 320, 42, 28, 38]
  const x = (i: number) => left + (points.length > 1 ? (i * (w - left - 18)) / (points.length - 1) : (w - left - 18) / 2)
  const y = (v: number) => top + (1 - Math.min(100, Math.max(0, v)) / 100) * (h - top - bottom)
  const every = Math.ceil(points.length / 10)
  return <svg className="kpi-chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="KPI trend chart">
    {[0, 25, 50, 75, 100].map((tick) => <g key={tick}><line x1={left} x2={w - 18} y1={y(tick)} y2={y(tick)} stroke="rgba(113,109,98,.18)" /><text x={left - 8} y={y(tick) + 4} textAnchor="end">{tick}%</text></g>)}
    {points.map((point, i) => i % every ? null : <text key={i} x={x(i)} y={h - 14} textAnchor="middle">{point.label}</text>)}
    {SERIES.map(([name, key, color]) => <g key={key} stroke={color} fill={color}>
      <polyline fill="none" strokeWidth={2} points={points.map((point, i) => `${x(i)},${y(Number(point[key]) || 0)}`).join(" ")} />
      {points.map((point, i) => <circle key={i} cx={x(i)} cy={y(Number(point[key]) || 0)} r={3.5}><title>{`${point.label} · ${name} ${number(Number(point[key]) || 0)}%`}</title></circle>)}
    </g>)}
  </svg>
}

function SelectOptions({ rows = [], placeholder }: { rows?: OptionRow[]; placeholder: string }) {
  return <><option value="">{placeholder}</option>{rows.map((row) => <option key={row.id || row.name} value={row.id || row.name}>{row.name}{row.count || row.selectedCount ? ` (${row.count || row.selectedCount})` : ""}</option>)}</>
}

function BreakdownTable({ title, eyebrow, rows = [], mode = "rates" }: { title: string; eyebrow: string; rows?: Breakdown[]; mode?: "rates" | "performance" | "category" }) {
  return <article className={`kpi-table-card${mode === "category" ? " wide" : ""}`}><div className="kpi-panel-head"><div><span>{eyebrow}</span><strong>{title}</strong></div></div><div className="kpi-table-wrap"><table><thead><tr><th>Name</th><th>Calls</th>{mode === "performance" ? <><th>DM</th><th>Pitch</th><th>Book</th></> : mode === "category" ? <><th>Response rate</th><th>DM pitched</th><th>Resonated</th><th>Booked</th></> : <><th>Resp.</th><th>Pitch</th><th>Book</th></>}</tr></thead><tbody>{rows.length ? rows.map((row) => <tr key={row.name}><td><strong>{row.name}</strong></td><td>{number(row.calls)}</td>{mode === "performance" ? <><td>{number(row.dmReached)}</td><td>{number(row.pitched)}</td><td>{number(row.booked)}</td></> : mode === "category" ? <><td>{number(row.responseRate)}%</td><td>{number(row.pitched)}</td><td>{number(row.resonated)}</td><td>{number(row.booked)}</td></> : <><td>{number(row.responseRate)}%</td><td>{number(row.pitched)}</td><td>{number(row.booked)}</td></>}</tr>) : <tr><td className="kpi-empty-cell" colSpan={6}>No data for these filters.</td></tr>}</tbody></table></div></article>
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

  return <div className="kpi-main">
    <header className="kpi-page-head"><div><span className="kpi-eyebrow">Analytics room</span><h1>Cold calling KPIs</h1><p>{query.isPending ? "Loading funnel data" : user.role === "setter" ? `${number(payload?.summary?.totalCalls)} of your calls from ${payload?.filters?.from} to ${payload?.filters?.to}` : `${number(payload?.summary?.totalCalls)} calls from ${payload?.filters?.from} to ${payload?.filters?.to}`}</p></div><div className="kpi-head-actions"><button className="kpi-soft-btn" type="button" onClick={reset}>Reset</button><button className="kpi-primary-btn" type="button" disabled={query.isFetching} onClick={() => setApplied(filters)}>Apply filters</button></div></header>
    <section className="kpi-filter-bar" aria-label="KPI filters">
      <label><span>From</span><input type="date" value={filters.from} onChange={(event) => update("from", event.target.value)} /></label><label><span>To</span><input type="date" value={filters.to} onChange={(event) => update("to", event.target.value)} /></label>
      <label><span>Group by</span><select value={filters.period} onChange={(event) => update("period", event.target.value, true)}><option value="day">Days</option><option value="week">Weeks</option><option value="month">Months</option></select></label>
      <label><span>Campaign</span><select value={filters.campaignId} onChange={(event) => update("campaignId", event.target.value, true)}><SelectOptions placeholder="All campaigns" rows={options.data?.campaigns} /></select></label>
      {user.role !== "setter" ? <label><span>Setter</span><select value={filters.setterUserId} onChange={(event) => update("setterUserId", event.target.value, true)}><SelectOptions placeholder="All setters" rows={options.data?.setters} /></select></label> : null}
      <label><span>Sheet</span><select value={filters.sheet} onChange={(event) => update("sheet", event.target.value, true)}><SelectOptions placeholder="All sheets" rows={options.data?.sheets} /></select></label><label><span>Category</span><select value={filters.category} onChange={(event) => update("category", event.target.value, true)}><SelectOptions placeholder="All categories" rows={options.data?.categories} /></select></label><label><span>Phone type</span><select value={filters.phoneType} onChange={(event) => update("phoneType", event.target.value, true)}><SelectOptions placeholder="All types" rows={options.data?.phoneTypes} /></select></label>
    </section>
    {query.error || options.error ? <div className="kpi-error">{(query.error || options.error)?.message}</div> : null}
    <section className="kpi-card-row" aria-label="Headline KPIs">{query.isPending ? [1, 2, 3].map((item) => <article key={item} className="kpi-card skeleton" />) : (payload?.cards || []).map((card) => <article className="kpi-card" key={card.key}><div className="kpi-card-head"><span>{card.label}</span><i className={card.delta?.tone || "neutral"}>{card.delta?.label}</i></div><strong>{number(card.value)}{card.suffix}</strong><p>{card.helper}</p></article>)}</section>
    <section className="kpi-analytics-grid"><article className="kpi-chart-card"><div className="kpi-panel-head"><div><span>Trend</span><strong>Funnel rates over time</strong></div><div className="kpi-legend"><span><i /> Response</span><span><i /> Pitch</span><span><i /> Booking</span></div></div><TrendChart points={payload?.trend || []} /></article><article className="kpi-funnel-card"><div className="kpi-panel-head"><div><span>Drop-off</span><strong>Call to booking funnel</strong></div></div><div className="kpi-funnel">{(payload?.funnel || []).length ? payload?.funnel?.map((stage) => <div className="kpi-funnel-row" key={stage.label}><div className="kpi-funnel-meta"><strong>{stage.label}</strong><span>{number(stage.value)} total / {number(stage.fromPrevious)}% from previous</span></div><div className="kpi-funnel-track"><i style={{ width: `${Math.max(2, stage.fromCalls || 0)}%` }} /></div><em>{number(stage.fromCalls)}%</em></div>) : <div className="kpi-empty">No funnel data yet.</div>}</div></article></section>
    <section className="kpi-groups-section"><div className="kpi-section-title"><span>Diagnostic layers</span><h2>Where the cold-call process is winning or leaking</h2></div><div className="kpi-groups-grid">{(payload?.groups || []).map((group) => <article className="kpi-group-card" key={group.title}><h3>{group.title}</h3>{group.items.map((item) => <div key={`${group.title}-${item.key}-${item.label}`}><span>{item.label}</span><strong>{number(item.value)}{item.suffix}</strong><small>{item.helper}</small></div>)}</article>)}</div></section>
    <section className="kpi-breakdown-grid">{user.role !== "setter" ? <BreakdownTable eyebrow="Setters" title="Setter performance" rows={payload?.breakdowns?.setters} mode="performance" /> : null}<BreakdownTable eyebrow="Campaigns" title="Campaign performance" rows={payload?.breakdowns?.campaigns} /><BreakdownTable eyebrow="Daily calls" title="Calls by day" rows={payload?.breakdowns?.days} mode="performance" /><BreakdownTable eyebrow="Lists" title="Sheet performance" rows={payload?.breakdowns?.sheets} /><BreakdownTable eyebrow="Categories" title="Business category performance" rows={payload?.breakdowns?.categories} mode="category" /><article className="kpi-table-card"><div className="kpi-panel-head"><div><span>Outcomes</span><strong>Outcome mix</strong></div></div><div className="kpi-outcome-mix">{(payload?.breakdowns?.outcomes || []).length ? payload?.breakdowns?.outcomes?.slice(0, 10).map((row) => <div className="kpi-outcome-row" key={row.label}><span>{row.label}</span><strong>{number(row.count)}</strong><i style={{ width: `${Math.max(4, row.rate || 0)}%` }} /><small>{number(row.rate)}%</small></div>) : <div className="kpi-empty">No outcomes in this range.</div>}</div></article>{user.role !== "setter" ? <article className="kpi-table-card wide"><div className="kpi-panel-head"><div><span>QA queue</span><strong>Authorized unreviewed recordings</strong></div><a className="kpi-soft-btn" href="/recordings">Open recordings</a></div><div className="kpi-table-wrap"><table><thead><tr><th>Lead</th><th>Setter</th><th>Campaign</th><th>Transcript</th><th>Outcome</th></tr></thead><tbody>{(payload?.quality?.qaQueue || []).length ? payload?.quality?.qaQueue?.map((row, index) => <tr key={`${row.businessName}-${index}`}><td><strong>{row.businessName}</strong></td><td>{row.setterName}</td><td>{row.campaignName}</td><td>{row.transcriptStatus}</td><td>{row.outcomeLabel || "-"}</td></tr>) : <tr><td className="kpi-empty-cell" colSpan={5}>No authorized recordings waiting for QA.</td></tr>}</tbody></table></div></article> : null}</section>
  </div>
}
