import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { CalendarCheck2, ChevronDown, Megaphone, PhoneCall, PhoneForwarded, PhoneIncoming, RefreshCw, ShieldCheck, Sparkles, Target, UserRoundCheck } from "lucide-react"

import { Button } from "@/components/ui/button"
import { apiRequest } from "@/lib/api"
import { ConsoleSelect } from "./console-select"
import { kpiPath, percent } from "./format"
import type { KpiPayload } from "./types"

// Right-hand analytics: period stats, call funnel, session goal and outcome mix.
export function PerformanceRail({ target }: { target: number }) {
  const [statsRange, setStatsRange] = useState("today")
  const performance = useQuery({ queryKey: ["console-performance", statsRange], queryFn: () => apiRequest<KpiPayload>(kpiPath(statsRange)) })
  const kpis = performance.data?.summary || {}
  const outcomeMix = performance.data?.breakdowns?.outcomes || []
  const gatekeepers = Number(kpis.gatekeepers) || outcomeMix.filter((item) => String(item.name || item.label || "").toLowerCase().includes("gatekeeper")).reduce((sum, item) => sum + Number(item.count || 0), 0)
  const performanceStats = [
    { label: "Calls", value: Number(kpis.totalCalls) || 0, icon: PhoneCall },
    { label: "Responses", value: Number(kpis.responses) || 0, icon: PhoneIncoming },
    { label: "DM reached", value: Number(kpis.dmReached) || 0, icon: UserRoundCheck },
    { label: "Pitched", value: Number(kpis.pitched) || 0, icon: Megaphone },
    { label: "Resonated", value: Number(kpis.resonated) || 0, icon: Sparkles },
    { label: "Booked", value: Number(kpis.booked) || 0, icon: CalendarCheck2 },
    { label: "Callbacks", value: Number(kpis.callbacks) || 0, icon: PhoneForwarded },
    { label: "Gatekeepers", value: gatekeepers, icon: ShieldCheck },
  ] as const
  const funnel = [
    ["Calls", Number(kpis.totalCalls) || 0, Number(kpis.totalCalls) || 0],
    ["Responses", Number(kpis.responses) || 0, Number(kpis.totalCalls) || 0],
    ["DM reached", Number(kpis.dmReached) || 0, Number(kpis.responses) || 0],
    ["Pitched", Number(kpis.pitched) || 0, Number(kpis.dmReached) || 0],
    ["Resonated", Number(kpis.resonated) || 0, Number(kpis.pitched) || 0],
    ["Booked", Number(kpis.booked) || 0, Number(kpis.pitched) || 0],
  ] as const
  const totalOutcomes = outcomeMix.reduce((sum, item) => sum + Number(item.count || 0), 0)
  const mixCount = (matches: (name: string) => boolean) => outcomeMix.reduce((sum, item) => sum + (matches(String(item.name || item.label || "").toLowerCase()) ? Number(item.count || 0) : 0), 0)
  const outcomeSummary = [
    ["Booked", mixCount((name) => name.includes("booked"))],
    ["Callbacks set", mixCount((name) => name.includes("callback"))],
    ["Not interested", mixCount((name) => name.includes("not interested"))],
    ["No answer", mixCount((name) => name.includes("no answer"))],
  ] as const
  const outcomeScale = Math.max(1, totalOutcomes)
  const bookedEnd = (outcomeSummary[0][1] / outcomeScale) * 100
  const callbacksEnd = bookedEnd + (outcomeSummary[1][1] / outcomeScale) * 100
  const notInterestedEnd = callbacksEnd + (outcomeSummary[2][1] / outcomeScale) * 100
  const noAnswerEnd = notInterestedEnd + (outcomeSummary[3][1] / outcomeScale) * 100
  const outcomeDonut = totalOutcomes ? `conic-gradient(var(--console-chart-1) 0 ${bookedEnd}%,var(--console-chart-2) ${bookedEnd}% ${callbacksEnd}%,var(--console-chart-3) ${callbacksEnd}% ${notInterestedEnd}%,var(--console-chart-4) ${notInterestedEnd}% ${noAnswerEnd}%,var(--console-chart-5) ${noAnswerEnd}% 100%)` : "var(--console-border)"
  const outcomeDonutLabel = `Outcome distribution. Booked ${percent(outcomeSummary[0][1], totalOutcomes)} (${outcomeSummary[0][1]}), callbacks set ${percent(outcomeSummary[1][1], totalOutcomes)} (${outcomeSummary[1][1]}), not interested ${percent(outcomeSummary[2][1], totalOutcomes)} (${outcomeSummary[2][1]}), no answer ${percent(outcomeSummary[3][1], totalOutcomes)} (${outcomeSummary[3][1]})`

  return (
        <aside className="console-performance-rail" aria-label="Console analytics">
          <section className="console-rail-card console-performance-card" aria-labelledby="console-live-performance-title" aria-busy={performance.isFetching}>
            <div className="console-performance-head"><div><h2 id="console-live-performance-title">Live performance</h2>{performance.isPending ? <span role="status">Loading period</span> : null}</div><div><ConsoleSelect label="Period" value={statsRange} popupClassName="console-period-popup" alignItemWithTrigger={false} onValueChange={setStatsRange} options={[{ value: "today", label: "Today" }, { value: "yesterday", label: "Yesterday" }, { value: "this_week", label: "This week" }, { value: "last_week", label: "Last week" }, { value: "all", label: "All time" }]} /><Button variant="outline" size="icon" aria-label="Refresh performance" loading={performance.isFetching} onClick={() => { void performance.refetch() }}><RefreshCw aria-hidden="true" /></Button></div></div>
            {performance.error ? <div className="console-rail-error" role="alert">{performance.error.message}</div> : null}
            <div className="console-performance-grid">{performanceStats.map(({ label, value, icon: Icon }) => <div className="console-stat" key={label}><span><Icon aria-hidden="true" />{label}</span><strong>{value}</strong></div>)}</div>
          </section>
          <section className="console-rail-card console-funnel" aria-labelledby="console-call-funnel-title"><div className="console-rail-section-head"><h3 id="console-call-funnel-title">Call funnel</h3><a href="/kpis">Open KPIs</a></div>{funnel.map(([label, value, base], index) => <div className="console-funnel-stage" key={label}><div className="console-funnel-meta"><span>{label}</span><strong>{value}</strong><small>{label === "Calls" ? "100%" : percent(value, base)}</small></div><div className="console-funnel-track"><i style={{ width: `${base ? Math.max(value ? 3 : 0, Math.min(100, (value / base) * 100)) : 0}%` }} /></div>{index < funnel.length - 1 ? <ChevronDown className="console-funnel-arrow" aria-hidden="true" /> : null}</div>)}</section>
          <section className="console-rail-card console-goal-card" aria-label="Session goal and outcome mix">
            <div className="console-progress"><div className="console-rail-section-head"><h3>Session goal</h3><Target aria-hidden="true" /></div><div className="console-progress-value"><strong>{Number(kpis.totalCalls) || 0} / {target} calls</strong><small>{percent(Number(kpis.totalCalls) || 0, target)}</small></div><div className="console-progress-track"><i style={{ width: `${Math.min(100, ((Number(kpis.totalCalls) || 0) / Math.max(1, target)) * 100)}%` }} /></div></div>
            <div className="console-outcome-mix"><div className="console-rail-section-head"><h3>Outcome mix</h3><a href="/logs">Open logs</a></div><div className="console-outcome-layout"><div className="console-outcome-legend">{outcomeSummary.map(([label, value], index) => <div key={label}><span><i className={`tone-${index + 1}`} aria-hidden="true" />{label}</span><strong>{percent(value, totalOutcomes)} ({value})</strong></div>)}</div><div className="console-outcome-donut" role="img" aria-label={outcomeDonutLabel} style={{ background: outcomeDonut }}><span aria-hidden="true" /></div></div></div>
          </section>
        </aside>
  )
}
