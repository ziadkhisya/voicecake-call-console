import { useEffect, useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight, ExternalLink, MapPin, Phone, Search } from "lucide-react"

import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"

type Sheet = { name: string; callableCount?: number }
type Campaign = { id: string; name: string; status: string; dailyTarget?: number; progress?: Record<string, number> }
type DecisionMaker = { name?: string; role?: string }
type PhoneOption = { value?: string; dial?: string; type?: string; label?: string; primary?: boolean }
type Lead = {
  id: string; sheetName?: string; rowNumber?: number; businessName?: string; phone?: string; phoneDial?: string
  phoneNumbers?: PhoneOption[]; decisionMakers?: DecisionMaker[]; decisionMakerName?: string; decisionMakerRole?: string
  hasDecisionMakerName?: boolean; address?: string; city?: string; category?: string; note?: string; importedNote?: string
  hasImportedNote?: boolean; reviewCount?: number | string; ratingNumber?: number | string; googleRating?: number | string
  averageRating?: number | string; yelpRating?: number | string; website?: string; googleMapsUrl?: string
}
type LeadState = { attempts?: number; lastOutcome?: string; lastOutcomeLabel?: string; terminal?: boolean }
type Log = { leadId?: string; outcome?: string; phone?: string; businessName?: string }
type Config = { leadFile?: string; sheets?: Sheet[]; defaultSheet?: string }
type CampaignsPayload = { campaigns?: Campaign[]; activeCampaignId?: string }
type QueuePayload = { leads?: Lead[]; state?: { leadState?: Record<string, LeadState> }; campaign?: Campaign }
type LogsPayload = { logs?: Log[]; leadState?: Record<string, LeadState> }

type Preferences = {
  sheet?: string; campaignId?: string; queueMode?: string; search?: string; queueSortBy?: string; queueSortDir?: string
  dmNameOnly?: boolean; queueSource?: string; callProvider?: string
}

const PREFS_KEY = "voicecake.console.preferences"
const TERMINAL_OUTCOMES = new Set(["booked", "demo_discovery_booked", "not_interested", "not_interested_before_pitch", "not_interested_after_pitch", "dm_reached_not_interested", "dm_reached_already_has_solution", "dm_reached_already_has_good_ai", "dm_reached_ai_skeptical", "dm_reached_bad_fit", "dnc", "wrong_number", "number_not_in_service", "number_not_working", "bad_lead_no_contact_path", "duplicate_remove", "disqualified"])
const CALLBACK_OUTCOMES = new Set(["callback", "dm_reached_busy_callback", "gatekeeper_callback_time_given", "gatekeeper_email_given"])

function storedPreferences(): Preferences {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") as Preferences } catch { return {} }
}

function cleanPhone(value = "") {
  const text = String(value).trim()
  const digits = text.replace(/\D/g, "")
  return digits ? `${text.startsWith("+") ? "+" : ""}${digits}` : ""
}

function decisionMakers(lead?: Lead) {
  const rows = (lead?.decisionMakers || []).filter((item) => item.name || item.role)
  if (rows.length) return rows
  return lead?.decisionMakerName || lead?.decisionMakerRole ? [{ name: lead.decisionMakerName, role: lead.decisionMakerRole }] : []
}

function phoneOptions(lead?: Lead) {
  const rows = (lead?.phoneNumbers || []).map((phone) => ({
    value: String(phone.value || phone.dial || "").trim(),
    dial: cleanPhone(phone.dial || phone.value),
    type: String(phone.type || phone.label || "Phone"),
    primary: Boolean(phone.primary),
  })).filter((phone) => phone.value || phone.dial)
  const fallback = cleanPhone(lead?.phoneDial || lead?.phone)
  if (fallback && !rows.some((phone) => phone.dial === fallback)) rows.unshift({ value: lead?.phone || fallback, dial: fallback, type: "Primary", primary: true })
  return rows.filter((phone, index) => phone.dial && rows.findIndex((item) => item.dial === phone.dial) === index)
}

