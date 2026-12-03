import { Env, SessionUser, WorkflowRow } from "./types";
import { audit, count, forbidden, jsonArray, jsonObject, jsonResponse, nullableNumber, rawJsonResponse, readJson, text } from "./util";
import { accessibleCampaign, visibleCampaignIds } from "./campaigns";
import { leadStatePayload } from "./calls";

export function statusPayload(row: WorkflowRow | null) {
  if (!row) return {};
  return {
    attempts: count(row.attempts),
    lastOutcome: text(row.last_outcome),
    lastOutcomeLabel: text(row.last_outcome_label),
    lastCalledAt: text(row.last_called_at),
    callbackAt: text(row.callback_at),
    callbackTimezone: text(row.callback_timezone),
    meetingAt: text(row.meeting_at),
    notes: text(row.notes),
    terminal: Boolean(count(row.terminal)),
  };
}

/** Extra columns that only exist on the imported lead pool (`leads` table). */
function poolFieldsPayload(row: WorkflowRow) {
  if (!("category" in row) && !("phones_json" in row)) return {};
  return {
    category: text(row.category),
    address: text(row.address),
    city: text(row.city),
    region: text(row.region),
    country: text(row.country),
    website: text(row.website),
    googleRating: text(row.google_rating),
    ratingNumber: nullableNumber(row.rating_number),
    reviewCount: nullableNumber(row.review_count),
    googleMapsUrl: text(row.google_maps_url),
    note: text(row.note),
    hasImportedNote: Boolean(text(row.note)),
    phoneNumbers: jsonArray(row.phones_json),
    rawFields: jsonArray(row.raw_json),
  };
}

export function leadPayload(row: WorkflowRow) {
  const status = statusPayload(row);
  const annotation = {
    tags: jsonArray(row.tags_json),
    priority: text(row.priority),
    nextAction: text(row.next_action),
    nextActionAt: text(row.next_action_at),
    notes: text(row.annotation_notes),
  };
  return {
    id: text(row.lead_id),
    sheetName: text(row.sheet_name),
    rowNumber: count(row.row_number),
    businessName: text(row.business_name),
    phone: text(row.phone),
    phoneDial: text(row.phone_dial) || text(row.phone),
    decisionMakerName: text(row.decision_maker_name),
    decisionMakerRole: text(row.decision_maker_role),
    decisionMakers: jsonArray(row.decision_makers_json),
    phoneType: text(row.phone_type),
    priorityScore: count(row.priority_score),
    ...poolFieldsPayload(row),
    ...status,
    ...annotation,
  };
}

export async function accessibleLead(
  env: Env, user: SessionUser, leadId: string, campaignId = "",
): Promise<(WorkflowRow & { campaign_id: string }) | null> {
  if (!leadId) return null;
  if (campaignId) {
    if (!(await accessibleCampaign(env, user, campaignId))) return null;
    return env.DB.prepare("SELECT * FROM campaign_leads WHERE lead_id = ? AND campaign_id = ? LIMIT 1")
      .bind(leadId, campaignId).first<WorkflowRow & { campaign_id: string }>();
  }
  const campaignIds = await visibleCampaignIds(env, user);
  const inCampaign = campaignIds.length
    ? await env.DB.prepare(`SELECT * FROM campaign_leads WHERE lead_id = ? AND campaign_id IN (${campaignIds.map(() => "?").join(",")}) LIMIT 1`)
      .bind(leadId, ...campaignIds).first<WorkflowRow & { campaign_id: string }>()
    : null;
  if (inCampaign || user.role === "setter") return inCampaign;
  // Owners, directors and managers manage the whole imported lead pool.
  const pooled = await env.DB.prepare("SELECT * FROM leads WHERE lead_id = ?").bind(leadId).first<WorkflowRow>();
  return pooled ? { ...pooled, campaign_id: "" } : null;
}

