import { useState } from "react"
import { useQuery } from "@tanstack/react-query"

import { Field, Modal, PageHead, Select, Stats, Table, type Column } from "@/components/kit"
import { confirmAction } from "@/components/product/confirm-action"
import { apiRequest } from "@/lib/api"
import { callbackTime, dateTime, duration, personLabel, plural, toDate } from "@/lib/format"
import { optionsFrom, useRun } from "@/lib/hooks"
import { importLeadFileToCloud } from "@/lib/lead-import"

type Phone = { dial?: string; value?: string; type?: string; label?: string; primary?: boolean; provided?: boolean }
type Attempt = { attemptNumber?: number; outcome?: string; outcomeLabel?: string; createdAt?: string; durationSec?: number; notes?: string; callbackAt?: string; callbackTimezone?: string; meetingAt?: string; recordingId?: string }
type Lead = {
  id: string; sheetName?: string; rowNumber?: number; businessName?: string; decisionMakerName?: string; decisionMakerRole?: string; decisionMakers?: { name?: string; role?: string }[]
  hasDecisionMakerName?: boolean; category?: string; address?: string; city?: string; region?: string; country?: string; phone?: string; phoneDial?: string; phoneNumbers?: Phone[]; phoneSlots?: Phone[]
  website?: string; googleMapsUrl?: string; googleRating?: string; yelpRating?: string; ratingNumber?: number; reviewCount?: number; note?: string; statusNotes?: string; tags?: string[]; attempts?: number
  callable?: boolean; terminal?: boolean; hasImportedNote?: boolean; callbackAt?: string; callbackTimezone?: string; lastCalledAt?: string; lastOutcome?: string; lastOutcomeLabel?: string
  nextAction?: { key?: string; label?: string }; priority?: { score?: number; label?: string; manual?: string }; annotation?: { priority?: string; nextAction?: string; notes?: string }
  manualNotes?: string; history?: Attempt[]; profileFields?: { label: string; value?: string }[]; rawFields?: { label: string; value?: string }[]
}

