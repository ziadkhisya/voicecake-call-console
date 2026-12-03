import { Env, SessionUser, WorkflowRow } from "./types";
import {
  audit,
  auditStatement,
  count,
  day,
  forbidden,
  jsonArray,
  jsonObject,
  jsonResponse,
  nullableNumber,
  readJson,
  stringList,
  text,
} from "./util";
import { managerIdsForActor, visibleSetterRows } from "./users";
import { CALLBACK_OUTCOMES, POOL_EXTRA_COLUMNS, leadPayload, statusPayload } from "./leads";

function campaignPayload(row: WorkflowRow, progress: Record<string, number>) {
  return {
    id: text(row.id),
    name: text(row.name),
    status: text(row.status),
    startDate: text(row.start_date),
    endDate: text(row.end_date),
    dailyTarget: count(row.daily_target),
    totalTarget: count(row.total_target),
    filters: jsonObject(row.filters_json),
    selectedCount: count(row.selected_count),
    assignedUserId: text(row.assigned_user_id),
    managerUserId: text(row.manager_user_id),
    progress,
  };
}

export async function campaignProgress(env: Env, row: WorkflowRow): Promise<Record<string, number>> {
  const campaignId = text(row.id);
  const aggregate = await env.DB.prepare(
    `SELECT COALESCE(SUM(call_count), 0) AS total_calls,
            COALESCE(SUM(response_count), 0) AS responses,
            COALESCE(SUM(booked_count), 0) AS booked,
            COALESCE(SUM(callback_count), 0) AS callbacks,
            COALESCE(SUM(CASE WHEN day = ? THEN call_count ELSE 0 END), 0) AS today_calls
     FROM daily_kpi_aggregates WHERE campaign_id = ?`,
  ).bind(day(), campaignId).first<WorkflowRow>();
  const unique = await env.DB.prepare("SELECT COUNT(DISTINCT lead_id) AS count FROM call_logs WHERE campaign_id = ?")
    .bind(campaignId).first<WorkflowRow>();
  const total = count(aggregate?.total_calls);
  const dailyTarget = count(row.daily_target);
  const selected = count(row.selected_count);
  return {
    totalCalls: total,
    uniqueCalled: count(unique?.count),
    todayCalls: count(aggregate?.today_calls),
    dailyTarget,
    todayRemaining: Math.max(0, dailyTarget - count(aggregate?.today_calls)),
    remainingLeads: Math.max(0, selected - count(unique?.count)),
    responses: count(aggregate?.responses),
    booked: count(aggregate?.booked),
    callbacks: count(aggregate?.callbacks),
    callbacksCompleted: 0,
  };
}

export async function accessibleCampaign(env: Env, user: SessionUser, campaignId: string): Promise<WorkflowRow | null> {
  if (!campaignId) return null;
  if (user.role === "owner") return env.DB.prepare("SELECT * FROM campaigns WHERE id = ?").bind(campaignId).first<WorkflowRow>();
  if (user.role === "setter") {
    return env.DB.prepare("SELECT * FROM campaigns WHERE id = ? AND assigned_user_id = ?")
      .bind(campaignId, user.id).first<WorkflowRow>();
  }
  const managerIds = await managerIdsForActor(env, user);
  if (!managerIds.length) return null;
  return env.DB.prepare(`SELECT * FROM campaigns WHERE id = ? AND manager_user_id IN (${managerIds.map(() => "?").join(",")})`)
    .bind(campaignId, ...managerIds).first<WorkflowRow>();
}

export async function visibleCampaignIds(env: Env, user: SessionUser): Promise<string[]> {
  const rows = await listCampaigns(env, user);
  return rows.map((row) => text(row.id, 100)).filter(Boolean);
}

export async function listCampaigns(env: Env, user: SessionUser): Promise<WorkflowRow[]> {
  const result = user.role === "owner"
    ? await env.DB.prepare("SELECT * FROM campaigns ORDER BY start_date DESC, name COLLATE NOCASE").all<WorkflowRow>()
    : user.role === "setter"
      ? await env.DB.prepare("SELECT * FROM campaigns WHERE assigned_user_id = ? ORDER BY start_date DESC, name COLLATE NOCASE")
        .bind(user.id).all<WorkflowRow>()
      : await (async () => {
        const managerIds = await managerIdsForActor(env, user);
        return managerIds.length
          ? env.DB.prepare(`SELECT * FROM campaigns WHERE manager_user_id IN (${managerIds.map(() => "?").join(",")}) ORDER BY start_date DESC, name COLLATE NOCASE`)
            .bind(...managerIds).all<WorkflowRow>()
          : { results: [] };
      })();
  return result.results || [];
}