export async function handleFollowup(request: Request, env: Env, user: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const leadId = text(payload?.leadId, 100);
  const lead = await accessibleLead(env, user, leadId, text(payload?.campaignId, 100));
  if (!payload || !lead) return forbidden();
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO lead_status (lead_id, sheet_name, row_number, business_name, phone, decision_maker_name, decision_maker_role,
     decision_makers_json, callback_at, callback_timezone, meeting_at, notes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(lead_id) DO UPDATE SET callback_at=excluded.callback_at, callback_timezone=excluded.callback_timezone,
     meeting_at=excluded.meeting_at, notes=CASE WHEN ? THEN excluded.notes ELSE lead_status.notes END, updated_at=excluded.updated_at`,
  ).bind(leadId, text(lead.sheet_name), count(lead.row_number), text(lead.business_name), text(lead.phone), text(lead.decision_maker_name),
    text(lead.decision_maker_role), text(lead.decision_makers_json) || "[]", text(payload.callbackAt), text(payload.callbackTimezone),
    text(payload.meetingAt), text(payload.notes), now, payload.updateNotes ? 1 : 0).run();
  const status = await env.DB.prepare("SELECT * FROM lead_status WHERE lead_id = ?").bind(leadId).first<WorkflowRow>();
  // Only the changed lead's state; clients refetch /api/logs for the full list.
  return jsonResponse({ ok: true, lead: { ...leadPayload(lead), ...statusPayload(status) }, state: { leadState: { [leadId]: statusPayload(status) } } });
}

// ---------------------------------------------------------------- lead pool
// Spreadsheets are parsed in the browser (frontend/src/lib/lead-import.ts) and
// arrive here as JSON batches. SQLite does the heavy lifting (json_each,
// json_object) so the Worker stays inside its per-request CPU budget.

const MAX_IMPORT_ROWS_PER_REQUEST = 250;

export const CALLBACK_OUTCOMES = new Set(["callback", "dm_reached_busy_callback", "gatekeeper_callback_time_given", "gatekeeper_email_given"]);

export const POOL_EXTRA_COLUMNS = `l.phone_dial, l.phones_json, l.category, l.address, l.city, l.region, l.country, l.website,
  l.google_rating, l.rating_number, l.review_count, l.google_maps_url, l.note`;

function cleanSheetTitle(value: unknown, fallback = "Imported Leads"): string {
  const title = String(value ?? "").replace(/[[\]:*?/\\]+/g, " ").replace(/\s+/g, " ").trim();
  return (title || fallback).slice(0, 31).trim();
}

function uniqueSheetTitle(value: string, used: Set<string>): string {
  const lowered = new Set([...used].map((name) => name.toLowerCase()));
  if (!lowered.has(value.toLowerCase())) return value;
  for (let index = 2; index < 1000; index += 1) {
    const suffix = ` ${index}`;
    const candidate = `${value.slice(0, 31 - suffix.length).trim()}${suffix}`;
    if (!lowered.has(candidate.toLowerCase())) return candidate;
  }
  return `${value.slice(0, 22)} ${crypto.randomUUID().slice(0, 8)}`;
}

function cleanList(value: unknown, maxItems: number, fields: Record<string, number>): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, maxItems).filter((item) => item && typeof item === "object").map((item) => {
    const source = item as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const [key, max] of Object.entries(fields)) {
      if (max === 0) result[key] = Boolean(source[key]);
      else result[key] = text(source[key], max);
    }
    return result;
  });
}

function cleanRawFields(value: unknown): Record<string, unknown>[] {
  const fields = cleanList(value, 80, { label: 120, value: 1000 });
  let budget = 12_000;
  return fields.filter((field) => {
    budget -= String(field.label).length + String(field.value).length + 30;
    return budget > 0;
  });
}

function importLeadRecord(sheetName: string, source: unknown): Record<string, unknown> | null {
  if (!source || typeof source !== "object") return null;
  const lead = source as Record<string, unknown>;
  const rowNumber = Math.trunc(count(lead.rowNumber));
  if (rowNumber < 1 || rowNumber > 2_000_000) return null;
  const rating = nullableNumber(lead.ratingNumber);
  const reviews = nullableNumber(lead.reviewCount);
  return {
    leadId: `${sheetName}::${rowNumber}`,
    rowNumber,
    businessName: text(lead.businessName, 300),
    phone: text(lead.phone, 80),
    phoneDial: text(lead.phoneDial, 40).replace(/[^\d+]/g, ""),
    phoneType: text(lead.phoneType, 40),
    phones: JSON.stringify(cleanList(lead.phones, 20, { label: 120, type: 40, value: 80, dial: 40, primary: 0 })),
    decisionMakerName: text(lead.decisionMakerName, 200),
    decisionMakerRole: text(lead.decisionMakerRole, 200),
    decisionMakers: JSON.stringify(cleanList(lead.decisionMakers, 10, { name: 200, role: 200 })),
    category: text(lead.category, 200),
    address: text(lead.address, 400),
    city: text(lead.city, 120),
    region: text(lead.region, 120),
    country: text(lead.country, 120),
    website: text(lead.website, 500),
    googleRating: text(lead.googleRating, 40),
    ratingNumber: rating,
    reviewCount: reviews === null ? null : Math.trunc(reviews),
    googleMapsUrl: text(lead.googleMapsUrl, 1000),
    note: text(lead.note, 4000),
    raw: JSON.stringify(cleanRawFields(lead.rawFields)),
  };
}

async function poolSheetNames(env: Env): Promise<Set<string>> {
  const result = await env.DB.prepare("SELECT DISTINCT sheet_name FROM leads").all<WorkflowRow>();
  return new Set((result.results || []).map((row) => text(row.sheet_name)));
}

export async function handleImportLeads(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const action = text(payload?.action, 20);
  if (!payload || !action) {
    return jsonResponse({ error: "This version imports spreadsheets in the browser. Reload the page and try again.", code: "invalid_request" }, 400);
  }
  if (action === "begin") {
    const sources = Array.isArray(payload.sheets) ? payload.sheets.slice(0, 50) : [];
    if (!sources.length) return jsonResponse({ error: "The spreadsheet has no lead lists to import.", code: "invalid_request" }, 400);
    const used = await poolSheetNames(env);
    const sheets = sources.map((source) => {
      const sourceName = text(jsonObject(source).sourceName, 200);
      const sheetName = uniqueSheetTitle(cleanSheetTitle(sourceName), used);
      used.add(sheetName);
      return { sourceName, sheetName };
    });
    return jsonResponse({ ok: true, sheets });
  }
  if (action === "rows") {
    const sheetName = cleanSheetTitle(payload.sheetName, "");
    const leads = Array.isArray(payload.leads) ? payload.leads : [];
    if (!sheetName || sheetName !== text(payload.sheetName, 31)) return jsonResponse({ error: "A valid lead list name is required.", code: "invalid_request" }, 400);
    if (leads.length > MAX_IMPORT_ROWS_PER_REQUEST) return jsonResponse({ error: "Too many rows in one upload batch.", code: "invalid_request" }, 400);
    const records = leads.map((lead) => importLeadRecord(sheetName, lead)).filter(Boolean);
    if (records.length) {
      await env.DB.prepare(
        `INSERT OR REPLACE INTO leads (lead_id, sheet_name, row_number, business_name, phone, phone_dial, phone_type, phones_json,
           decision_maker_name, decision_maker_role, decision_makers_json, category, address, city, region, country, website,
           google_rating, rating_number, review_count, google_maps_url, note, raw_json, created_at)
         SELECT j.value ->> '$.leadId', ?1, j.value ->> '$.rowNumber', j.value ->> '$.businessName', j.value ->> '$.phone',
           j.value ->> '$.phoneDial', j.value ->> '$.phoneType', j.value ->> '$.phones', j.value ->> '$.decisionMakerName',
           j.value ->> '$.decisionMakerRole', j.value ->> '$.decisionMakers', j.value ->> '$.category', j.value ->> '$.address',
           j.value ->> '$.city', j.value ->> '$.region', j.value ->> '$.country', j.value ->> '$.website', j.value ->> '$.googleRating',
           j.value ->> '$.ratingNumber', j.value ->> '$.reviewCount', j.value ->> '$.googleMapsUrl', j.value ->> '$.note',
           j.value ->> '$.raw', ?2
         FROM json_each(?3) j`,
      ).bind(sheetName, new Date().toISOString(), JSON.stringify(records)).run();
    }
    return jsonResponse({ ok: true, sheetName, received: leads.length, stored: records.length });
  }
  if (action === "finish") {
    const names = (Array.isArray(payload.importedSheets) ? payload.importedSheets : [])
      .map((item) => cleanSheetTitle(jsonObject(item).sheetName, "")).filter(Boolean).slice(0, 50);
    const counts = names.length
      ? (await env.DB.prepare(`SELECT sheet_name, COUNT(*) AS count FROM leads WHERE sheet_name IN (${names.map(() => "?").join(",")}) GROUP BY sheet_name`)
        .bind(...names).all<WorkflowRow>()).results || []
      : [];
    const importedSheets = names.map((sheetName) => ({
      sheetName, leadRows: count(counts.find((row) => text(row.sheet_name) === sheetName)?.count),
    }));
    await audit(env, actor.id, "leads_imported", "lead_list", names.join(", ").slice(0, 200), { fileName: text(payload.fileName, 200), importedSheets });
    return jsonResponse({ ok: true, importedSheets });
  }
  return jsonResponse({ error: "Unknown import step.", code: "invalid_request" }, 400);
}

export async function handleDeleteLeadList(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const sheetName = text(payload?.sheetName, 31);
  const existing = sheetName ? await env.DB.prepare("SELECT COUNT(*) AS count FROM leads WHERE sheet_name = ?").bind(sheetName).first<WorkflowRow>() : null;
  if (!existing || !count(existing.count)) return jsonResponse({ error: "Lead list was not found.", code: "not_found" }, 404);
  const ids = "SELECT lead_id FROM leads WHERE sheet_name = ?";
  // Call logs, recordings and their transcripts are kept: they are history, not the list.
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM lead_status WHERE lead_id IN (${ids})`).bind(sheetName),
    env.DB.prepare(`DELETE FROM lead_annotations WHERE lead_id IN (${ids})`).bind(sheetName),
    env.DB.prepare(`DELETE FROM campaign_leads WHERE lead_id IN (${ids})`).bind(sheetName),
    env.DB.prepare("DELETE FROM leads WHERE sheet_name = ?").bind(sheetName),
  ]);
  await audit(env, actor.id, "lead_list_deleted", "lead_list", sheetName, { leads: count(existing.count) });
  return jsonResponse({ ok: true, deletedSheet: sheetName, deletedLeads: count(existing.count) });
}