const EMPTY = { search: "", status: "", nextAction: "", outcome: "", country: "", region: "", city: "", minRating: "", minReviews: "", phoneType: "", dmOnly: "", noWebsite: "" }
type Filters = typeof EMPTY
const VIEWS: { id: string; label: string; filters: Partial<Filters>; sort: string }[] = [
  { id: "fresh_callable", label: "Fresh callable leads", filters: { status: "fresh", nextAction: "call_now" }, sort: "priority" },
  { id: "callbacks", label: "Callbacks due", filters: { status: "callbacks", nextAction: "callback" }, sort: "callback_due" },
  { id: "retry", label: "No answer retry", filters: { nextAction: "retry" }, sort: "attempts" },
  { id: "dm_followup", label: "DM reached follow-up", filters: { nextAction: "dm_followup" }, sort: "last_called" },
  { id: "proof", label: "Resonated, send proof", filters: { nextAction: "send_proof" }, sort: "last_called" },
  { id: "high_rating_no_website", label: "High rating, no website", filters: { minRating: "4.5", noWebsite: "yes" }, sort: "priority" },
  { id: "mobile_numbers", label: "Mobile numbers only", filters: { phoneType: "Mobile" }, sort: "priority" },
]
const STATUS = [["callable", "Callable"], ["no_phone", "No phone"], ["fresh", "Fresh"], ["attempted", "Attempted"], ["callbacks", "Callbacks"], ["booked", "Booked"], ["terminal", "Closed"]] as const
const SORTS = [["row", "Sheet order"], ["priority", "Priority"], ["last_called", "Last called"], ["callback_due", "Callback due"], ["attempts", "Attempts"], ["rating", "Rating"], ["reviews", "Reviews"], ["business", "Business"], ["city", "City"]] as const
const num = (value: unknown) => Number(value) || 0
const time = (value?: string) => toDate(value)?.getTime() || 0
const text = (a?: string, b?: string) => (a || "").localeCompare(b || "")
const SORT: Record<string, (a: Lead, b: Lead) => number> = {
  priority: (a, b) => num(b.priority?.score) - num(a.priority?.score),
  last_called: (a, b) => time(b.lastCalledAt) - time(a.lastCalledAt),
  callback_due: (a, b) => (time(a.callbackAt) || Infinity) - (time(b.callbackAt) || Infinity),
  attempts: (a, b) => num(b.attempts) - num(a.attempts),
  rating: (a, b) => (b.ratingNumber ?? -1) - (a.ratingNumber ?? -1),
  reviews: (a, b) => (b.reviewCount ?? -1) - (a.reviewCount ?? -1),
  business: (a, b) => text(a.businessName, b.businessName),
  city: (a, b) => text(a.city, b.city) || num(a.rowNumber) - num(b.rowNumber),
  row: (a, b) => text(a.sheetName, b.sheetName) || num(a.rowNumber) - num(b.rowNumber),
}
const attempted = (lead: Lead) => num(lead.attempts) > 0 || Boolean(lead.hasImportedNote)
const isCallback = (lead: Lead) => lead.lastOutcome === "callback" || Boolean(lead.callbackAt)
const STATUS_TEST: Record<string, (lead: Lead) => boolean> = {
  callable: (lead) => Boolean(lead.callable), no_phone: (lead) => !lead.callable, fresh: (lead) => !attempted(lead), attempted,
  callbacks: isCallback, booked: (lead) => lead.lastOutcome === "booked", terminal: (lead) => Boolean(lead.terminal),
}
const dial = (lead?: Lead) => lead?.phoneNumbers?.find((phone) => phone.dial)?.dial || lead?.phoneDial || ""
const consoleUrl = (lead: Lead, phone = dial(lead), call = false) => `/?${new URLSearchParams({ leadId: lead.id, ...phone && { phone }, ...call && { autocall: "1" } })}`
const outcomeOf = (lead: Lead) => lead.lastOutcomeLabel || lead.lastOutcome || "New"
const share = (part: number, total: number) => total ? `${Math.round((part / total) * 100)}% visible` : "0% visible"

function matches(lead: Lead, f: Filters) {
  const term = f.search.trim().toLowerCase()
  const haystack = () => [lead.businessName, personLabel(lead), lead.category, lead.address, lead.city, lead.region, lead.country, lead.phone, lead.website, lead.googleMapsUrl, lead.note, lead.statusNotes,
    ...(lead.phoneNumbers || []).map((phone) => `${phone.value} ${phone.type}`), ...(lead.tags || []), lead.nextAction?.label, lead.priority?.label].join(" ").toLowerCase()
  return (!term || haystack().includes(term)) && (!f.status || STATUS_TEST[f.status](lead))
    && (!f.dmOnly || Boolean(lead.hasDecisionMakerName || lead.decisionMakerName?.trim() || lead.decisionMakers?.some((dm) => dm.name?.trim())))
    && (!f.nextAction || lead.nextAction?.key === f.nextAction) && (!f.outcome || lead.lastOutcome === f.outcome)
    && (!f.country || lead.country === f.country) && (!f.region || lead.region === f.region) && (!f.city || lead.city === f.city)
    && (!f.minRating || num(lead.ratingNumber) >= Number(f.minRating)) && (!f.minReviews || num(lead.reviewCount) >= Number(f.minReviews))
    && (!f.noWebsite || !lead.website) && (!f.phoneType || Boolean(lead.phoneNumbers?.some((phone) => phone.type === f.phoneType)))
}