export async function campaignListPayload(env: Env, user: SessionUser) {
  const rows = await listCampaigns(env, user);
  const campaigns = await Promise.all(rows.map(async (row) => campaignPayload(row, await campaignProgress(env, row))));
  return { campaigns, activeCampaignId: campaigns.find((item) => item.status === "active")?.id || "" };
}

export async function campaignLeadRows(env: Env, campaignId: string): Promise<WorkflowRow[]> {
  const result = await env.DB.prepare(
    `SELECT cl.*, ls.lead_id AS status_lead_id, ls.attempts, ls.last_outcome, ls.last_outcome_label, ls.last_called_at, ls.callback_at,
            ls.callback_timezone, ls.meeting_at, ls.notes, ls.terminal, la.tags_json, la.priority,
            la.next_action, la.next_action_at, la.notes AS annotation_notes, ${POOL_EXTRA_COLUMNS}
     FROM campaign_leads cl
     LEFT JOIN leads l ON l.lead_id = cl.lead_id
     LEFT JOIN lead_status ls ON ls.lead_id = cl.lead_id
     LEFT JOIN lead_annotations la ON la.lead_id = cl.lead_id
     WHERE cl.campaign_id = ? ORDER BY cl.position, cl.lead_id`,
  ).bind(campaignId).all<WorkflowRow>();
  return result.results || [];
}

export async function campaignDetail(env: Env, user: SessionUser, campaignId: string): Promise<Response> {
  const campaign = await accessibleCampaign(env, user, campaignId);
  if (!campaign) return user.role === "setter" ? forbidden() : jsonResponse({ error: "Campaign was not found.", code: "not_found" }, 404);
  const detail = campaignPayload(campaign, await campaignProgress(env, campaign));
  const rows = await campaignLeadRows(env, campaignId);
  const duplicates = await duplicateLeadIds(env, user, rows);
  const leads = rows.map((row) => {
    const lead = leadPayload(row);
    return duplicates.has(lead.id) ? { ...lead, duplicate: true } : lead;
  });
  // Saved call state for every lead in this campaign that has one (no cap).
  const leadState = Object.fromEntries(rows.filter((row) => row.status_lead_id).map((row) => [text(row.lead_id), statusPayload(row)]));
  return jsonResponse({ campaign: detail, leads, state: { leadState } });
}

/** Same normalisation as the Console's cleanPhone / normalizedBusiness. */
function cleanPhone(value: unknown): string {
  const raw = String(value ?? "").trim();
  const digits = raw.replace(/\D/g, "");
  return digits ? `${raw.startsWith("+") ? "+" : ""}${digits}` : "";
}