export async function poolLeadRow(env: Env, leadId: string): Promise<WorkflowRow | null> {
  return env.DB.prepare(
    `SELECT l.*, ls.attempts, ls.last_outcome, ls.last_outcome_label, ls.last_called_at, ls.callback_at, ls.callback_timezone,
            ls.meeting_at, ls.notes, ls.terminal, la.tags_json, la.priority, la.next_action, la.next_action_at, la.notes AS annotation_notes
     FROM leads l LEFT JOIN lead_status ls ON ls.lead_id = l.lead_id LEFT JOIN lead_annotations la ON la.lead_id = l.lead_id
     WHERE l.lead_id = ?`,
  ).bind(leadId).first<WorkflowRow>();
}

/**
 * Lead list payload for the Leads page and the console's sheet browser. SQLite
 * renders each lead as JSON so the Worker only joins strings.
 */
async function poolLeadsJson(env: Env, sheetName = ""): Promise<{ name: string; json: string[] }[]> {
  const result = await env.DB.prepare(
    `SELECT l.sheet_name, json_object(
       'id', l.lead_id, 'sheetName', l.sheet_name, 'rowNumber', l.row_number, 'businessName', l.business_name,
       'phone', l.phone, 'phoneDial', l.phone_dial, 'phoneType', l.phone_type, 'phoneNumbers', json(l.phones_json),
       'decisionMakerName', l.decision_maker_name, 'decisionMakerRole', l.decision_maker_role,
       'decisionMakers', json(l.decision_makers_json), 'category', l.category, 'address', l.address, 'city', l.city,
       'region', l.region, 'country', l.country, 'website', l.website, 'googleRating', l.google_rating,
       'ratingNumber', l.rating_number, 'reviewCount', l.review_count, 'googleMapsUrl', l.google_maps_url,
       'hasImportedNote', json(CASE WHEN l.note <> '' THEN 'true' ELSE 'false' END),
       'attempts', COALESCE(ls.attempts, 0), 'lastOutcome', COALESCE(ls.last_outcome, ''),
       'lastOutcomeLabel', COALESCE(ls.last_outcome_label, ''), 'lastCalledAt', COALESCE(ls.last_called_at, ''),
       'callbackAt', COALESCE(ls.callback_at, ''), 'callbackTimezone', COALESCE(ls.callback_timezone, ''),
       'meetingAt', COALESCE(ls.meeting_at, ''), 'terminal', json(CASE WHEN ls.terminal = 1 THEN 'true' ELSE 'false' END),
       'tags', json(COALESCE(NULLIF(la.tags_json, ''), '[]')),
       'callable', json(CASE WHEN l.phone_dial <> '' THEN 'true' ELSE 'false' END),
       'nextAction', json(${NEXT_ACTION_SQL})
     ) AS lead_json
     FROM leads l LEFT JOIN lead_status ls ON ls.lead_id = l.lead_id LEFT JOIN lead_annotations la ON la.lead_id = l.lead_id
     ${sheetName ? "WHERE l.sheet_name = ?" : ""}
     ORDER BY l.sheet_name, l.row_number`,
  ).bind(...(sheetName ? [sheetName] : [])).raw<[string, string]>();
  const sheets: { name: string; json: string[] }[] = [];
  for (const [name, json] of result) {
    if (sheets[sheets.length - 1]?.name !== name) sheets.push({ name, json: [] });
    sheets[sheets.length - 1].json.push(json);
  }
  return sheets;
}

