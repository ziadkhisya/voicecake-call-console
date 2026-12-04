import type * as React from "react"
import { useEffect, useMemo, useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { ColumnDef } from "@tanstack/react-table"

import { Phone } from "lucide-react"

import { DataTable, StackCell } from "@/components/product/data-patterns"
import { CheckField, Eyebrow, LabeledField, Page, PageHeader, Panel, Pill, outcomeTone, type Tone } from "@/components/product/page"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"
import { cn } from "@/lib/utils"

const LEGACY_ORIGIN = ""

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

const STATUS_TONE: Record<string, Tone> = { active: "success", paused: "warning", completed: "neutral" }

function MiniStat({ label, value, helper, valueClassName }: { label: string; value: string | number; helper?: string; valueClassName?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-[10px] border px-3 py-2.5">
      <Eyebrow>{label}</Eyebrow>
      <strong className={cn("truncate font-mono text-xl font-semibold tabular-nums", valueClassName)}>{value}</strong>
      {helper ? <span className="truncate text-xs text-muted-foreground">{helper}</span> : null}
    </div>
  )
}

function CardStat({ label, value, helper }: { label: string; value: string | number; helper?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <Eyebrow className="text-[10px]">{label}</Eyebrow>
      <strong className="truncate font-mono text-sm font-semibold tabular-nums">{value}</strong>
      {helper ? <span className="truncate text-[11px] text-muted-foreground">{helper}</span> : null}
    </div>
  )
}

/** Builder section with a caption and a short hint on the right. */
function BuilderSection({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-t px-4 py-3">
      <div className="flex items-baseline justify-between gap-2"><Eyebrow>{title}</Eyebrow>{hint ? <small className="text-right text-xs text-muted-foreground">{hint}</small> : null}</div>
      {children}
    </div>
  )
}

/** Toggle chips backed by real checkboxes, so keyboard, forms and screen readers behave as before. */
function ChoiceGrid({ group, items, selected, onToggle, className = "" }: {
  group: string
  items: CountOption[]
  selected: string[]
  onToggle: (value: string) => void
  className?: string
}) {
  return (
    <div className={cn("-m-0.5 flex flex-wrap content-start gap-1.5 overflow-y-auto p-0.5", className)}>
      {items.map((item) => (
        <label key={item.name} className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs font-medium transition-colors select-none hover:bg-muted has-checked:border-primary has-checked:bg-[var(--vc-selected)] has-checked:text-success-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring">
          <input className="sr-only" type="checkbox" data-group={group} checked={selected.includes(item.name)} onChange={() => onToggle(item.name)} />
          <span className="truncate">{item.name}</span>
          <em className="font-mono text-[11px] not-italic text-muted-foreground">{item.count}</em>
        </label>
      ))}
    </div>
  )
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
    { id: "lead", header: "Lead", cell: ({ row: { original: lead } }) => <div className="min-w-56"><StackCell primary={lead.businessName || "Unnamed lead"} secondary={[decisionMakerLabel(lead) !== "-" ? decisionMakerLabel(lead) : "", lead.category, lead.address].filter(Boolean).join(" / ") || lead.id} /></div> },
    { id: "phone", header: "Phone", cell: ({ row }) => <span className="whitespace-nowrap font-mono text-xs tabular-nums">{row.original.phoneDial || row.original.phone || "-"}</span> },
    { id: "sheet", header: "Sheet", cell: ({ row }) => <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">{`${row.original.sheetName || "-"} #${row.original.rowNumber || "-"}`}</span> },
    { id: "status", header: "Status", cell: ({ row }) => <div className="flex flex-col items-start gap-0.5"><Pill tone={outcomeTone(row.original.lastOutcome)}>{outcomeLabel(row.original)}</Pill><span className="text-xs text-muted-foreground">{row.original.attempts || 0} attempts</span></div> },
    { id: "action", header: "Action", cell: ({ row }) => {
      const params = new URLSearchParams({ campaignId: selectedCampaign?.id || "", leadId: row.original.id, phone: row.original.phoneDial || row.original.phone || "" })
      return <Button size="xs" variant="outline" render={<a href={`/?${params}`} />}><Phone aria-hidden="true" />Call</Button>
    } },
  ], [selectedCampaign?.id])

  const queryError = campaigns.error || options.error || setters.error || detail.error
  const displayError = actionError || (queryError ? errorMessage(queryError) : "")
  const campaignList = campaigns.data?.campaigns || []
  const optionData = options.data || { sheets: [], categories: [], phoneTypes: [], managers: [] }

  return (
    <Page>
      <PageHeader
        kicker="Call planning"
        title="Campaigns"
        status={canManage ? `${optionData.sheets.length} sheets available for campaign building.` : "Your assigned active campaign queue."}
        actions={<Button variant="outline" render={<a href="/" />}>Open Console</Button>}
      />

      <div className={cn(
        "grid grid-cols-1 items-start gap-4",
        canManage
          ? "min-[900px]:grid-cols-[minmax(250px,310px)_minmax(0,1fr)] min-[900px]:grid-rows-[auto_1fr] min-[1521px]:grid-cols-[minmax(300px,360px)_minmax(0,1fr)_minmax(320px,390px)] min-[1521px]:grid-rows-[auto]"
          : "min-[900px]:grid-cols-[minmax(0,1fr)_minmax(320px,390px)]",
      )}>
        {canManage ? (
          <Panel className="flex flex-col">
            <form onSubmit={createCampaign} aria-label="New campaign" className="flex flex-col">
              <div className="flex flex-col gap-1 px-4 pt-3.5 pb-3"><Eyebrow>Builder</Eyebrow><strong className="text-base font-semibold">New campaign</strong></div>
              <div className="flex flex-col gap-3 border-t px-4 py-3.5">
                <LabeledField label="Name"><Input type="text" placeholder="UK HVAC - Week 27" autoComplete="off" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></LabeledField>
                {user.role !== "manager" ? <LabeledField label="Manager"><NativeSelect value={form.managerUserId} required={Boolean(optionData.managers?.length)} onChange={(event) => setForm({ ...form, managerUserId: event.target.value })}><option value="">Choose manager</option>{optionData.managers?.map((manager) => <option key={manager.id} value={manager.id}>{manager.displayName}</option>)}</NativeSelect></LabeledField> : null}
                <div className="grid grid-cols-2 gap-2.5">
                  <LabeledField label="Start"><Input type="date" value={form.startDate} onChange={(event) => setForm((current) => ({ ...current, startDate: event.target.value, endDate: !current.endDate || current.endDate < event.target.value ? event.target.value : current.endDate }))} /></LabeledField>
                  <LabeledField label="End"><Input type="date" value={form.endDate} onChange={(event) => setForm({ ...form, endDate: event.target.value })} /></LabeledField>
                  <LabeledField label="Calls per day"><Input type="number" min="0" step="1" placeholder="120" value={form.dailyTarget} onChange={(event) => setForm({ ...form, dailyTarget: event.target.value })} /></LabeledField>
                  <LabeledField label="Total calls"><Input type="number" min="0" step="1" placeholder="Auto" value={form.totalTarget} onChange={(event) => setForm({ ...form, totalTarget: event.target.value })} /></LabeledField>
                </div>
              </div>
              <BuilderSection title="Sheets" hint="Empty means all sheets"><ChoiceGrid group="sheets" items={optionData.sheets} selected={form.sheets} onToggle={(value) => toggle("sheets", value)} className="max-h-[170px]" /></BuilderSection>
              <BuilderSection title="Lead types" hint="What can enter the queue">
                <div className="grid grid-cols-2 gap-2">{[["fresh", "Fresh"], ["callbacks", "Callbacks"], ["retry", "Retry/follow-up"], ["attempted", "Attempted"]].map(([value, label]) => <CheckField key={value} className="min-h-7 text-[13px]" checked={form.leadTypes.includes(value)} onChange={() => toggle("leadTypes", value)}>{label}</CheckField>)}</div>
              </BuilderSection>
              <BuilderSection title="Qualification" hint="Optional limits">
                <div className="grid grid-cols-2 gap-2.5">
                  <LabeledField label="Min rating"><Input type="number" min="0" max="5" step="0.1" placeholder="4.0" value={form.minRating} onChange={(event) => setForm({ ...form, minRating: event.target.value })} /></LabeledField>
                  <LabeledField label="Min reviews"><Input type="number" min="0" step="1" placeholder="0" value={form.minReviews} onChange={(event) => setForm({ ...form, minReviews: event.target.value })} /></LabeledField>
                  <LabeledField label="Max reviews"><Input type="number" min="0" step="1" placeholder="50" value={form.maxReviews} onChange={(event) => setForm({ ...form, maxReviews: event.target.value })} /></LabeledField>
                </div>
              </BuilderSection>
              <BuilderSection title="Phone type" hint="Empty means any callable number">{optionData.phoneTypes.length ? <ChoiceGrid group="phoneTypes" items={optionData.phoneTypes} selected={form.phoneTypes} onToggle={(value) => toggle("phoneTypes", value)} /> : <p className="text-[13px] text-muted-foreground">No phone type labels found in the workbook yet.</p>}</BuilderSection>
              <BuilderSection title="Category" hint="Empty means all categories"><ChoiceGrid group="categories" items={optionData.categories} selected={form.categories} onToggle={(value) => toggle("categories", value)} className="max-h-[220px]" /></BuilderSection>
              <div className="flex flex-col gap-3 border-t px-4 py-3.5">
                <CheckField className="items-start text-[13px] [&>input]:mt-0.5" checked={form.excludeClosed} onChange={(event) => setForm({ ...form, excludeClosed: event.target.checked })}>Exclude booked, DNC, wrong numbers, and closed leads</CheckField>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" type="button" disabled={previewMutation.isPending} onClick={runPreview}>{previewMutation.isPending ? "Previewing…" : "Preview pool"}</Button>
                  <Button type="submit" disabled={createMutation.isPending}>{createMutation.isPending ? "Creating…" : "Create campaign"}</Button>
                </div>
              </div>
            </form>
          </Panel>
        ) : null}

        <div className={cn("flex min-w-0 flex-col gap-4", canManage && "min-[900px]:row-span-2 min-[1521px]:row-span-1")}>
          {displayError ? <Alert variant="error"><AlertDescription>{displayError}</AlertDescription></Alert> : null}
          {canManage ? (
            <Panel aria-label="Availability" className="flex flex-col gap-3 px-4 py-3.5">
              <div className="flex flex-col gap-1"><Eyebrow>Availability</Eyebrow><strong className="text-base font-semibold">{preview?.campaign.name || "Preview the queue"}</strong></div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2.5">
                <MiniStat label="Available" value={preview?.availableCount || 0} helper="Matches the current filters" />
                <MiniStat label="Selected" value={preview?.selectedCount || 0} helper={preview ? preview.campaign.totalTarget ? `${preview.campaign.totalTarget} target calls` : "No hard total target" : "No target calculated yet"} />
                <MiniStat label="Daily target" value={preview?.campaign.dailyTarget || 0} helper={plural(preview?.campaign.days || 0, "day")} />
                <MiniStat label="Limit check" value={preview ? preview.inLimit ? "Ready" : "Short" : "-"} valueClassName={preview ? preview.inLimit ? "text-success-foreground" : "text-destructive-foreground" : ""} helper={preview ? preview.inLimit ? "Lead pool covers the target." : `${preview.shortfall} more leads needed.` : "Run a preview"} />
              </div>
              {preview ? (
                <div className="flex flex-col">
                  {!preview.sample.length ? <p className="border-t pt-3 text-[13px] text-muted-foreground">No leads match these filters.</p> : null}
                  {preview.sample.map((lead) => (
                    <div key={lead.id} className="flex items-center justify-between gap-3 border-t py-2">
                      <StackCell primary={<span className="text-[13px]">{lead.businessName || "Unnamed lead"}</span>} secondary={[lead.sheetName, decisionMakerLabel(lead) !== "-" ? decisionMakerLabel(lead) : "", lead.category, lead.googleRating || lead.averageRating].filter(Boolean).join(" / ")} />
                      <Pill tone={outcomeTone(lead.lastOutcome)}>{outcomeLabel(lead)}</Pill>
                    </div>
                  ))}
                </div>
              ) : null}
            </Panel>
          ) : null}

          <Panel aria-label="Selected campaign" className="overflow-hidden">
            <div className="flex flex-col gap-3 px-4 py-3.5">
              <div className="flex flex-col gap-1"><Eyebrow>Selected campaign</Eyebrow><strong className="text-base font-semibold">{selectedCampaign?.name || "No campaign selected"}</strong></div>
              {selectedCampaign ? (
                <div className="grid grid-cols-[repeat(auto-fit,minmax(110px,1fr))] gap-2.5">
                  <MiniStat label="Selected" value={selectedCampaign.selectedCount || 0} helper="Lead pool" />
                  <MiniStat label="Called" value={selectedCampaign.progress?.uniqueCalled || 0} helper="Unique leads" />
                  <MiniStat label="Today" value={`${selectedCampaign.progress?.todayCalls || 0}/${selectedCampaign.progress?.dailyTarget || 0}`} helper={`${selectedCampaign.progress?.todayRemaining || 0} left`} />
                  <MiniStat label="Callbacks" value={selectedCampaign.progress?.callbacks || 0} helper={`${selectedCampaign.progress?.callbacksCompleted || 0} completed`} />
                  <MiniStat label="Booked" value={selectedCampaign.progress?.booked || 0} helper="Meetings" />
                </div>
              ) : null}
            </div>
            <DataTable columns={columns} data={leads.slice(0, 500)} minWidth="640px" emptyMessage={detail.isPending ? "Loading campaign queue." : selectedCampaign ? "No leads were selected for this campaign." : "Select a campaign to inspect its queue."} />
          </Panel>
        </div>

        <Panel aria-label="Campaign history" className="flex flex-col">
          <div className="flex flex-col gap-1 border-b px-4 pt-3.5 pb-3"><Eyebrow>History</Eyebrow><strong className="text-base font-semibold">Campaigns</strong></div>
          <div className="flex flex-col gap-2.5 p-3">
            {campaigns.isPending ? <p className="px-1 py-2 text-[13px] text-muted-foreground">Loading campaigns.</p> : null}
            {!campaigns.isPending && !campaignList.length ? <p className="px-1 py-2 text-[13px] text-muted-foreground">{canManage ? "No campaigns yet. Build one on the left, preview it, then create it." : "No active campaign is assigned. Ask a manager to assign your queue."}</p> : null}
            {campaignList.map((campaign) => {
              const progress = campaign.progress || {}
              const active = campaign.id === selectedId
              return (
                <article key={campaign.id} className={cn("flex flex-col gap-2.5 rounded-[10px] border p-3 transition-colors", active && "border-primary bg-[var(--vc-selected)]")}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0"><strong className="block text-sm font-semibold">{campaign.name}</strong><span className="mt-0.5 block font-mono text-xs text-muted-foreground">{campaign.startDate} to {campaign.endDate}</span></div>
                    <Pill tone={STATUS_TONE[campaign.status] || "neutral"}>{campaign.status}</Pill>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    <CardStat label="Today" value={`${progress.todayCalls || 0}/${progress.dailyTarget || 0}`} helper={`${progress.todayRemaining || 0} left`} />
                    <CardStat label="Total" value={progress.totalCalls || 0} helper={`${progress.remainingLeads || 0} leads left`} />
                    <CardStat label="Responses" value={progress.responses || 0} />
                    <CardStat label="Booked" value={progress.booked || 0} />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="outline" type="button" onClick={() => setSelectedId(campaign.id)}>View</Button>
                    <Button size="sm" variant="outline" render={<a href={`${LEGACY_ORIGIN}/?campaignId=${encodeURIComponent(campaign.id)}`} />}>Open in Console</Button>
                    {canManage ? <>
                      <Button size="sm" variant="ghost" type="button" disabled={statusMutation.isPending} onClick={() => updateStatus(campaign.id, campaign.status === "active" ? "paused" : "active")}>{campaign.status === "active" ? "Pause" : "Activate"}</Button>
                      <Button size="sm" variant="ghost" type="button" disabled={statusMutation.isPending} onClick={() => updateStatus(campaign.id, "completed")}>Complete</Button>
                      {campaign.status === "active" ? <NativeSelect size="sm" className="w-auto" aria-label={`Assign ${campaign.name} to setter`} value={campaign.assignedUserId || ""} onChange={(event) => updateAssignment(campaign.id, event.target.value)}><option value="">Assign setter</option>{(setters.data?.setters || []).map((setter) => <option key={setter.id} value={setter.id}>{setter.displayName || setter.email}</option>)}</NativeSelect> : null}
                    </> : null}
                  </div>
                </article>
              )
            })}
          </div>
        </Panel>
      </div>
    </Page>
  )
}