function normalizedBusiness(value: unknown): string {
  return String(value ?? "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Leads whose phone or business name was already called as a different lead, across the
 * whole call history this user can see (not just the newest 500 logs).
 */
async function duplicateLeadIds(env: Env, user: SessionUser, rows: WorkflowRow[]): Promise<Set<string>> {
  if (!rows.length) return new Set();
  const sql = "SELECT DISTINCT lead_id, phone, business_name FROM call_logs WHERE outcome <> 'skipped'";
  const result = user.role === "owner"
    ? await env.DB.prepare(sql).all<WorkflowRow>()
    : user.role === "setter"
      ? await env.DB.prepare(`${sql} AND setter_user_id = ?`).bind(user.id).all<WorkflowRow>()
      : await (async () => {
        const campaignIds = await visibleCampaignIds(env, user);
        return campaignIds.length
          ? env.DB.prepare(`${sql} AND campaign_id IN (${campaignIds.map(() => "?").join(",")})`).bind(...campaignIds).all<WorkflowRow>()
          : { results: [] };
      })();
  const byPhone = new Map<string, Set<string>>();
  const byBusiness = new Map<string, Set<string>>();
  for (const log of result.results || []) {
    const phone = cleanPhone(log.phone);
    const business = normalizedBusiness(log.business_name);
    const leadId = text(log.lead_id);
    if (phone) byPhone.set(phone, (byPhone.get(phone) || new Set()).add(leadId));
    if (business) byBusiness.set(business, (byBusiness.get(business) || new Set()).add(leadId));
  }
  const calledByOthers = (ids: Set<string> | undefined, leadId: string) => Boolean(ids && (ids.size > 1 || !ids.has(leadId)));
  const duplicates = new Set<string>();
  for (const row of rows) {
    const leadId = text(row.lead_id);
    const phone = cleanPhone(text(row.phone_dial) || text(row.phone));
    if (calledByOthers(byPhone.get(phone), leadId) || calledByOthers(byBusiness.get(normalizedBusiness(row.business_name)), leadId)) duplicates.add(leadId);
  }
  return duplicates;
}

const MAX_CAMPAIGN_CANDIDATES = 20_000;

const MAX_CAMPAIGN_LEADS = 5_000;

type CampaignFilters = {
  sheets: string[]; categories: string[]; phoneTypes: string[]; leadTypes: string[];
  excludeClosed: boolean; minRating: number | null; minReviews: number | null; maxReviews: number | null;
};

function campaignFilters(value: unknown): CampaignFilters {
  const filters = jsonObject(value);
  return {
    sheets: stringList(filters.sheets, 40, 31),
    categories: stringList(filters.categories, 40, 200),
    phoneTypes: stringList(filters.phoneTypes, 10, 40),
    leadTypes: Array.isArray(filters.leadTypes) ? stringList(filters.leadTypes, 10, 20) : ["fresh", "callbacks", "retry"],
    excludeClosed: filters.excludeClosed !== false,
    minRating: nullableNumber(filters.minRating),
    minReviews: nullableNumber(filters.minReviews),
    maxReviews: nullableNumber(filters.maxReviews),
  };
}

function campaignDays(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 1;
  return Math.min(366, Math.round((end - start) / 86_400_000) + 1);
}

function campaignPlan(payload: Record<string, unknown>) {
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(text(payload.startDate, 20)) ? text(payload.startDate, 20) : day();
  const endDate = /^\d{4}-\d{2}-\d{2}$/.test(text(payload.endDate, 20)) ? text(payload.endDate, 20) : startDate;
  const days = campaignDays(startDate, endDate);
  const dailyTarget = Math.max(0, Math.trunc(count(payload.dailyTarget)));
  let totalTarget = Math.max(0, Math.trunc(count(payload.totalTarget)));
  if (!totalTarget) totalTarget = dailyTarget * days;
  return { name: text(payload.name, 120), startDate, endDate, days, dailyTarget, totalTarget, filters: campaignFilters(payload.filters) };
}

type Candidate = { id: string; sheetName: string; rowNumber: number; phone: string; phoneType: string; score: number; attempts: number };

/** Port of the desktop lead_matches_campaign_filters + campaign_sort_key. */
async function campaignCandidates(env: Env, filters: CampaignFilters): Promise<Candidate[]> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (filters.sheets.length) { where.push(`l.sheet_name IN (${filters.sheets.map(() => "?").join(",")})`); binds.push(...filters.sheets); }
  if (filters.categories.length) { where.push(`l.category IN (${filters.categories.map(() => "?").join(",")})`); binds.push(...filters.categories); }
  if (filters.minRating !== null) { where.push("COALESCE(l.rating_number, 0) >= ?"); binds.push(filters.minRating); }
  if (filters.minReviews !== null) { where.push("COALESCE(l.review_count, 0) >= ?"); binds.push(filters.minReviews); }
  if (filters.maxReviews !== null) { where.push("COALESCE(l.review_count, 0) <= ?"); binds.push(filters.maxReviews); }
  if (filters.excludeClosed) where.push("COALESCE(ls.terminal, 0) = 0");
  const rows = await env.DB.prepare(
    `SELECT l.lead_id, l.sheet_name, l.row_number, l.phone, l.phone_dial, l.phones_json,
            COALESCE(ls.attempts, 0) AS attempts, COALESCE(ls.last_outcome, '') AS last_outcome, COALESCE(ls.terminal, 0) AS terminal
     FROM leads l LEFT JOIN lead_status ls ON ls.lead_id = l.lead_id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY l.sheet_name, l.row_number LIMIT ${MAX_CAMPAIGN_CANDIDATES}`,
  ).bind(...binds).raw<[string, string, number, string, string, string, number, string, number]>();
  const phoneTypes = new Set(filters.phoneTypes);
  const leadTypes = new Set(filters.leadTypes);
  const candidates: Candidate[] = [];
  for (const [id, sheetName, rowNumber, phone, phoneDial, phonesJson, attempts, lastOutcome, terminal] of rows) {
    const isCallback = CALLBACK_OUTCOMES.has(lastOutcome) && !terminal;
    const isRetry = attempts > 0 && !terminal && !isCallback;
    if (leadTypes.size) {
      const matches = (leadTypes.has("fresh") && attempts === 0) || (leadTypes.has("callbacks") && isCallback)
        || (leadTypes.has("retry") && isRetry) || (leadTypes.has("attempted") && attempts > 0);
      if (!matches) continue;
    }
    let chosenPhone = phoneDial || phone;
    let chosenType = "";
    if (phonesJson && phonesJson !== "[]") {
      const phones = jsonArray(phonesJson) as { dial?: string; value?: string; type?: string }[];
      const match = phoneTypes.size ? phones.find((item) => phoneTypes.has(text(item.type))) : phones[0];
      if (phoneTypes.size && !match) continue;
      if (match) { chosenPhone = text(match.dial) || text(match.value); chosenType = text(match.type); }
    } else if (phoneTypes.size) continue;
    const score = isCallback ? 500 : isRetry ? 300 : attempts === 0 ? 220 : 0;
    candidates.push({ id, sheetName, rowNumber, phone: chosenPhone, phoneType: chosenType, score, attempts });
  }
  candidates.sort((a, b) => b.score - a.score || a.attempts - b.attempts || a.sheetName.localeCompare(b.sheetName) || a.rowNumber - b.rowNumber);
  return candidates;
}

async function poolRowsByIds(env: Env, ids: string[]): Promise<WorkflowRow[]> {
  if (!ids.length) return [];
  const rows = (await env.DB.prepare(
    `SELECT l.*, ls.attempts, ls.last_outcome, ls.last_outcome_label, ls.last_called_at, ls.callback_at, ls.terminal
     FROM json_each(?) j JOIN leads l ON l.lead_id = j.value LEFT JOIN lead_status ls ON ls.lead_id = l.lead_id ORDER BY j.key`,
  ).bind(JSON.stringify(ids)).all<WorkflowRow>()).results || [];
  return rows.map((row) => ({ ...row, raw_json: "[]" }));
}

export async function campaignOptions(env: Env, user: SessionUser): Promise<Response> {
  const rows = await env.DB.prepare(
    `SELECT sheet_name, COUNT(*) AS count FROM leads GROUP BY sheet_name ORDER BY sheet_name LIMIT 200`,
  ).all<WorkflowRow>();
  const categories = await env.DB.prepare(
    `SELECT category AS name, COUNT(*) AS count FROM leads WHERE category <> '' GROUP BY category ORDER BY count DESC, category LIMIT 200`,
  ).all<WorkflowRow>();
  const phoneTypes = await env.DB.prepare(
    `SELECT json_extract(p.value, '$.type') AS name, COUNT(DISTINCT l.lead_id) AS count
     FROM leads l, json_each(l.phones_json) p
     WHERE COALESCE(json_extract(p.value, '$.type'), '') <> '' GROUP BY name ORDER BY name LIMIT 100`,
  ).all<WorkflowRow>();
  const managerIds = await managerIdsForActor(env, user);
  const managers = managerIds.length
    ? await env.DB.prepare(`SELECT id, display_name FROM users WHERE id IN (${managerIds.map(() => "?").join(",")}) ORDER BY display_name COLLATE NOCASE`)
      .bind(...managerIds).all<WorkflowRow>()
    : { results: [] };
  return jsonResponse({
    sheets: (rows.results || []).map((row) => ({ name: text(row.sheet_name), count: count(row.count) })),
    categories: (categories.results || []).map((row) => ({ name: text(row.name), count: count(row.count) })),
    phoneTypes: (phoneTypes.results || []).map((row) => ({ name: text(row.name), count: count(row.count) })),
    leadTypes: [],
    managers: (managers.results || []).map((row) => ({ id: text(row.id, 100), displayName: text(row.display_name, 80) })),
  });
}

export async function campaignSetters(env: Env, user: SessionUser): Promise<Response> {
  const rows = await visibleSetterRows(env, user, true);
  return jsonResponse({ setters: rows.map((row) => ({ id: text(row.id), displayName: text(row.display_name), email: text(row.email) })) });
}

async function campaignManagerUserId(env: Env, actor: SessionUser, value: unknown): Promise<string | null> {
  if (actor.role === "manager") return actor.id;
  const managerId = text(value, 100);
  return managerId && (await managerIdsForActor(env, actor)).includes(managerId) ? managerId : null;
}

export async function handleCampaignAssignment(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const campaignId = text(payload?.campaignId, 100);
  const setterId = text(payload?.setterUserId, 100);
  const campaign = await accessibleCampaign(env, actor, campaignId);
  const setter = (await visibleSetterRows(env, actor, true)).find((row) => text(row.id) === setterId);
  if (!payload || !campaign || !setter || (actor.role !== "owner" && text(setter.supervisor_user_id) !== text(campaign.manager_user_id))) {
    return jsonResponse({ error: "Active setter and campaign are required.", code: "invalid_request" }, 400);
  }
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE campaigns SET assigned_user_id = ?, updated_at = ? WHERE id = ?").bind(setterId, now, campaignId),
    auditStatement(env, actor.id, "campaign_assigned", "campaign", campaignId, { setterUserId: setterId }),
  ]);
  const updated = await env.DB.prepare("SELECT * FROM campaigns WHERE id = ?").bind(campaignId).first<WorkflowRow>();
  return jsonResponse({ ok: true, campaign: campaignPayload(updated as WorkflowRow, await campaignProgress(env, updated as WorkflowRow)) });
}