// Port of the desktop computed_next_action (app.py) for pool leads.
const NEXT_ACTION_SQL = `CASE
  WHEN COALESCE(la.next_action, '') <> '' THEN json_object('key', la.next_action, 'label', la.next_action, 'tone', 'manual')
  WHEN COALESCE(ls.meeting_at, '') <> '' OR ls.last_outcome IN ('booked', 'demo_discovery_booked') THEN '{"key":"booked","label":"Booked","tone":"positive"}'
  WHEN ls.terminal = 1 THEN '{"key":"closed","label":"Closed","tone":"negative"}'
  WHEN COALESCE(ls.callback_at, '') <> '' OR ls.last_outcome IN ('callback', 'dm_reached_busy_callback', 'gatekeeper_callback_time_given', 'gatekeeper_email_given')
    THEN '{"key":"callback","label":"Callback","tone":"warm"}'
  WHEN l.phone_dial = '' THEN '{"key":"missing_phone","label":"Needs phone","tone":"negative"}'
  WHEN ls.last_outcome IN ('resonated_not_booked', 'interested', 'dm_reached_wants_email_info', 'dm_reached_internal_review')
    THEN '{"key":"send_proof","label":"Send proof","tone":"positive"}'
  WHEN ls.last_outcome = 'dm_reached_no_pitch' THEN '{"key":"dm_followup","label":"Reconnect with DM","tone":"warm"}'
  WHEN ls.last_outcome LIKE 'gatekeeper\\_%' ESCAPE '\\' THEN '{"key":"gatekeeper_retry","label":"Try around GK","tone":"warm"}'
  WHEN ls.last_outcome IN ('not_called', 'no_answer', 'voicemail', 'busy', 'hung_up_disconnected', 'connection_issue_call_failed')
    THEN '{"key":"retry","label":"Retry","tone":"neutral"}'
  WHEN COALESCE(ls.attempts, 0) <= 0 THEN '{"key":"call_now","label":"Call now","tone":"positive"}'
  ELSE '{"key":"review","label":"Review lead","tone":"neutral"}'
END`;

