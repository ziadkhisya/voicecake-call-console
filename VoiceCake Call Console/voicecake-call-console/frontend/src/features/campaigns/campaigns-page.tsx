import { useEffect, useMemo, useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { ColumnDef } from "@tanstack/react-table"

import { DataTable } from "@/components/product/data-patterns"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"

const LEGACY_ORIGIN = "http://127.0.0.1:8765"

type CountOption = { name: string; count: number }
type CampaignOptions = {
  sheets: CountOption[]
  categories: CountOption[]
  phoneTypes: CountOption[]
  managers?: { id: string; displayName: string }[]
}
type Setter = { id: string; displayName?: string; email: string }
type CampaignProgress = {
  uniqueCalled?: number
  remainingLeads?: number
  totalCalls?: number
  todayCalls?: number
  dailyTarget?: number
  todayRemaining?: number
  responses?: number
  callbacks?: number
  callbacksCompleted?: number
  booked?: number
}
type Campaign = {
  id: string
  name: string
  status: string
  startDate: string
  endDate: string
  dailyTarget: number
  totalTarget: number
  selectedCount: number
  assignedUserId?: string
  progress?: CampaignProgress
}
type CampaignsPayload = { campaigns: Campaign[]; activeCampaignId: string }
type DecisionMaker = { name?: string; role?: string }
type CampaignLead = {
  id: string
  businessName?: string
  sheetName?: string
  rowNumber?: number
  category?: string
  address?: string
  phone?: string
  phoneDial?: string
  decisionMakerName?: string
  decisionMakerRole?: string
  decisionMakers?: DecisionMaker[]
  lastOutcome?: string
  lastOutcomeLabel?: string
  attempts?: number
  googleRating?: string | number
  averageRating?: string | number
}
type CampaignDetailPayload = { campaign: Campaign; leads: CampaignLead[] }
type CampaignPreview = {
  campaign: Campaign & { days: number }
  availableCount: number
  selectedCount: number
  inLimit: boolean
  shortfall: number
  sample: CampaignLead[]
}
type CampaignForm = {
  name: string
  managerUserId: string
  startDate: string
  endDate: string
  dailyTarget: string
  totalTarget: string
  sheets: string[]
  categories: string[]
  phoneTypes: string[]
  leadTypes: string[]
  minRating: string
  minReviews: string
  maxReviews: string
  excludeClosed: boolean
}

function localIso(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function addDays(value: string, days: number) {
  const date = new Date(`${value}T00:00:00`)
  date.setDate(date.getDate() + days)
  return localIso(date)
}

function initialForm(): CampaignForm {
  const today = localIso()
  return {
    name: "",
    managerUserId: "",
    startDate: today,
    endDate: addDays(today, 6),
    dailyTarget: "120",
    totalTarget: "",
    sheets: [],
    categories: [],
    phoneTypes: [],
    leadTypes: ["fresh", "callbacks", "retry"],
    minRating: "",
    minReviews: "",
    maxReviews: "",
    excludeClosed: true,
  }
}

function decisionMakerLabel(lead: CampaignLead) {
  const decisionMakers = (lead.decisionMakers || []).filter((item) => item.name || item.role)
  if (!decisionMakers.length && (lead.decisionMakerName || lead.decisionMakerRole)) {
    decisionMakers.push({ name: lead.decisionMakerName, role: lead.decisionMakerRole })
  }
  if (!decisionMakers.length) return "-"
  const shown = decisionMakers.slice(0, 2).map((item) => [item.name, item.role].filter(Boolean).join(" · "))
  return shown.join("; ") + (decisionMakers.length > shown.length ? ` +${decisionMakers.length - shown.length} more` : "")
}

function outcomeLabel(lead: CampaignLead) {
  return lead.lastOutcomeLabel || lead.lastOutcome || "Fresh"
}

function plural(count: number, one: string) {
  return `${count} ${count === 1 ? one : `${one}s`}`
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Request failed."
}

function Stat({ label, value, helper }: { label: string; value: string | number; helper?: string }) {
  return <div><span>{label}</span><strong>{value}</strong>{helper ? <small>{helper}</small> : null}</div>
}

function ChoiceGrid({ group, items, selected, onToggle, className = "" }: {
  group: string
  items: CountOption[]
  selected: string[]
  onToggle: (value: string) => void
  className?: string
}) {
  return <div className={`check-grid ${className}`.trim()}>{items.map((item) => <label key={item.name}><input type="checkbox" data-group={group} checked={selected.includes(item.name)} onChange={() => onToggle(item.name)} /><span>{item.name} ({item.count})</span></label>)}</div>
}

export function CampaignsPage() {
  const queryClient = useQueryClient()
  const user = useCurrentUser().data!
  const canManage = Boolean(user.capabilities.manageCampaigns || user.role === "owner" || user.role === "manager")
  const [form, setForm] = useState(initialForm)
  const [selectedId, setSelectedId] = useState("")
  const [preview, setPreview] = useState<CampaignPreview | null>(null)
  const [actionError, setActionError] = useState("")

  const campaigns = useQuery({ queryKey: ["campaigns"], queryFn: () => apiRequest<CampaignsPayload>("/api/campaigns") })
  const options = useQuery({
    queryKey: ["campaign-options"],
    queryFn: () => apiRequest<CampaignOptions>("/api/campaign-options"),
    enabled: canManage,
  })
  const setters = useQuery({
    queryKey: ["campaign-setters"],
    queryFn: () => apiRequest<{ setters: Setter[] }>("/api/campaign-setters"),
    enabled: canManage,
  })
  const detail = useQuery({
    queryKey: ["campaign-leads", selectedId],
    queryFn: () => apiRequest<CampaignDetailPayload>(`/api/campaign-leads?campaignId=${encodeURIComponent(selectedId)}`),
    enabled: Boolean(selectedId),
  })

  useEffect(() => {
    const list = campaigns.data?.campaigns || []
    if (!list.length) {
      setSelectedId("")
      return
    }
    if (!list.some((campaign) => campaign.id === selectedId)) {
      setSelectedId(campaigns.data?.activeCampaignId || list[0].id)
    }
  }, [campaigns.data, selectedId])

  const previewMutation = useMutation({ mutationFn: (payload: object) => apiRequest<CampaignPreview>("/api/campaign-preview", { method: "POST", body: JSON.stringify(payload) }) })
  const createMutation = useMutation({ mutationFn: (payload: object) => apiRequest<{ campaign: Campaign }>("/api/campaigns", { method: "POST", body: JSON.stringify(payload) }) })
  const statusMutation = useMutation({ mutationFn: (payload: { id: string; status: string }) => apiRequest<CampaignDetailPayload>("/api/campaign-status", { method: "POST", body: JSON.stringify(payload) }) })
  const assignmentMutation = useMutation({ mutationFn: (payload: { campaignId: string; setterUserId: string }) => apiRequest<CampaignDetailPayload>("/api/campaign-assignment", { method: "POST", body: JSON.stringify(payload) }) })

  function toggle(field: "sheets" | "categories" | "phoneTypes" | "leadTypes", value: string) {
    setForm((current) => ({ ...current, [field]: current[field].includes(value) ? current[field].filter((item) => item !== value) : [...current[field], value] }))
  }

  function payload() {
    const filters: Record<string, string | string[] | boolean> = {
      sheets: form.sheets,
      categories: form.categories,
      phoneTypes: form.phoneTypes,
      leadTypes: form.leadTypes,
      excludeClosed: form.excludeClosed,
    }
    if (form.minRating) filters.minRating = form.minRating
    if (form.minReviews) filters.minReviews = form.minReviews
    if (form.maxReviews) filters.maxReviews = form.maxReviews
    return {
      name: form.name.trim(),
      managerUserId: form.managerUserId,
      startDate: form.startDate || localIso(),
      endDate: form.endDate || form.startDate || localIso(),
      dailyTarget: Number(form.dailyTarget) || 0,
      totalTarget: Number(form.totalTarget) || 0,
      filters,
    }
  }

  async function runPreview() {
    setActionError("")
    try {
      setPreview(await previewMutation.mutateAsync(payload()))
    } catch (error) {
      setActionError(errorMessage(error))
    }
  }

  async function createCampaign(event: FormEvent) {
    event.preventDefault()
    setActionError("")
    try {
      const result = await createMutation.mutateAsync(payload())
      setSelectedId(result.campaign.id)
      setPreview(null)
      await queryClient.invalidateQueries({ queryKey: ["campaigns"] })
    } catch (error) {
      setActionError(errorMessage(error))
    }
  }

  async function updateStatus(id: string, status: string) {
    setActionError("")
    try {
      await statusMutation.mutateAsync({ id, status })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["campaigns"] }),
        queryClient.invalidateQueries({ queryKey: ["campaign-leads", id] }),
      ])
    } catch (error) {
      setActionError(errorMessage(error))
    }
  }

  async function updateAssignment(campaignId: string, setterUserId: string) {
    setActionError("")
    if (!setterUserId) {
      setActionError("Choose an active setter before assigning this campaign.")
      return
    }
    try {
      await assignmentMutation.mutateAsync({ campaignId, setterUserId })
      await queryClient.invalidateQueries({ queryKey: ["campaigns"] })
    } catch (error) {
      setActionError(errorMessage(error))
    }
  }

  const selectedCampaign = detail.data?.campaign || campaigns.data?.campaigns.find((campaign) => campaign.id === selectedId)
  const leads = detail.data?.leads || []
  const columns = useMemo<ColumnDef<CampaignLead>[]>(() => [
    { id: "lead", header: "Lead", cell: ({ row: { original: lead } }) => <><strong>{lead.businessName || "Unnamed lead"}</strong><code>{[decisionMakerLabel(lead) !== "-" ? decisionMakerLabel(lead) : "", lead.category, lead.address].filter(Boolean).join(" / ") || lead.id}</code></> },
    { id: "phone", header: "Phone", cell: ({ row }) => <span className="mono-cell">{row.original.phoneDial || row.original.phone || "-"}</span> },
    { id: "sheet", header: "Sheet", cell: ({ row }) => `${row.original.sheetName || "-"} #${row.original.rowNumber || "-"}` },
    { id: "status", header: "Status", cell: ({ row }) => `${outcomeLabel(row.original)} / ${row.original.attempts || 0} attempts` },
    { id: "action", header: "Action", cell: ({ row }) => {
      const params = new URLSearchParams({ campaignId: selectedCampaign?.id || "", leadId: row.original.id, phone: row.original.phoneDial || row.original.phone || "" })
      return <a className="campaign-table-link" href={`${LEGACY_ORIGIN}/?${params}`}>Call</a>
    } },
  ], [selectedCampaign?.id])

  const queryError = campaigns.error || options.error || setters.error || detail.error
  const displayError = actionError || (queryError ? errorMessage(queryError) : "")
  const campaignList = campaigns.data?.campaigns || []
  const optionData = options.data || { sheets: [], categories: [], phoneTypes: [], managers: [] }

  return <div className="campaigns-shell">
    <header className="topbar">
      <div className="brand"><span className="brand-mark">VC</span><div><span className="brand-kicker">Call planning</span><h1>Campaigns</h1><p>{canManage ? `${optionData.sheets.length} sheets available for campaign building.` : "Your assigned active campaign queue."}</p></div></div>
      <div className="top-actions"><a className="ghost-link" href={`${LEGACY_ORIGIN}/`}>Open Console</a></div>
    </header>

    <section className={`campaigns-layout${canManage ? "" : " campaign-view-only"}`}>
      {canManage ? <aside className="campaign-builder">
        <form onSubmit={createCampaign}>
          <div className="campaign-section-head"><span>Builder</span><strong>New campaign</strong></div>
          <label className="field"><span>Name</span><input type="text" placeholder="UK HVAC - Week 27" autoComplete="off" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          {user.role !== "manager" ? <label className="field"><span>Manager</span><select value={form.managerUserId} required={Boolean(optionData.managers?.length)} onChange={(event) => setForm({ ...form, managerUserId: event.target.value })}><option value="">Choose manager</option>{optionData.managers?.map((manager) => <option key={manager.id} value={manager.id}>{manager.displayName}</option>)}</select></label> : null}
          <div className="date-grid"><label className="field"><span>Start</span><input type="date" value={form.startDate} onChange={(event) => setForm((current) => ({ ...current, startDate: event.target.value, endDate: !current.endDate || current.endDate < event.target.value ? event.target.value : current.endDate }))} /></label><label className="field"><span>End</span><input type="date" value={form.endDate} onChange={(event) => setForm({ ...form, endDate: event.target.value })} /></label></div>
          <div className="date-grid"><label className="field"><span>Calls per day</span><input type="number" min="0" step="1" placeholder="120" value={form.dailyTarget} onChange={(event) => setForm({ ...form, dailyTarget: event.target.value })} /></label><label className="field"><span>Total calls</span><input type="number" min="0" step="1" placeholder="Auto" value={form.totalTarget} onChange={(event) => setForm({ ...form, totalTarget: event.target.value })} /></label></div>
          <div className="campaign-filter-block"><div className="campaign-filter-title"><span>Sheets</span><small>Empty means all sheets</small></div><ChoiceGrid group="sheets" items={optionData.sheets} selected={form.sheets} onToggle={(value) => toggle("sheets", value)} className="compact" /></div>
          <div className="campaign-filter-block"><div className="campaign-filter-title"><span>Lead types</span><small>What can enter the queue</small></div><div className="check-grid">{[["fresh", "Fresh"], ["callbacks", "Callbacks"], ["retry", "Retry/follow-up"], ["attempted", "Attempted"]].map(([value, label]) => <label key={value}><input type="checkbox" checked={form.leadTypes.includes(value)} onChange={() => toggle("leadTypes", value)} />{label}</label>)}</div></div>
          <div className="campaign-filter-block"><div className="campaign-filter-title"><span>Qualification</span><small>Optional limits</small></div><div className="date-grid"><label className="field"><span>Min rating</span><input type="number" min="0" max="5" step="0.1" placeholder="4.0" value={form.minRating} onChange={(event) => setForm({ ...form, minRating: event.target.value })} /></label><label className="field"><span>Min reviews</span><input type="number" min="0" step="1" placeholder="0" value={form.minReviews} onChange={(event) => setForm({ ...form, minReviews: event.target.value })} /></label></div><label className="field"><span>Max reviews</span><input type="number" min="0" step="1" placeholder="50" value={form.maxReviews} onChange={(event) => setForm({ ...form, maxReviews: event.target.value })} /></label></div>
          <div className="campaign-filter-block"><div className="campaign-filter-title"><span>Phone type</span><small>Empty means any callable number</small></div>{optionData.phoneTypes.length ? <ChoiceGrid group="phoneTypes" items={optionData.phoneTypes} selected={form.phoneTypes} onToggle={(value) => toggle("phoneTypes", value)} /> : <div className="campaign-empty-note">No phone type labels found in the workbook yet.</div>}</div>
          <div className="campaign-filter-block"><div className="campaign-filter-title"><span>Category</span><small>Empty means all categories</small></div><ChoiceGrid group="categories" items={optionData.categories} selected={form.categories} onToggle={(value) => toggle("categories", value)} className="tall" /></div>
          <label className="toggle-row campaign-toggle"><input type="checkbox" checked={form.excludeClosed} onChange={(event) => setForm({ ...form, excludeClosed: event.target.checked })} /><span>Exclude booked, DNC, wrong numbers, and closed leads</span></label>
          <div className="campaign-actions"><button className="secondary-btn" type="button" disabled={previewMutation.isPending} onClick={runPreview}>{previewMutation.isPending ? "Previewing…" : "Preview pool"}</button><button className="primary-btn" type="submit" disabled={createMutation.isPending}>{createMutation.isPending ? "Creating…" : "Create campaign"}</button></div>
        </form>
      </aside> : null}

      <section className="campaign-workbench">
        {displayError ? <div className="error-box">{displayError}</div> : null}
        {canManage ? <section className="campaign-preview-card"><div className="campaign-section-head"><span>Availability</span><strong>{preview?.campaign.name || "Preview the queue"}</strong></div><div className="campaign-preview-grid"><Stat label="Available" value={preview?.availableCount || 0} helper="Matches the current filters" /><Stat label="Selected" value={preview?.selectedCount || 0} helper={preview ? preview.campaign.totalTarget ? `${preview.campaign.totalTarget} target calls` : "No hard total target" : "No target calculated yet"} /><Stat label="Daily target" value={preview?.campaign.dailyTarget || 0} helper={plural(preview?.campaign.days || 0, "day")} /><Stat label="Limit check" value={preview ? preview.inLimit ? "Ready" : "Short" : "-"} helper={preview ? preview.inLimit ? "Lead pool covers the target." : `${preview.shortfall} more leads needed.` : "Run a preview"} /></div><div className="campaign-sample-list">{preview && !preview.sample.length ? <div className="campaign-empty-note">No leads match these filters.</div> : null}{preview?.sample.map((lead) => <div className="campaign-sample-row" key={lead.id}><div><strong>{lead.businessName || "Unnamed lead"}</strong><span>{[lead.sheetName, decisionMakerLabel(lead) !== "-" ? decisionMakerLabel(lead) : "", lead.category, lead.googleRating || lead.averageRating].filter(Boolean).join(" / ")}</span></div><em>{outcomeLabel(lead)}</em></div>)}</div></section> : null}
        <section className="campaign-leads-panel"><div className="campaign-section-head"><span>Selected campaign</span><strong>{selectedCampaign?.name || "No campaign selected"}</strong></div>{selectedCampaign ? <div className="campaign-detail-stats"><Stat label="Selected" value={selectedCampaign.selectedCount || 0} helper="Lead pool" /><Stat label="Called" value={selectedCampaign.progress?.uniqueCalled || 0} helper="Unique leads" /><Stat label="Today" value={`${selectedCampaign.progress?.todayCalls || 0}/${selectedCampaign.progress?.dailyTarget || 0}`} helper={`${selectedCampaign.progress?.todayRemaining || 0} left`} /><Stat label="Callbacks" value={selectedCampaign.progress?.callbacks || 0} helper={`${selectedCampaign.progress?.callbacksCompleted || 0} completed`} /><Stat label="Booked" value={selectedCampaign.progress?.booked || 0} helper="Meetings" /></div> : null}<div className="campaign-table-wrap"><DataTable className="campaign-table" columns={columns} data={leads.slice(0, 500)} emptyMessage={detail.isPending ? "Loading campaign queue." : selectedCampaign ? "No leads were selected for this campaign." : "Select a campaign to inspect its queue."} /></div></section>
      </section>

      <aside className="campaign-history-panel"><div className="campaign-section-head"><span>History</span><strong>Campaigns</strong></div><div className="campaign-card-list">{campaigns.isPending ? <div className="campaign-empty-note dark">Loading campaigns.</div> : null}{!campaigns.isPending && !campaignList.length ? <div className="campaign-empty-note dark">{canManage ? "No campaigns yet. Build one on the left, preview it, then create it." : "No active campaign is assigned. Ask a manager to assign your queue."}</div> : null}{campaignList.map((campaign) => { const progress = campaign.progress || {}; return <article className={`campaign-card${campaign.id === selectedId ? " active" : ""}`} key={campaign.id}><div className="campaign-card-head"><div><strong>{campaign.name}</strong><span>{campaign.startDate} to {campaign.endDate}</span></div><em>{campaign.status}</em></div><div className="campaign-card-stats"><Stat label="Today" value={`${progress.todayCalls || 0}/${progress.dailyTarget || 0}`} helper={`${progress.todayRemaining || 0} left`} /><Stat label="Total" value={progress.totalCalls || 0} helper={`${progress.remainingLeads || 0} leads left`} /><Stat label="Responses" value={progress.responses || 0} /><Stat label="Booked" value={progress.booked || 0} /></div><div className="campaign-card-actions"><button className="secondary-btn" type="button" onClick={() => setSelectedId(campaign.id)}>View</button><a className="campaign-open-link" href={`${LEGACY_ORIGIN}/?campaignId=${encodeURIComponent(campaign.id)}`}>Open in Console</a>{canManage ? <><button className="ghost-btn" type="button" disabled={statusMutation.isPending} onClick={() => updateStatus(campaign.id, campaign.status === "active" ? "paused" : "active")}>{campaign.status === "active" ? "Pause" : "Activate"}</button><button className="ghost-btn" type="button" disabled={statusMutation.isPending} onClick={() => updateStatus(campaign.id, "completed")}>Complete</button>{campaign.status === "active" ? <select className="ghost-btn" aria-label={`Assign ${campaign.name} to setter`} value={campaign.assignedUserId || ""} onChange={(event) => updateAssignment(campaign.id, event.target.value)}><option value="">Assign setter</option>{(setters.data?.setters || []).map((setter) => <option key={setter.id} value={setter.id}>{setter.displayName || setter.email}</option>)}</select> : null}</> : null}</div></article> })}</div></aside>
    </section>
  </div>
}