function numeric(...values: unknown[]) {
  const value = values.find((item) => item !== "" && item !== null && item !== undefined)
  const match = String(value ?? "").match(/-?\d+(?:\.\d+)?/)
  return match ? Number(match[0]) : 0
}

function normalizedBusiness(value = "") {
  return value.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim()
}

export function ConsolePage() {
  const user = useCurrentUser().data!
  const isSetter = user.role === "setter"
  const prefs = useMemo(storedPreferences, [])
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  const linkedLeadId = params.get("leadId") || ""
  const linkedSheet = linkedLeadId.includes("::") ? linkedLeadId.split("::")[0] : ""
  const [sheet, setSheet] = useState(linkedSheet || prefs.sheet || "")
  const [campaignId, setCampaignId] = useState(params.get("campaignId") || prefs.campaignId || "")
  const [search, setSearch] = useState(prefs.search || "")
  const [queueMode, setQueueMode] = useState(prefs.queueMode || "active")
  const [sortBy, setSortBy] = useState(prefs.queueSortBy || "row")
  const [sortDir, setSortDir] = useState(prefs.queueSortDir || "desc")
  const [dmOnly, setDmOnly] = useState(Boolean(prefs.dmNameOnly))
  const [queueSource, setQueueSource] = useState(isSetter ? "sheet" : prefs.queueSource === "manual" ? "manual" : "sheet")
  const [manualPhone, setManualPhone] = useState("")
  const [phoneOverride, setPhoneOverride] = useState(cleanPhone(params.get("phone") || ""))
  const [provider, setProvider] = useState(prefs.callProvider === "quo" ? "quo" : "zoom")
  const [selectedId, setSelectedId] = useState(linkedLeadId)
  const [dmIndex, setDmIndex] = useState<Record<string, number>>({})
  const [status, setStatus] = useState("Ready to call.")
  const [error, setError] = useState("")
  const [autoCallHandled, setAutoCallHandled] = useState(false)
  const campaignInitialized = useRef(false)

  const config = useQuery({ queryKey: ["console-config"], queryFn: () => apiRequest<Config>("/api/config") })
  const campaigns = useQuery({ queryKey: ["console-campaigns"], queryFn: () => apiRequest<CampaignsPayload>("/api/campaigns") })

  useEffect(() => {
    const sheets = config.data?.sheets || []
    if (!isSetter && (!sheet || !sheets.some((item) => item.name === sheet))) setSheet(sheets.find((item) => item.name === config.data?.defaultSheet)?.name || sheets[0]?.name || "")
  }, [config.data, isSetter, sheet])

  useEffect(() => {
    const rows = campaigns.data?.campaigns || []
    if (!campaigns.data || campaignInitialized.current) return
    campaignInitialized.current = true
    const next = isSetter ? (rows.length === 1 ? rows[0].id : campaigns.data.activeCampaignId || "") : campaignId || campaigns.data.activeCampaignId || ""
    if (next && !rows.some((campaign) => campaign.id === next)) setCampaignId("")
    else if (next !== campaignId) setCampaignId(next)
  }, [campaignId, campaigns.data, isSetter])

  const queue = useQuery({
    queryKey: ["console-queue", campaignId, sheet],
    enabled: Boolean(campaignId || (!isSetter && sheet)),
    queryFn: async () => {
      const path = campaignId ? `/api/campaign-leads?campaignId=${encodeURIComponent(campaignId)}` : `/api/leads?sheet=${encodeURIComponent(sheet)}`
      const [work, logs] = await Promise.all([apiRequest<QueuePayload>(path), apiRequest<LogsPayload>("/api/logs")])
      return { leads: work.leads || [], campaign: work.campaign, leadState: logs.leadState || work.state?.leadState || {}, logs: logs.logs || [] }
    },
  })

  const filtered = useMemo(() => {
    const leads = [...(queue.data?.leads || [])]
    const state = queue.data?.leadState || {}
    const calledPhones = new Map<string, Set<string>>()
    const calledBusinesses = new Map<string, Set<string>>()
    for (const log of queue.data?.logs || []) {
      if (log.outcome === "skipped") continue
      const phone = cleanPhone(log.phone)
      const business = normalizedBusiness(log.businessName)
      if (phone) calledPhones.set(phone, new Set([...(calledPhones.get(phone) || []), log.leadId || ""]))
      if (business) calledBusinesses.set(business, new Set([...(calledBusinesses.get(business) || []), log.leadId || ""]))
    }
    const term = search.trim().toLowerCase()
    const rows = leads.filter((lead) => {
      const current = state[lead.id] || {}
      const haystack = [lead.businessName, lead.decisionMakerName, lead.decisionMakerRole, lead.phone, lead.address, lead.city, lead.category, lead.note].join(" ").toLowerCase()
      if (term && !haystack.includes(term)) return false
      if (dmOnly && !lead.hasDecisionMakerName && !lead.decisionMakerName && !decisionMakers(lead).some((dm) => dm.name)) return false
      if (queueMode !== "all" && !cleanPhone(lead.phoneDial || lead.phone)) return false
      const phoneMatches = calledPhones.get(cleanPhone(lead.phoneDial || lead.phone))
      const businessMatches = calledBusinesses.get(normalizedBusiness(lead.businessName))
      const duplicate = (phoneMatches && (phoneMatches.size > 1 || !phoneMatches.has(lead.id))) || (businessMatches && (businessMatches.size > 1 || !businessMatches.has(lead.id)))
      if (queueMode !== "all" && queueMode !== "callbacks" && duplicate) return false
      if (queueMode === "fresh") return !current.lastOutcome && !lead.hasImportedNote && !String(lead.importedNote || lead.note || "").trim()
      if (queueMode === "callbacks") return CALLBACK_OUTCOMES.has(current.lastOutcome || "")
      if (queueMode === "active") return !current.terminal && !TERMINAL_OUTCOMES.has(current.lastOutcome || "")
      return true
    })
    const byRow = (a: Lead, b: Lead) => String(a.sheetName || "").localeCompare(String(b.sheetName || "")) || Number(a.rowNumber || 0) - Number(b.rowNumber || 0)
    rows.sort((a, b) => {
      let result = byRow(a, b)
      if (sortBy === "reviews") result = numeric(a.reviewCount) - numeric(b.reviewCount)
      else if (sortBy === "rating") result = numeric(a.ratingNumber, a.googleRating, a.averageRating, a.yelpRating) - numeric(b.ratingNumber, b.googleRating, b.averageRating, b.yelpRating)
      else if (sortBy === "business") result = String(a.businessName || "").localeCompare(String(b.businessName || ""))
      else if (sortBy === "city") result = String(a.city || "").localeCompare(String(b.city || ""))
      return sortBy === "row" ? result : result * (sortDir === "asc" ? 1 : -1) || byRow(a, b)
    })
    return rows
  }, [dmOnly, queue.data, queueMode, search, sortBy, sortDir])

  const selectedIndex = Math.max(0, filtered.findIndex((lead) => lead.id === selectedId))
  const lead = filtered[selectedIndex]
  const current = lead ? queue.data?.leadState[lead.id] || {} : {}
  const dms = decisionMakers(lead)
  const shownDmIndex = lead ? Math.min(dmIndex[lead.id] || 0, Math.max(0, dms.length - 1)) : 0
  const phones = phoneOptions(lead)
  const shownPhoneIndex = Math.max(0, phones.findIndex((phone) => phone.dial === phoneOverride) >= 0 ? phones.findIndex((phone) => phone.dial === phoneOverride) : phones.findIndex((phone) => phone.primary) >= 0 ? phones.findIndex((phone) => phone.primary) : 0)
  const activePhone = phoneOverride || phones[shownPhoneIndex]?.dial || cleanPhone(lead?.phoneDial || lead?.phone)
  const activeCampaign = queue.data?.campaign || campaigns.data?.campaigns?.find((campaign) => campaign.id === campaignId)

  useEffect(() => {
    if (!filtered.length && !queue.data?.leads.some((item) => item.id === selectedId)) setSelectedId("")
    else if (!filtered.some((item) => item.id === selectedId) && !queue.data?.leads.some((item) => item.id === selectedId)) setSelectedId(filtered[0].id)
  }, [filtered, queue.data?.leads, selectedId])

  useEffect(() => {
    if (linkedLeadId && queue.data?.leads.some((item) => item.id === linkedLeadId) && !filtered.some((item) => item.id === linkedLeadId) && queueMode !== "all") setQueueMode("all")
  }, [filtered, linkedLeadId, queue.data?.leads, queueMode])

  useEffect(() => {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ sheet, campaignId, queueMode, search, queueSortBy: sortBy, queueSortDir: sortDir, dmNameOnly: dmOnly, queueSource, callProvider: provider })) } catch { /* best effort */ }
  }, [campaignId, dmOnly, provider, queueMode, queueSource, search, sheet, sortBy, sortDir])

  useEffect(() => {
    if (params.get("autocall") !== "1" || autoCallHandled || !lead || (linkedLeadId && lead.id !== linkedLeadId)) return
    if (!activePhone) return
    setAutoCallHandled(true)
    setStatus(`${provider === "quo" ? "Quo" : "Zoom"} call launched.`)
    window.location.href = provider === "quo" ? `tel:${activePhone}` : `zoomphonecall://${activePhone}`
  }, [activePhone, autoCallHandled, lead, linkedLeadId, params, provider])

  function selectLead(id: string) { setSelectedId(id); setPhoneOverride(""); setError(""); setStatus("Ready to call.") }
  function move(delta: number) { const next = filtered[selectedIndex + delta]; if (next) selectLead(next.id) }
  function cycleDm() { if (lead && dms.length > 1) setDmIndex((value) => ({ ...value, [lead.id]: (shownDmIndex + 1) % dms.length })) }
  function cyclePhone() { if (phones.length > 1) { const next = phones[(shownPhoneIndex + 1) % phones.length]; setPhoneOverride(next.dial); setStatus(`Selected phone: ${next.value || next.dial}`) } }
  function useManualPhone() { const phone = cleanPhone(manualPhone); if (!phone) { setError("Enter a valid phone number for manual mode."); return } setQueueSource("manual"); setPhoneOverride(phone); setError(""); setStatus(`Manual number loaded: ${phone}`) }
  function launchCall() {
    if (!lead) { setError("Select a lead before calling."); return }
    if (!activePhone) { setError("This lead has no callable phone number."); return }
    setError("")
    setStatus(`${provider === "quo" ? "Quo" : "Zoom"} call launched.`)
    window.location.href = provider === "quo" ? `tel:${activePhone}` : `zoomphonecall://${activePhone}`
  }

  if (config.isPending || campaigns.isPending) return <div className="vc-route-status">Loading Console…</div>
  if (config.error || campaigns.error) return <div className="vc-route-status vc-route-error">{(config.error || campaigns.error)?.message}</div>

  const progress = activeCampaign?.progress || {}
  const campaignSummary = activeCampaign ? `${activeCampaign.name}: ${progress.todayCalls || 0}/${progress.dailyTarget || activeCampaign.dailyTarget || 0} today, ${progress.todayRemaining || 0} left. ${progress.totalCalls || 0} total calls logged.` : isSetter ? "No active campaign is assigned. Ask a manager to assign your queue." : "No campaign selected. Sheet queue mode is active."
  const dm = dms[shownDmIndex]
  const reviewCount = lead?.reviewCount === "" ? undefined : lead?.reviewCount
  const rating = [lead?.ratingNumber, lead?.googleRating, lead?.averageRating, lead?.yelpRating].find((value) => value !== "" && value !== undefined && value !== null)

  return (
    <div className="console-shell">
      <header className="console-topbar">
        <div className="brand"><div><span className="brand-kicker">Outbound call console</span><h1>Main Console</h1><p>{config.data?.leadFile || "VoiceCake lead workspace"}</p></div></div>
        <div className="console-campaign-chip"><span>Active queue</span><strong>{activeCampaign?.name || sheet || "Sheet queue"}</strong></div>
      </header>

      <section className="console-session-strip" aria-label="Call status">
        <div className="console-metric"><span>Queue</span><strong>{filtered.length}</strong></div>
        <div className="console-metric"><span>Attempts</span><strong>{current.attempts || 0}</strong></div>
        <div className="console-metric"><span>Recorder</span><strong>Off</strong></div>
        <div className="console-metric"><span>Position</span><strong>{filtered.length ? `${selectedIndex + 1} / ${filtered.length}` : "Ready"}</strong></div>
      </section>

      <section className="console-workspace">
        <aside className="console-queue-panel">
          <div className="console-section-label">Queue controls</div>
          <div className="console-control-stack">
            <label className="field"><span>Campaign</span><select aria-label="Campaign" value={campaignId} disabled={isSetter && (campaigns.data?.campaigns?.length || 0) <= 1} onChange={(event) => { setCampaignId(event.target.value); setSelectedId("") }}><option value="">{sheet || "No campaign"}</option>{(campaigns.data?.campaigns || []).filter((campaign) => campaign.status !== "archived").map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name} ({campaign.progress?.todayCalls || 0}/{campaign.progress?.dailyTarget || campaign.dailyTarget || 0} today)</option>)}</select></label>
            <p className="console-campaign-summary">{campaignSummary}</p>
            <label className="field"><span>Sheet</span><select aria-label="Sheet" value={sheet} disabled={Boolean(campaignId) || isSetter} onChange={(event) => { setSheet(event.target.value); setSelectedId("") }}>{(config.data?.sheets || []).map((item) => <option key={item.name} value={item.name}>{item.name} ({item.callableCount || 0})</option>)}</select></label>
            <label className="field console-search-field"><span>Search</span><Search aria-hidden="true" /><input type="search" value={search} placeholder="Search company, phone, city…" onChange={(event) => setSearch(event.target.value)} /></label>
            <label className="field"><span>Queue</span><select value={queueMode} onChange={(event) => setQueueMode(event.target.value)}><option value="active">Active leads</option><option value="fresh">Fresh only</option><option value="callbacks">Callbacks</option><option value="all">All leads</option></select></label>
            {!isSetter ? <div className="console-source-tabs"><button className={queueSource === "sheet" ? "active" : ""} type="button" onClick={() => { setQueueSource("sheet"); setPhoneOverride("") }}>Sheet</button><button className={queueSource === "manual" ? "active" : ""} type="button" onClick={() => setQueueSource("manual")}>Manual</button></div> : null}
            {queueSource === "manual" ? <div className="console-manual"><label className="field"><span>Manual phone</span><input type="tel" value={manualPhone} placeholder="+44…" onChange={(event) => setManualPhone(event.target.value)} /></label><button className="secondary-btn" type="button" onClick={useManualPhone}>Use number</button></div> : null}
            <div className="console-sort-row"><label className="field"><span>Sort by</span><select value={sortBy} onChange={(event) => setSortBy(event.target.value)}><option value="row">Sheet order</option><option value="reviews">Reviews</option><option value="rating">Rating</option><option value="business">Business</option><option value="city">City</option></select></label><label className="field"><span>Order</span><select value={sortDir} onChange={(event) => setSortDir(event.target.value)}><option value="desc">Highest first</option><option value="asc">Lowest first</option></select></label></div>
            <label className="console-toggle"><input type="checkbox" checked={dmOnly} onChange={(event) => setDmOnly(event.target.checked)} /><span>Only leads with decision maker name</span></label>
          </div>
          <div className="console-queue-count"><span>Leads in queue</span><strong>{filtered.length}</strong></div>
          <div className="console-lead-list">{queue.isPending ? <div className="console-empty">Loading queue…</div> : null}{!queue.isPending && !filtered.length ? <div className="console-empty">No leads match current queue.</div> : null}{filtered.slice(0, 350).map((item) => { const itemState = queue.data?.leadState[item.id] || {}; return <button key={item.id} className={`console-lead-row${item.id === lead?.id ? " active" : ""}`} type="button" onClick={() => selectLead(item.id)}><span><strong>{item.businessName || "Unnamed lead"}</strong><small>{item.phone || item.category || `Row ${item.rowNumber}`}</small></span><em className={itemState.terminal ? "terminal" : ""}>{itemState.lastOutcomeLabel || itemState.lastOutcome || "New"}</em></button> })}</div>
          <div className="console-queue-footer">{filtered.length ? `1-${Math.min(8, filtered.length)} of ${filtered.length}` : "0-0 of 0"}</div>
        </aside>

        <section className="console-call-column">
          {error ? <div className="error-box">{error}</div> : null}
          <article className="console-lead-card">
            <div className="console-lead-pager"><span>{filtered.length ? `${selectedIndex + 1} / ${filtered.length}` : "0 / 0"}</span><div><button type="button" aria-label="Previous lead" disabled={!lead || selectedIndex === 0} onClick={() => move(-1)}><ChevronLeft /></button><button type="button" aria-label="Next lead" disabled={!lead || selectedIndex >= filtered.length - 1} onClick={() => move(1)}><ChevronRight /></button></div></div>
            <div className="console-lead-chip"><span>Active</span><small>{lead ? `${lead.sheetName || sheet} · Row ${lead.rowNumber || "-"}` : "No lead selected"}</small></div>
            <h2>{lead?.businessName || (isSetter && !campaignId ? "No campaign assigned" : "No leads in queue")}</h2>
            <dl className="console-lead-details">
              <div><dt>Decision maker</dt><dd><span>{dm ? [dm.name, dm.role ? `(${dm.role})` : ""].filter(Boolean).join(" ") : "-"}</span><button type="button" disabled={dms.length <= 1} onClick={cycleDm}>{dms.length ? `${shownDmIndex + 1}/${dms.length}` : "0/0"}</button></dd></div>
              <div><dt>Phone</dt><dd><span className="mono-value">{phoneOverride || phones[shownPhoneIndex]?.value || "-"}</span><button type="button" disabled={phones.length <= 1} onClick={cyclePhone}>{phones.length ? `${shownPhoneIndex + 1}/${phones.length}` : "0/0"}</button></dd></div>
              <div><dt>Reviews</dt><dd>{reviewCount !== undefined ? `${reviewCount} review${Number(reviewCount) === 1 ? "" : "s"}` : "-"}</dd></div>
              <div><dt>Rating</dt><dd>{rating !== undefined ? `${rating} rating` : "-"}</dd></div>
              <div className="wide"><dt>Address</dt><dd>{lead?.address || "-"}</dd></div>
            </dl>
            <div className="console-lead-links">{lead?.website ? <a href={lead.website} target="_blank" rel="noreferrer"><ExternalLink /> Website</a> : null}{lead?.googleMapsUrl ? <a href={lead.googleMapsUrl} target="_blank" rel="noreferrer"><MapPin /> Google Maps</a> : null}</div>
          </article>

          <section className="console-call-controls">
            <div className="console-call-head"><span>Call controls</span><label><span>Platform</span><select aria-label="Calling platform" value={provider} onChange={(event) => setProvider(event.target.value)}><option value="zoom">Zoom Phone</option><option value="quo">Quo</option></select></label><div role="status">{status}</div></div>
            <button className="primary-btn console-call-button" type="button" disabled={!lead} onClick={launchCall}><Phone />Call {provider === "quo" ? "Quo" : "Zoom"}</button>
          </section>
        </section>
      </section>
    </div>
  )
}