export async function handleCampaignStatus(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const campaignId = text(payload?.id || payload?.campaignId, 100);
  const status = text(payload?.status, 32).toLowerCase();
  if (!payload || !campaignId || !new Set(["active", "paused", "completed", "archived"]).has(status)) {
    return jsonResponse({ error: "Valid campaign status is required.", code: "invalid_request" }, 400);
  }
  const existing = await accessibleCampaign(env, actor, campaignId);
  if (!existing) return jsonResponse({ error: "Campaign was not found.", code: "not_found" }, 404);
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE campaigns SET status = ?, updated_at = ? WHERE id = ?").bind(status, now, campaignId),
    auditStatement(env, actor.id, "campaign_status_changed", "campaign", campaignId, { status }),
  ]);
  const updated = await env.DB.prepare("SELECT * FROM campaigns WHERE id = ?").bind(campaignId).first<WorkflowRow>();
  return jsonResponse({ ok: true, campaign: campaignPayload(updated as WorkflowRow, await campaignProgress(env, updated as WorkflowRow)) });
}

export async function handleCampaignPreview(request: Request, env: Env): Promise<Response> {
  const payload = await readJson(request);
  if (!payload) return jsonResponse({ error: "Campaign payload is required.", code: "invalid_request" }, 400);
  const plan = campaignPlan(payload);
  const candidates = await campaignCandidates(env, plan.filters);
  const selected = plan.totalTarget ? candidates.slice(0, plan.totalTarget) : candidates;
  const sample = await poolRowsByIds(env, selected.slice(0, 10).map((item) => item.id));
  return jsonResponse({
    campaign: plan,
    availableCount: candidates.length,
    selectedCount: Math.min(selected.length, MAX_CAMPAIGN_LEADS),
    inLimit: !plan.totalTarget || candidates.length >= plan.totalTarget,
    shortfall: Math.max(0, plan.totalTarget - candidates.length),
    sample: sample.map(leadPayload),
  });
}

