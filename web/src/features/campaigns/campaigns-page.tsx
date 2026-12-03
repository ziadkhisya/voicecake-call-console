import { useState, type FormEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { Checks, Field, PageHead, Stats, Table, type Column } from "@/components/kit"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"
import { personLabel, plural } from "@/lib/format"
import { useRun } from "@/lib/hooks"

type Count = { name: string; count: number }
type Progress = Partial<Record<"uniqueCalled" | "remainingLeads" | "totalCalls" | "todayCalls" | "dailyTarget" | "todayRemaining" | "responses" | "callbacks" | "callbacksCompleted" | "booked", number>>
type Campaign = { id: string; name: string; status: string; startDate: string; endDate: string; dailyTarget: number; totalTarget: number; selectedCount: number; assignedUserId?: string; progress?: Progress }
type Lead = { id: string; businessName?: string; sheetName?: string; rowNumber?: number; category?: string; address?: string; phone?: string; phoneDial?: string; decisionMakerName?: string; decisionMakerRole?: string; decisionMakers?: { name?: string; role?: string }[]; lastOutcome?: string; lastOutcomeLabel?: string; attempts?: number; googleRating?: string | number; averageRating?: string | number }
type Preview = { campaign: Campaign & { days: number }; availableCount: number; selectedCount: number; inLimit: boolean; shortfall: number; sample: Lead[] }

const LEAD_TYPES = [["fresh", "Fresh"], ["callbacks", "Callbacks"], ["retry", "Retry/follow-up"], ["attempted", "Attempted"]] as const
const day = (offset = 0) => { const date = new Date(); date.setDate(date.getDate() + offset); return date.toLocaleDateString("en-CA") }
const blank = () => ({ name: "", managerUserId: "", startDate: day(), endDate: day(6), dailyTarget: "120", totalTarget: "", sheets: [] as string[], categories: [] as string[], phoneTypes: [] as string[], leadTypes: ["fresh", "callbacks", "retry"], minRating: "", minReviews: "", maxReviews: "", excludeClosed: true })
const counted = (rows: Count[] = []) => rows.map((row) => [row.name, `${row.name} (${row.count})`] as const)
const outcome = (lead: Lead) => lead.lastOutcomeLabel || lead.lastOutcome || "Fresh"
const post = <T,>(path: string, body: object) => apiRequest<T>(path, { method: "POST", body: JSON.stringify(body) })

export function CampaignsPage() {
  const user = useCurrentUser().data!
  const canManage = Boolean(user.capabilities.manageCampaigns || user.role === "owner" || user.role === "manager")
  const queryClient = useQueryClient()
  const [form, setForm] = useState(blank)
  const [pickedId, setPickedId] = useState("")
  const [preview, setPreview] = useState<Preview | null>(null)
  const campaigns = useQuery({ queryKey: ["campaigns"], queryFn: () => apiRequest<{ campaigns: Campaign[]; activeCampaignId: string }>("/api/campaigns") })
  const options = useQuery({ queryKey: ["campaign-options"], queryFn: () => apiRequest<{ sheets: Count[]; categories: Count[]; phoneTypes: Count[]; managers?: { id: string; displayName: string }[] }>("/api/campaign-options"), enabled: canManage })
  const setters = useQuery({ queryKey: ["campaign-setters"], queryFn: () => apiRequest<{ setters: { id: string; displayName?: string; email: string }[] }>("/api/campaign-setters"), enabled: canManage })
  const list = campaigns.data?.campaigns || []
  const selectedId = list.some((row) => row.id === pickedId) ? pickedId : campaigns.data?.activeCampaignId || list[0]?.id || ""
  const detail = useQuery({ queryKey: ["campaign-leads", selectedId], queryFn: () => apiRequest<{ campaign: Campaign; leads: Lead[] }>(`/api/campaign-leads?campaignId=${encodeURIComponent(selectedId)}`), enabled: Boolean(selectedId) })
  const { busy, error, run } = useRun(() => queryClient.invalidateQueries({ queryKey: ["campaigns"] }))
  const selected = detail.data?.campaign || list.find((row) => row.id === selectedId)
  const set = (changes: Partial<ReturnType<typeof blank>>) => setForm((current) => ({ ...current, ...changes }))
  const input = (key: "name" | "dailyTarget" | "totalTarget" | "minRating" | "minReviews" | "maxReviews", label: string, props: object = {}) =>
    <Field label={label}><input autoComplete="off" value={form[key]} onChange={(event) => set({ [key]: event.target.value })} {...props} /></Field>

  const payload = () => ({
    name: form.name.trim(), managerUserId: form.managerUserId, startDate: form.startDate || day(), endDate: form.endDate || form.startDate || day(),
    dailyTarget: Number(form.dailyTarget) || 0, totalTarget: Number(form.totalTarget) || 0,
    filters: { sheets: form.sheets, categories: form.categories, phoneTypes: form.phoneTypes, leadTypes: form.leadTypes, excludeClosed: form.excludeClosed,
      ...form.minRating && { minRating: form.minRating }, ...form.minReviews && { minReviews: form.minReviews }, ...form.maxReviews && { maxReviews: form.maxReviews } },
  })
  const create = (event: FormEvent) => { event.preventDefault(); void run(async () => { const result = await post<{ campaign: Campaign }>("/api/campaigns", payload()); setPickedId(result.campaign.id); setPreview(null) }) }
  const setStatus = (row: Campaign, status: string) => run(async () => { await post("/api/campaign-status", { id: row.id, status }); await queryClient.invalidateQueries({ queryKey: ["campaign-leads", row.id] }) })
  const assign = (row: Campaign, setterUserId: string) => run(async () => { if (!setterUserId) throw new Error("Choose an active setter before assigning this campaign."); await post("/api/campaign-assignment", { campaignId: row.id, setterUserId }) })

  const columns: Column<Lead>[] = [
    ["Lead", (lead) => <><strong>{lead.businessName || "Unnamed lead"}</strong> <span className="muted">{[personLabel(lead), lead.category, lead.address].filter((item) => item && item !== "-").join(" / ")}</span></>],
    ["Phone", (lead) => <span className="mono">{lead.phoneDial || lead.phone || "-"}</span>],
    ["Sheet", (lead) => `${lead.sheetName || "-"} #${lead.rowNumber || "-"}`],
    ["Status", (lead) => `${outcome(lead)} / ${plural(lead.attempts || 0, "attempt")}`],
    ["Action", (lead) => <a className="btn small" href={`/?${new URLSearchParams({ campaignId: selectedId, leadId: lead.id, phone: lead.phoneDial || lead.phone || "" })}`}>Call</a>],
  ]
  const queryError = error || (campaigns.error || options.error || setters.error || detail.error)?.message

  return <div className="page">
    <PageHead eyebrow="Call planning" title="Campaigns" sub={canManage ? `${plural(options.data?.sheets.length || 0, "sheet")} available for campaign building.` : "Your assigned active campaign queue."} />
    {queryError ? <div className="error">{queryError}</div> : null}
    <section className={canManage ? "split builder" : "split solo"}>
      {canManage ? <aside className="panel"><form className="list" onSubmit={create}>
        <div><span className="eyebrow">Builder</span><h2>New campaign</h2></div>
        {input("name", "Name", { placeholder: "UK HVAC - Week 27" })}
        {user.role !== "manager" ? <Field label="Manager"><select required={Boolean(options.data?.managers?.length)} value={form.managerUserId} onChange={(event) => set({ managerUserId: event.target.value })}><option value="">Choose manager</option>{options.data?.managers?.map((row) => <option key={row.id} value={row.id}>{row.displayName}</option>)}</select></Field> : null}
        <div className="row two"><Field label="Start"><input type="date" value={form.startDate} onChange={(event) => set({ startDate: event.target.value, endDate: form.endDate < event.target.value ? event.target.value : form.endDate })} /></Field><Field label="End"><input type="date" value={form.endDate} onChange={(event) => set({ endDate: event.target.value })} /></Field></div>
        <div className="row two">{input("dailyTarget", "Calls per day", { type: "number", min: 0, placeholder: "120" })}{input("totalTarget", "Total calls", { type: "number", min: 0, placeholder: "Auto" })}</div>
        <Field label="Sheets (empty means all)"><Checks items={counted(options.data?.sheets)} selected={form.sheets} onChange={(sheets) => set({ sheets })} /></Field>
        <Field label="Lead types"><Checks items={LEAD_TYPES} selected={form.leadTypes} onChange={(leadTypes) => set({ leadTypes })} /></Field>
        <div className="row two">{input("minRating", "Min rating", { type: "number", min: 0, max: 5, step: 0.1, placeholder: "4.0" })}{input("minReviews", "Min reviews", { type: "number", min: 0, placeholder: "0" })}</div>
        {input("maxReviews", "Max reviews", { type: "number", min: 0, placeholder: "50" })}
        <Field label="Phone type (empty means any)">{options.data?.phoneTypes.length ? <Checks items={counted(options.data.phoneTypes)} selected={form.phoneTypes} onChange={(phoneTypes) => set({ phoneTypes })} /> : <small className="muted">No phone type labels in the leads yet.</small>}</Field>
        <Field label="Category (empty means all)"><Checks items={counted(options.data?.categories)} selected={form.categories} onChange={(categories) => set({ categories })} /></Field>
        <label className="row"><input type="checkbox" className="check" checked={form.excludeClosed} onChange={(event) => set({ excludeClosed: event.target.checked })} />Exclude booked, DNC, wrong numbers and closed leads</label>
        <div className="row two"><button className="btn" type="button" disabled={busy} onClick={() => run(async () => setPreview(await post<Preview>("/api/campaign-preview", payload())))}>Preview pool</button><button className="btn primary" type="submit" disabled={busy}>Create campaign</button></div>
      </form></aside> : null}

      <section className="list">
        {canManage ? <section className="panel stack">
          <div><span className="eyebrow">Availability</span><h2>{preview?.campaign.name || "Preview the queue"}</h2></div>
          <Stats items={[["Available", preview?.availableCount || 0, "Matches the filters"], ["Selected", preview?.selectedCount || 0, preview?.campaign.totalTarget ? `${preview.campaign.totalTarget} target calls` : "No total target"], ["Daily target", preview?.campaign.dailyTarget || 0, plural(preview?.campaign.days || 0, "day")], ["Limit check", preview ? preview.inLimit ? "Ready" : "Short" : "-", preview ? preview.inLimit ? "Lead pool covers the target." : `${preview.shortfall} more leads needed.` : "Run a preview"]]} />
          {preview ? <div className="list">{preview.sample.length ? preview.sample.map((lead) => <div className="card" key={lead.id}><div className="row"><strong>{lead.businessName || "Unnamed lead"}</strong><span className="muted push">{outcome(lead)}</span></div><span className="muted">{[lead.sheetName, personLabel(lead), lead.category, lead.googleRating || lead.averageRating].filter((item) => item && item !== "-").join(" / ")}</span></div>) : <p className="empty">No leads match these filters.</p>}</div> : null}
        </section> : null}
        <section className="panel stack">
          <div><span className="eyebrow">Selected campaign</span><h2>{selected?.name || "No campaign selected"}</h2></div>
          {selected ? <Stats items={[["Selected", selected.selectedCount || 0, "Lead pool"], ["Called", selected.progress?.uniqueCalled || 0, "Unique leads"], ["Today", `${selected.progress?.todayCalls || 0}/${selected.progress?.dailyTarget || 0}`, `${selected.progress?.todayRemaining || 0} left`], ["Callbacks", selected.progress?.callbacks || 0, `${selected.progress?.callbacksCompleted || 0} completed`], ["Booked", selected.progress?.booked || 0, "Meetings"]]} /> : null}
          <Table columns={columns} rows={(detail.data?.leads || []).slice(0, 500)} empty={detail.isFetching ? "Loading campaign queue." : selected ? "No leads were selected for this campaign." : "Select a campaign to see its queue."} />
        </section>
      </section>

      <aside className="panel">
        <div><span className="eyebrow">History</span><h2>Campaigns</h2></div>
        <div className="list">{list.length ? list.map((row) => { const progress = row.progress || {}; return <article key={row.id} className={`card${row.id === selectedId ? " selected" : ""}`}>
          <div className="row"><strong>{row.name}</strong><span className="chip push">{row.status}</span></div>
          <span className="muted">{row.startDate} to {row.endDate}</span>
          <span className="muted">Today {progress.todayCalls || 0}/{progress.dailyTarget || 0} · Total {progress.totalCalls || 0} ({progress.remainingLeads || 0} leads left) · Responses {progress.responses || 0} · Booked {progress.booked || 0}</span>
          <div className="row">
            <button className="btn small" type="button" onClick={() => setPickedId(row.id)}>View</button>
            <a className="btn small" href={`/?campaignId=${encodeURIComponent(row.id)}`}>Open in Console</a>
            {canManage ? <>
              <button className="btn small" type="button" disabled={busy} onClick={() => setStatus(row, row.status === "active" ? "paused" : "active")}>{row.status === "active" ? "Pause" : "Activate"}</button>
              <button className="btn small" type="button" disabled={busy} onClick={() => setStatus(row, "completed")}>Complete</button>
              {row.status === "active" ? <select aria-label={`Assign ${row.name} to setter`} value={row.assignedUserId || ""} onChange={(event) => assign(row, event.target.value)}><option value="">Assign setter</option>{setters.data?.setters.map((setter) => <option key={setter.id} value={setter.id}>{setter.displayName || setter.email}</option>)}</select> : null}
            </> : null}
          </div>
        </article> }) : <p className="empty">{campaigns.isPending ? "Loading campaigns." : canManage ? "No campaigns yet. Build one, preview it, then create it." : "No active campaign is assigned. Ask a manager to assign your queue."}</p>}</div>
      </aside>
    </section>
  </div>
}