export async function handleLeadsList(env: Env, url: URL, dashboard: boolean): Promise<Response> {
  if (dashboard) {
    const sheets = await poolLeadsJson(env);
    const body = sheets.map((sheet) => `{"name":${JSON.stringify(sheet.name)},"leadCount":${sheet.json.length},"leads":[${sheet.json.join(",")}]}`);
    return rawJsonResponse(`{"sheets":[${body.join(",")}],"outcomes":{}}`);
  }
  const sheetName = text(url.searchParams.get("sheet"), 31);
  const sheets = sheetName ? await poolLeadsJson(env, sheetName) : [];
  return rawJsonResponse(`{"sheetName":${JSON.stringify(sheetName)},"leads":[${sheets.flatMap((sheet) => sheet.json).join(",")}],"state":{"leadState":{}}}`);
}

export async function handleAnnotation(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const leadId = text(payload?.leadId, 100);
  if (!payload || !leadId || !(await accessibleLead(env, actor, leadId, text(payload.campaignId, 100)))) return forbidden();
  const now = new Date().toISOString();
  const tags = Array.isArray(payload.tags) ? payload.tags.map((item) => text(item, 80)).filter(Boolean).slice(0, 30) : [];
  await env.DB.prepare(
    `INSERT INTO lead_annotations (lead_id, tags_json, priority, next_action, next_action_at, notes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(lead_id) DO UPDATE SET tags_json=excluded.tags_json, priority=excluded.priority, next_action=excluded.next_action,
     next_action_at=excluded.next_action_at, notes=excluded.notes, updated_at=excluded.updated_at`,
  ).bind(leadId, JSON.stringify(tags), text(payload.priority, 80), text(payload.nextAction, 120), text(payload.nextActionAt, 40), text(payload.notes), now).run();
  return jsonResponse({ ok: true, annotation: { leadId, tags, priority: text(payload.priority, 80), nextAction: text(payload.nextAction, 120), notes: text(payload.notes) } });
}

export async function handleLeadReset(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const leadId = text(payload?.leadId, 100);
  if (!payload || !leadId || !(await accessibleLead(env, actor, leadId, text(payload.campaignId, 100)))) return jsonResponse({ error: "Lead was not found.", code: "not_found" }, 404);
  await env.DB.prepare(
    `UPDATE lead_status SET attempts = 0, last_outcome = '', last_outcome_label = '', last_called_at = '', callback_at = '',
     callback_timezone = '', meeting_at = '', terminal = 0, updated_at = ? WHERE lead_id = ?`,
  ).bind(new Date().toISOString(), leadId).run();
  return jsonResponse({ ok: true, state: await leadStatePayload(env, actor) });
}