export async function handleCampaignCreate(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const name = text(payload?.name, 120);
  if (!payload || !name) return jsonResponse({ error: "Campaign name is required.", code: "invalid_request" }, 400);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const managerUserId = await campaignManagerUserId(env, actor, payload.managerUserId);
  if (!managerUserId) return jsonResponse({ error: "Choose a manager who is within your scope.", code: "invalid_request" }, 400);
  const plan = campaignPlan(payload);
  const candidates = await campaignCandidates(env, plan.filters);
  const selected = (plan.totalTarget ? candidates.slice(0, plan.totalTarget) : candidates).slice(0, MAX_CAMPAIGN_LEADS);
  const queue = selected.map((item, index) => ({ id: item.id, phone: item.phone, phoneType: item.phoneType, score: item.score, position: index + 1 }));
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO campaigns (id, name, status, start_date, end_date, daily_target, total_target, filters_json, selected_count, created_at, updated_at, manager_user_id)
       VALUES (?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, name, plan.startDate, plan.endDate, plan.dailyTarget, plan.totalTarget, JSON.stringify(plan.filters), selected.length, now, now, managerUserId),
    env.DB.prepare(
      `INSERT OR IGNORE INTO campaign_leads (campaign_id, lead_id, sheet_name, row_number, business_name, phone, decision_maker_name,
         decision_maker_role, decision_makers_json, phone_type, priority_score, position, created_at)
       SELECT ?1, l.lead_id, l.sheet_name, l.row_number, l.business_name, j.value ->> '$.phone', l.decision_maker_name,
         l.decision_maker_role, l.decision_makers_json, j.value ->> '$.phoneType', j.value ->> '$.score', j.value ->> '$.position', ?2
       FROM json_each(?3) j JOIN leads l ON l.lead_id = j.value ->> '$.id'`,
    ).bind(id, now, JSON.stringify(queue)),
  ]);
  await audit(env, actor.id, "campaign_created", "campaign", id);
  const campaign = await env.DB.prepare("SELECT * FROM campaigns WHERE id = ?").bind(id).first<WorkflowRow>();
  return jsonResponse({ ok: true, campaign: campaignPayload(campaign as WorkflowRow, await campaignProgress(env, campaign as WorkflowRow)) });
}