export function LeadsPage() {
  const dashboard = useQuery({ queryKey: ["leads-dashboard"], queryFn: () => apiRequest<{ sheets?: { name: string; leadCount: number; leads?: Lead[] }[]; summary?: { totalLeads?: number; attemptedLeads?: number } }>("/api/leads-dashboard") })
  const [urlLead] = useState(() => new URLSearchParams(window.location.search).get("leadId") || "")
  const [sheetName, setSheetName] = useState(() => urlLead.split("::")[1] ? urlLead.split("::")[0] : "")
  const [filters, setFilters] = useState(EMPTY)
  const [view, setView] = useState("")
  const [sort, setSort] = useState("row")
  const [picked, setPicked] = useState(urlLead)
  const [draft, setDraft] = useState({ id: "", tags: "", priority: "", nextAction: "", notes: "" })
  const [importing, setImporting] = useState({ open: false, name: "", file: null as File | null, status: "" })
  const { busy, message, error, run } = useRun(() => dashboard.refetch())
  const sheets = dashboard.data?.sheets || []
  const sheet = sheets.find((row) => row.name === sheetName)
  const all = sheets.flatMap((row) => row.leads || [])
  const pool = sheet ? sheet.leads || [] : all
  const rows = pool.filter((lead) => matches(lead, filters)).sort(SORT[sort] || SORT.row)
  const selectedId = rows.some((lead) => lead.id === picked) ? picked : rows[0]?.id || ""
  const detail = useQuery({ queryKey: ["lead-detail", selectedId], queryFn: () => apiRequest<{ lead?: Lead }>(`/api/lead-detail?leadId=${encodeURIComponent(selectedId)}`), enabled: Boolean(selectedId) })
  const base = all.find((lead) => lead.id === selectedId)
  const lead = base && { ...base, ...detail.data?.lead }
  const crm = draft.id === lead?.id ? draft : { id: lead?.id || "", tags: (lead?.tags || []).join(", "), priority: lead?.annotation?.priority || lead?.priority?.manual || "", nextAction: lead?.annotation?.nextAction || "", notes: lead?.manualNotes || lead?.annotation?.notes || "" }
  const loading = Boolean(lead) && detail.isPending
  const filter = (key: keyof Filters) => (value: string) => { setView(""); setFilters((current) => ({ ...current, [key]: value })) }
  const pickView = (id: string) => { const chosen = VIEWS.find((row) => row.id === id); setView(id); if (chosen) { setFilters({ ...EMPTY, ...chosen.filters }); setSort(chosen.sort) } }
  const places = (key: "country" | "region" | "city") => optionsFrom(pool, (row) => [row[key] || "", row[key] || ""])
  const count = (test: (lead: Lead) => boolean) => rows.filter(test).length

  const saveCrm = () => run(async () => {
    await apiRequest("/api/lead-annotation", { method: "POST", body: JSON.stringify({ leadId: crm.id, tags: crm.tags.split(",").map((tag) => tag.trim()).filter(Boolean), priority: crm.priority, nextAction: crm.nextAction, notes: crm.notes.trim() }) })
    await detail.refetch()
    return "Lead CRM fields saved."
  })
  const deleteList = () => sheet && confirmAction(`Delete lead list "${sheet.name}" (${plural(sheet.leadCount, "lead")})?\n\nCall status, notes, CRM fields, campaign membership, reviews and transcription jobs for this list are cleared too, so a corrected import starts clean. Recording audio is not deleted.`)
    && run(async () => { const result = await apiRequest<{ deletedSheet?: string }>("/api/delete-lead-list", { method: "POST", body: JSON.stringify({ sheetName: sheet.name, deleteHistory: true }) }); setSheetName(""); return `Deleted ${result.deletedSheet || sheet.name}.` })
  const importList = () => run(async () => {
    if (!importing.file) throw new Error("Choose a spreadsheet before importing.")
    const result = await importLeadFileToCloud(importing.file, importing.name, (status) => setImporting((current) => ({ ...current, status })))
    const names = result.importedSheets.map((row) => row.sheetName).filter(Boolean) as string[]
    const total = result.importedSheets.reduce((sum, row) => sum + num(row.leadRows), 0)
    setSheetName(names[0] || "")
    setImporting({ open: false, name: "", file: null, status: "" })
    return names.length ? `Imported ${plural(total, "lead row")} into ${names.join(", ")}.` : "Import completed."
  })

  const columns: Column<Lead>[] = [
    ["Business", (row) => <><strong>{row.businessName || "Unnamed lead"}</strong><br /><span className="muted">{[personLabel(row), row.category || "No category", `${row.sheetName} row ${row.rowNumber}`].filter((item) => item !== "-").join(" · ")}</span></>],
    ["Location", (row) => <>{[row.city, row.region, row.country].filter(Boolean).join(", ") || "-"}<br /><span className="muted">{row.address || "No address"}</span></>],
    ["Phone", (row) => row.phoneNumbers?.length ? <>{row.phoneNumbers[0].value || row.phoneNumbers[0].dial}<br /><span className="muted">{row.phoneNumbers[0].type}{row.phoneNumbers.length > 1 ? ` · +${row.phoneNumbers.length - 1} more` : ""}</span></> : <span className="muted">No phone</span>],
    ["Rating", (row) => <>{row.googleRating || row.yelpRating || "-"}<br /><span className="muted">{row.reviewCount == null ? "Reviews unknown" : `${row.reviewCount} reviews`}</span></>],
    ["Attempts", (row) => <span className="mono">{row.attempts || 0}</span>],
    ["Next action", (row) => <>{row.nextAction?.label || "Review lead"}<br /><span className="muted">{row.priority?.label || "Priority"} · {row.priority?.score || 0}</span></>],
    ["Last outcome", outcomeOf],
    ["Callback", (row) => <span className="mono">{callbackTime(row.callbackAt, row.callbackTimezone)}</span>],
    ["Call", (row) => <a className="btn small" aria-disabled={!dial(row)} href={consoleUrl(row, dial(row), true)} onClick={(event) => event.stopPropagation()}>Call</a>],
  ]

  return <div className="page">
    <PageHead eyebrow="Campaign CRM" title="Leads" sub={error || message || (dashboard.isPending ? "Loading leads" : `${dashboard.data?.summary?.totalLeads || all.length} leads · ${dashboard.data?.summary?.attemptedLeads || 0} attempted`)}>
      <button className="btn" type="button" onClick={() => setImporting({ ...importing, open: true })}>Import list</button>
      <button className="btn danger" type="button" disabled={!sheet || busy} onClick={deleteList}>Delete list</button>
      <a className="btn" href={`/api/export/leads.csv${sheet ? `?sheet=${encodeURIComponent(sheet.name)}` : ""}`} download>Export CSV</a>
    </PageHead>
    {dashboard.error ? <div className="error">{dashboard.error.message}</div> : null}
    <section className="split">
      <aside className="panel">
        <Select label="Lead list" all="All lists" value={sheetName} onChange={(value) => { setSheetName(value); setFilters((current) => ({ ...current, country: "", region: "", city: "" })) }} options={sheets.map((row) => [row.name, `${row.name} (${row.leadCount})`] as const)} />
        <Select label="Saved view" all="Custom filters" value={view} onChange={pickView} options={VIEWS.map((row) => [row.id, row.label] as const)} />
        <Field label="Search"><input type="search" placeholder="Business, phone, city, website" value={filters.search} onChange={(event) => filter("search")(event.target.value)} /></Field>
        <Select label="Status" all="All leads" value={filters.status} onChange={filter("status")} options={STATUS} />
        <Select label="Next action" all="All next actions" value={filters.nextAction} onChange={filter("nextAction")} options={optionsFrom(all, (row) => [row.nextAction?.key || "", row.nextAction?.label || "Review lead"])} />
        <label className="row"><input type="checkbox" className="check" checked={Boolean(filters.dmOnly)} onChange={(event) => filter("dmOnly")(event.target.checked ? "yes" : "")} />Only leads with a decision maker name</label>
        <Select label="Last outcome" all="All outcomes" value={filters.outcome} onChange={filter("outcome")} options={optionsFrom(all, (row) => [row.lastOutcome || "", outcomeOf(row)])} />
        <Select label="Country" all="All countries" value={filters.country} onChange={filter("country")} options={places("country")} />
        <div className="row two"><Select label="Region" all="All regions" value={filters.region} onChange={filter("region")} options={places("region")} /><Select label="City" all="All cities" value={filters.city} onChange={filter("city")} options={places("city")} /></div>
        <div className="row two"><Field label="Min rating"><input type="number" min="0" max="5" step="0.1" placeholder="0.0" value={filters.minRating} onChange={(event) => filter("minRating")(event.target.value)} /></Field><Field label="Min reviews"><input type="number" min="0" placeholder="0" value={filters.minReviews} onChange={(event) => filter("minReviews")(event.target.value)} /></Field></div>
        <button className="btn" type="button" onClick={() => { setView(""); setFilters(EMPTY) }}>Clear filters</button>
      </aside>

      <section className="panel stack">
        <Stats items={[["Visible leads", rows.length, sheetName || "All lists"], ["Callable", count((row) => Boolean(row.callable)), share(count((row) => Boolean(row.callable)), rows.length)], ["Fresh", count((row) => !num(row.attempts)), share(count((row) => !num(row.attempts)), rows.length)],
          ["Attempted", count((row) => num(row.attempts) > 0), share(count((row) => num(row.attempts) > 0), rows.length)], ["Callbacks", count(isCallback), share(count(isCallback), rows.length)], ["Booked", count(STATUS_TEST.booked), share(count(STATUS_TEST.booked), rows.length)]]} />
        <div className="row"><div><strong>{sheetName || "All lists"}</strong> <span className="muted">{rows.length} visible from {plural(pool.length, "lead")}</span></div><div className="push"><Select label="Sort" value={sort} onChange={setSort} options={SORTS} /></div></div>
        <Table columns={columns} rows={rows} selected={selectedId} onSelect={(row) => setPicked(row.id)} empty={dashboard.isPending ? "Loading leads." : "No leads match the current filters."} />
      </section>

      <aside className="panel">
        <div><span className="eyebrow">Selected lead</span><h2>{lead?.businessName || "Select a lead"}</h2></div>
        {lead ? <div className="row">{[`${lead.sheetName} row ${lead.rowNumber}`, personLabel(lead), lead.callable ? "Callable" : "No phone", lead.city || lead.country || "Location unknown", lead.ratingNumber ? `Rating ${lead.ratingNumber}` : "No rating"].map((tag) => <span className="chip" key={tag}>{tag}</span>)}</div> : null}
        <dl className="meta"><div><dt>Attempts</dt><dd>{lead?.attempts || 0}</dd></div><div><dt>Last outcome</dt><dd>{lead ? outcomeOf(lead) : "-"}</dd></div></dl>
        {lead ? <div className="row two">
          <a className="btn primary small" aria-disabled={!dial(lead)} href={consoleUrl(lead, dial(lead), true)}>Call in Console</a>
          <a className="btn small" href={consoleUrl(lead)}>Open Console</a>
          <a className="btn small" aria-disabled={!lead.website} href={lead.website} target="_blank" rel="noreferrer">Website</a>
          <a className="btn small" aria-disabled={!lead.googleMapsUrl} href={lead.googleMapsUrl} target="_blank" rel="noreferrer">Maps</a>
        </div> : null}
        {lead ? <div className="card">
          <span className="eyebrow">CRM fields</span>
          <Field label="Tags"><input placeholder="good fit, needs proof" value={crm.tags} onChange={(event) => setDraft({ ...crm, tags: event.target.value })} /></Field>
          <div className="row two"><Select label="Priority" all="Auto" value={crm.priority} onChange={(priority) => setDraft({ ...crm, priority })} options={[["high", "High"], ["normal", "Normal"], ["low", "Low"]]} />
            <Select label="Next action" all="Auto" value={crm.nextAction} onChange={(nextAction) => setDraft({ ...crm, nextAction })} options={["Call now", "Callback", "Send proof", "Retry", "Review lead"]} /></div>
          <Field label="CRM notes"><textarea rows={3} placeholder="Internal lead context" value={crm.notes} onChange={(event) => setDraft({ ...crm, notes: event.target.value })} /></Field>
          <button className="btn small" type="button" disabled={busy} onClick={saveCrm}>Save CRM fields</button>
        </div> : null}
        {lead ? <div className="list"><span className="eyebrow">Phone numbers</span>
          {(lead.phoneSlots?.length ? lead.phoneSlots : lead.phoneNumbers || []).map((phone, index) => <div className="card" key={index}>
            <div className="row"><strong>{phone.label || phone.type || "Phone"}</strong><span className="muted push">{phone.primary ? phone.type || "Primary" : phone.type || "Expected"}</span></div>
            {phone.dial ? <div className="row"><a className="mono" href={`tel:${phone.dial}`}>{phone.value || phone.dial}</a><a className="btn small push" href={consoleUrl(lead, phone.dial, true)}>Call</a><a className="btn small" href={consoleUrl(lead, phone.dial)}>Console</a></div> : <span className="muted">Not provided</span>}
          </div>)}
        </div> : null}
        {lead ? <div className="list"><span className="eyebrow">Attempt history</span>
          {loading ? <p className="empty">Loading attempt history.</p> : lead.history?.length ? [...lead.history].reverse().map((item, index) => <article className="card" key={index}>
            <strong>Attempt {item.attemptNumber} · {item.outcomeLabel || item.outcome || "-"}</strong>
            <span className="muted">{dateTime(item.createdAt)} · {duration(item.durationSec)}</span>
            <p>{item.notes || "No notes."}</p>
            {item.callbackAt || item.meetingAt ? <span className="muted">{[item.callbackAt && `Callback: ${callbackTime(item.callbackAt, item.callbackTimezone)}`, item.meetingAt && `Meeting: ${dateTime(item.meetingAt)}`].filter(Boolean).join(" · ")}</span> : null}
            {item.recordingId ? <a className="btn small" href={`/api/recording-audio?recordingId=${encodeURIComponent(item.recordingId)}`} target="_blank" rel="noopener">Open recording</a> : null}
          </article>) : <p className="empty">No attempts logged for this lead yet.</p>}
        </div> : null}
        {lead ? <div className="list"><span className="eyebrow">Lead profile fields</span>
          {loading ? <p className="empty">Loading lead fields.</p> : <dl className="meta">{[...lead.profileFields || [], ...lead.rawFields || []].map((field, index) => <div key={index}><dt>{field.label}</dt><dd>{field.value || "-"}</dd></div>)}</dl>}
        </div> : null}
      </aside>
    </section>

    <Modal open={importing.open} onClose={() => setImporting({ ...importing, open: false })} title="Import list" sub="Add a CSV or Excel workbook. Each sheet in the file becomes its own lead list.">
      <section>
        <Field label="List name"><input placeholder="UK HVAC - London" autoComplete="off" value={importing.name} onChange={(event) => setImporting({ ...importing, name: event.target.value })} /></Field>
        <Field label="Spreadsheet (.xlsx, .xlsm or .csv, up to 30 MB)"><input type="file" accept=".xlsx,.xlsm,.csv" onChange={(event) => setImporting({ ...importing, file: event.target.files?.[0] || null, status: "" })} /></Field>
        <p className={error ? "error" : "muted"}>{error || importing.status || (importing.file ? `${importing.file.name} is ready to import.` : "Choose a file to import.")}</p>
        <div className="row"><button className="btn push" type="button" onClick={() => setImporting({ ...importing, open: false })}>Cancel</button><button className="btn primary" type="button" disabled={busy} onClick={importList}>{busy ? "Importing..." : "Import list"}</button></div>
      </section>
    </Modal>
  </div>
}
