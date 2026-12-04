import { D1PreparedStatement, Env, SessionUser, WorkflowRow } from "./types";
import { auditStatement, count, day, forbidden, jsonArray, jsonResponse, readJson, text } from "./util";
import { visibleSetterRows } from "./users";
import { accessibleLead, leadPayload, statusPayload } from "./leads";
import {
  accessibleCampaign,
  campaignLeadRows,
  campaignListPayload,
  campaignProgress,
  listCampaigns,
  visibleCampaignIds,
} from "./campaigns";
import { recordingRow } from "./recordings";
import { queueTranscriptionJob } from "./transcription";
import { consoleWorkbook, leadListsWorkbook } from "./exports";

export function logPayload(row: WorkflowRow) {
  return {
    id: text(row.id),
    createdAt: text(row.created_at),
    leadId: text(row.lead_id),
    sheetName: text(row.sheet_name),
    rowNumber: count(row.row_number),
    businessName: text(row.business_name),
    category: text(row.category),
    address: text(row.address),
    phone: text(row.phone),
    decisionMakerName: text(row.decision_maker_name),
    decisionMakerRole: text(row.decision_maker_role),
    decisionMakers: jsonArray(row.decision_makers_json),
    website: text(row.website),
    googleRating: text(row.google_rating),
    googleMapsUrl: text(row.google_maps_url),
    outcome: text(row.outcome),
    outcomeLabel: text(row.outcome_label) || text(row.outcome),
    notes: text(row.notes),
    callbackAt: text(row.callback_at),
    callbackTimezone: text(row.callback_timezone),
    meetingAt: text(row.meeting_at),
    durationSec: count(row.duration_sec),
    campaignId: text(row.campaign_id),
    setterUserId: text(row.setter_user_id),
    recordingId: text(row.recording_id),
    recordingFile: text(row.recording_id) ? "Recording" : "",
    qaStatus: text(row.qa_status),
    qaNotes: text(row.qa_notes),
  };
}

export async function listLogs(env: Env, user: SessionUser, limit = 500): Promise<WorkflowRow[]> {
  const sql = `SELECT l.*, r.qa_status, r.qa_notes, ro.id AS recording_id
               FROM call_logs l LEFT JOIN log_reviews r ON r.log_id = l.id
               LEFT JOIN recording_objects ro ON ro.log_id = l.id AND ro.upload_status = 'uploaded'`;
  const result = user.role === "owner"
    ? await env.DB.prepare(`${sql} ORDER BY l.created_at DESC LIMIT ?`).bind(limit).all<WorkflowRow>()
    : user.role === "setter"
      ? await env.DB.prepare(`${sql} WHERE l.setter_user_id = ? ORDER BY l.created_at DESC LIMIT ?`).bind(user.id, limit).all<WorkflowRow>()
      : await (async () => {
        const campaignIds = await visibleCampaignIds(env, user);
        return campaignIds.length
          ? env.DB.prepare(`${sql} WHERE l.campaign_id IN (${campaignIds.map(() => "?").join(",")}) ORDER BY l.created_at DESC LIMIT ?`)
            .bind(...campaignIds, limit).all<WorkflowRow>()
          : { results: [] };
      })();
  return result.results || [];
}

export async function leadStatePayload(env: Env, user: SessionUser): Promise<Record<string, unknown>> {
  const result = user.role === "owner"
    ? await env.DB.prepare("SELECT * FROM lead_status ORDER BY updated_at DESC LIMIT 1000").all<WorkflowRow>()
    : user.role === "setter"
      ? await env.DB.prepare(
        `SELECT ls.* FROM campaigns c JOIN campaign_leads cl ON cl.campaign_id = c.id
         JOIN lead_status ls ON ls.lead_id = cl.lead_id WHERE c.assigned_user_id = ? ORDER BY ls.updated_at DESC LIMIT 1000`,
      ).bind(user.id).all<WorkflowRow>()
      : await (async () => {
        const campaignIds = await visibleCampaignIds(env, user);
        return campaignIds.length
          ? env.DB.prepare(
            `SELECT ls.* FROM campaign_leads cl JOIN lead_status ls ON ls.lead_id = cl.lead_id
             WHERE cl.campaign_id IN (${campaignIds.map(() => "?").join(",")}) ORDER BY ls.updated_at DESC LIMIT 1000`,
          ).bind(...campaignIds).all<WorkflowRow>()
          : { results: [] };
      })();
  return Object.fromEntries((result.results || []).map((row) => [text(row.lead_id), statusPayload(row)]));
}

export async function logsPayload(env: Env, user: SessionUser) {
  const logs = (await listLogs(env, user)).map(logPayload);
  // Lead state now comes with each campaign's leads (/api/campaign-leads), without the old 1,000-row cap.
  return { logs, leadAnnotations: {}, outcomes: {} };
}

function outcomeStats(outcome: string) {
  const key = outcome.toLowerCase();
  const response = !new Set(["", "skipped", "no_answer", "voicemail", "busy", "wrong_number"]).has(key) ? 1 : 0;
  return {
    response,
    dm: new Set(["decision_maker", "pitched", "resonated", "booked", "meeting_booked"]).has(key) ? 1 : 0,
    pitched: new Set(["pitched", "resonated", "booked", "meeting_booked"]).has(key) ? 1 : 0,
    resonated: new Set(["resonated", "booked", "meeting_booked"]).has(key) ? 1 : 0,
    booked: new Set(["booked", "meeting_booked"]).has(key) ? 1 : 0,
    callback: key === "callback" ? 1 : 0,
  };
}

function isTerminal(outcome: string): number {
  return new Set(["booked", "meeting_booked", "dnc", "not_interested", "wrong_number", "closed"]).has(outcome.toLowerCase()) ? 1 : 0;
}

export async function handleLogCreate(request: Request, env: Env, user: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const requestedCampaignId = text(payload?.campaignId, 100);
  const leadId = text(payload?.leadId, 100);
  const outcome = text(payload?.outcome, 80).toLowerCase();
  if (!payload || !leadId || !outcome) return jsonResponse({ error: "leadId and outcome are required.", code: "invalid_request" }, 400);
  const lead = await accessibleLead(env, user, leadId, requestedCampaignId);
  if (!lead) return forbidden();
  // Without a campaignId (Leads page bulk DNC) the log goes to the lead's visible campaign,
  // or to no campaign for a lead that is only in the imported pool.
  const campaignId = requestedCampaignId || text(lead.campaign_id);
  const recordingId = text(payload.recordingId, 100);
  const recording = recordingId ? await recordingRow(env, user, recordingId) : null;
  if (recordingId && (!recording || text(recording.campaign_id) !== campaignId || text(recording.upload_lead_id) !== leadId || text(recording.log_id))) {
    return forbidden();
  }
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const transcriptionJobId = recording ? crypto.randomUUID() : "";
  const duration = Math.max(0, Math.min(86_400, count(payload.durationSec)));
  const stats = outcomeStats(outcome);
  const previous = await env.DB.prepare("SELECT attempts FROM lead_status WHERE lead_id = ?").bind(leadId).first<WorkflowRow>();
  const attempts = count(previous?.attempts) + (outcome === "skipped" ? 0 : 1);
  const statement: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO call_logs (id, created_at, lead_id, sheet_name, row_number, business_name, phone, decision_maker_name,
       decision_maker_role, decision_makers_json, outcome, outcome_label, notes, callback_at, callback_timezone, meeting_at,
       duration_sec, campaign_id, metadata_json, setter_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?)`,
    ).bind(id, now, leadId, text(lead.sheet_name), count(lead.row_number), text(lead.business_name), text(lead.phone),
      text(lead.decision_maker_name), text(lead.decision_maker_role), text(lead.decision_makers_json) || "[]", outcome,
      outcome, text(payload.notes), text(payload.callbackAt), text(payload.callbackTimezone), text(payload.meetingAt), duration, campaignId, user.id),
    env.DB.prepare(
      `INSERT INTO lead_status (lead_id, sheet_name, row_number, business_name, phone, decision_maker_name, decision_maker_role,
       decision_makers_json, attempts, last_outcome, last_outcome_label, last_called_at, callback_at, callback_timezone,
       meeting_at, notes, terminal, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(lead_id) DO UPDATE SET attempts=excluded.attempts, last_outcome=excluded.last_outcome,
       last_outcome_label=excluded.last_outcome_label, last_called_at=excluded.last_called_at, callback_at=excluded.callback_at,
       callback_timezone=excluded.callback_timezone, meeting_at=excluded.meeting_at, notes=excluded.notes,
       terminal=excluded.terminal, updated_at=excluded.updated_at`,
    ).bind(leadId, text(lead.sheet_name), count(lead.row_number), text(lead.business_name), text(lead.phone), text(lead.decision_maker_name),
      text(lead.decision_maker_role), text(lead.decision_makers_json) || "[]", attempts, outcome, outcome, now,
      text(payload.callbackAt), text(payload.callbackTimezone), text(payload.meetingAt), text(payload.notes), isTerminal(outcome), now),
    env.DB.prepare(
      `INSERT INTO daily_kpi_aggregates (day, campaign_id, setter_user_id, outcome, call_count, duration_sec, response_count,
       dm_reached_count, pitched_count, resonated_count, booked_count, callback_count)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(day, campaign_id, setter_user_id, outcome) DO UPDATE SET call_count=call_count + 1,
       duration_sec=duration_sec + excluded.duration_sec, response_count=response_count + excluded.response_count,
       dm_reached_count=dm_reached_count + excluded.dm_reached_count, pitched_count=pitched_count + excluded.pitched_count,
       resonated_count=resonated_count + excluded.resonated_count, booked_count=booked_count + excluded.booked_count,
       callback_count=callback_count + excluded.callback_count`,
    ).bind(day(now), campaignId, user.id, outcome, duration, stats.response, stats.dm, stats.pitched, stats.resonated, stats.booked, stats.callback),
    auditStatement(env, user.id, "call_logged", "lead", leadId, { campaignId, outcome }),
  ];
  if (recording) {
    statement.push(
      env.DB.prepare(
        `UPDATE recording_objects SET log_id = ?,
         retention_reason = CASE WHEN retention_reason = 'manual_keep' THEN retention_reason ELSE 'awaiting_transcript' END,
         updated_at = ? WHERE id = ?`,
      ).bind(id, now, recordingId),
      env.DB.prepare("UPDATE recording_uploads SET log_id = ?, updated_at = ? WHERE id = ?")
        .bind(id, now, recordingId),
      env.DB.prepare(
        `INSERT INTO transcription_jobs (id, recording_key, log_id, lead_id, object_key, outcome, outcome_label, duration_sec,
         status, created_at, updated_at, setter_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?)`,
      ).bind(transcriptionJobId, recordingId, id, leadId, text(recording.object_key), outcome, outcome, duration, now, now, user.id),
      auditStatement(env, user.id, "recording_attached", "recording", recordingId, { logId: id }),
    );
  }
  await env.DB.batch(statement);
  const status = await env.DB.prepare("SELECT * FROM lead_status WHERE lead_id = ?").bind(leadId).first<WorkflowRow>();
  const log = await env.DB.prepare("SELECT * FROM call_logs WHERE id = ?").bind(id).first<WorkflowRow>();
  const campaign = await accessibleCampaign(env, user, campaignId);
  const progress = campaign ? await campaignProgress(env, campaign) : {};
  const queued = transcriptionJobId ? await queueTranscriptionJob(env, transcriptionJobId) : true;
  const linkedLog = recording ? { ...(log as WorkflowRow), recording_id: recordingId } : log as WorkflowRow;
  return jsonResponse({ ok: queued, log: logPayload(linkedLog), lead: { ...leadPayload(lead), ...statusPayload(status) },
    // Only the changed lead's state; clients refetch /api/logs for the full list.
    state: { leadState: { [leadId]: statusPayload(status) } },
    campaignProgress: progress, kpiDelta: { calls: 1, ...stats }, nextWork: null,
    transcription: transcriptionJobId ? { id: transcriptionJobId, status: queued ? "queued" : "deferred" } : null });
}

export async function handleLogReview(request: Request, env: Env, actor: SessionUser): Promise<Response> {
  const payload = await readJson(request);
  const logId = text(payload?.logId, 100);
  const log = logId && await env.DB.prepare("SELECT id, campaign_id FROM call_logs WHERE id = ?").bind(logId).first<WorkflowRow>();
  if (!payload || !log || !(await accessibleCampaign(env, actor, text(log.campaign_id)))) return jsonResponse({ error: "Log was not found.", code: "not_found" }, 404);
  const review = { qaStatus: text(payload.qaStatus, 80), qaNotes: text(payload.qaNotes) };
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO log_reviews (log_id, qa_status, qa_notes, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(log_id) DO UPDATE SET qa_status=excluded.qa_status, qa_notes=excluded.qa_notes, updated_at=excluded.updated_at`,
    ).bind(logId, review.qaStatus, review.qaNotes, now),
    auditStatement(env, actor.id, "log_reviewed", "call_log", logId, { qaStatus: review.qaStatus }),
  ]);
  return jsonResponse({ ok: true, review });
}

export async function kpiOptions(env: Env, user: SessionUser): Promise<Response> {
  const campaigns = await campaignListPayload(env, user);
  const setters = user.role === "setter" ? [] : await visibleSetterRows(env, user, true);
  const campaignIds = user.role === "owner" || user.role === "setter" ? [] : await visibleCampaignIds(env, user);
  const sheets = user.role === "setter"
    ? (await env.DB.prepare(
      `SELECT DISTINCT cl.sheet_name AS name FROM campaigns c JOIN campaign_leads cl ON cl.campaign_id = c.id
       WHERE c.assigned_user_id = ? AND cl.sheet_name <> '' ORDER BY cl.sheet_name LIMIT 200`,
    ).bind(user.id).all<WorkflowRow>()).results || []
    : user.role === "owner"
      ? (await env.DB.prepare("SELECT DISTINCT sheet_name AS name FROM campaign_leads WHERE sheet_name <> '' ORDER BY sheet_name LIMIT 200").all<WorkflowRow>()).results || []
      : campaignIds.length
        ? (await env.DB.prepare(`SELECT DISTINCT sheet_name AS name FROM campaign_leads WHERE campaign_id IN (${campaignIds.map(() => "?").join(",")}) AND sheet_name <> '' ORDER BY sheet_name LIMIT 200`)
          .bind(...campaignIds).all<WorkflowRow>()).results || []
        : [];
  return jsonResponse({
    campaigns: campaigns.campaigns.map((item) => ({ id: item.id, name: item.name, selectedCount: item.selectedCount })),
    setters: setters.map((row) => ({ id: text(row.id), name: text(row.display_name) })),
    sheets: sheets.map((row) => text(row.name)), categories: [], phoneTypes: [],
  });
}

function kpiRange(url: URL) {
  const today = day();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("from") || "") ? url.searchParams.get("from") as string : today;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("to") || "") ? url.searchParams.get("to") as string : today;
  return from <= to ? { from, to } : { from: to, to: from };
}

interface KpiSummary {
  totalCalls: number;
  responses: number;
  dmReached: number;
  pitched: number;
  resonated: number;
  booked: number;
  callbacks: number;
  durationSec: number;
}

function aggregateSummary(rows: WorkflowRow[]): KpiSummary {
  return rows.reduce<KpiSummary>((summary, row) => {
    summary.totalCalls += count(row.calls); summary.responses += count(row.responses); summary.dmReached += count(row.dm);
    summary.pitched += count(row.pitched); summary.resonated += count(row.resonated); summary.booked += count(row.booked);
    summary.callbacks += count(row.callbacks); summary.durationSec += count(row.duration);
    return summary;
  }, { totalCalls: 0, responses: 0, dmReached: 0, pitched: 0, resonated: 0, booked: 0, callbacks: 0, durationSec: 0 });
}

function percentage(numerator: number, denominator: number): number {
  return denominator ? Math.round((numerator / denominator) * 1000) / 10 : 0;
}

export async function kpis(env: Env, user: SessionUser, url: URL): Promise<Response> {
  return jsonResponse(await kpiPayload(env, user, url));
}

/** KPI numbers for a period; also used by the Excel export. */
export async function kpiPayload(env: Env, user: SessionUser, url: URL) {
  const range = kpiRange(url);
  const values: unknown[] = [range.from, range.to];
  const clauses = ["day >= ?", "day <= ?"];
  const campaignId = text(url.searchParams.get("campaignId"), 100);
  const requestedSetter = text(url.searchParams.get("setterUserId"), 100);
  if (campaignId) { clauses.push("campaign_id = ?"); values.push(campaignId); }
  if (user.role === "setter") { clauses.push("setter_user_id = ?"); values.push(user.id); }
  else if (user.role !== "owner") {
    const campaignIds = await visibleCampaignIds(env, user);
    if (!campaignIds.length || (campaignId && !campaignIds.includes(campaignId))) clauses.push("1 = 0");
    else {
      clauses.push(`campaign_id IN (${campaignIds.map(() => "?").join(",")})`);
      values.push(...campaignIds);
    }
  }
  if (user.role !== "setter" && requestedSetter) { clauses.push("setter_user_id = ?"); values.push(requestedSetter); }
  const where = clauses.join(" AND ");
  const base = `SELECT day, campaign_id, setter_user_id, outcome, SUM(call_count) AS calls, SUM(duration_sec) AS duration,
    SUM(response_count) AS responses, SUM(dm_reached_count) AS dm, SUM(pitched_count) AS pitched,
    SUM(resonated_count) AS resonated, SUM(booked_count) AS booked, SUM(callback_count) AS callbacks
    FROM daily_kpi_aggregates WHERE ${where}`;
  const rows = (await env.DB.prepare(`${base} GROUP BY day, campaign_id, setter_user_id, outcome ORDER BY day`).bind(...values).all<WorkflowRow>()).results || [];
  const summary = aggregateSummary(rows);
  const byDay = new Map<string, WorkflowRow[]>();
  for (const row of rows) byDay.set(text(row.day), [...(byDay.get(text(row.day)) || []), row]);
  const trend = [...byDay].map(([label, items]) => {
    const totals = aggregateSummary(items);
    return { label, calls: totals.totalCalls, responseRate: percentage(totals.responses, totals.totalCalls),
      pitchRate: percentage(totals.pitched, totals.totalCalls), bookingRateFromPitched: percentage(totals.booked, totals.pitched) };
  });
  const grouped = (key: "campaign_id" | "setter_user_id") => {
    const map = new Map<string, WorkflowRow[]>();
    for (const row of rows) map.set(text(row[key]), [...(map.get(text(row[key])) || []), row]);
    return [...map].map(([id, items]) => {
      const totals = aggregateSummary(items);
      return { id, name: id, calls: totals.totalCalls, dmReached: totals.dmReached, pitched: totals.pitched, booked: totals.booked,
        responseRate: percentage(totals.responses, totals.totalCalls), resonated: totals.resonated };
    });
  };
  const outcomes = new Map<string, number>();
  for (const row of rows) outcomes.set(text(row.outcome), (outcomes.get(text(row.outcome)) || 0) + count(row.calls));
  const outcomeRows = [...outcomes].map(([name, calls]) => ({ name, label: name, count: calls, rate: percentage(calls, summary.totalCalls) }));
  const qualityRows = user.role === "setter" ? [] : await listLogs(env, user, 50);
  const quality = { qaQueue: qualityRows.filter((row) => !text(row.qa_status)).map((row) => ({ businessName: text(row.business_name), campaignName: text(row.campaign_id),
    setterName: text(row.setter_user_id), transcriptStatus: "not_started", outcomeLabel: text(row.outcome_label) || text(row.outcome) })) };
  return {
    filters: range,
    summary,
    cards: [
      { key: "calls", label: "Calls", value: summary.totalCalls, helper: "Logged calls" },
      { key: "responseRate", label: "Response rate", value: percentage(summary.responses, summary.totalCalls), suffix: "%", helper: "Reached response" },
      { key: "booked", label: "Booked", value: summary.booked, helper: "Meetings booked" },
    ],
    trend,
    funnel: [["totalCalls", "Calls"], ["responses", "Responses"], ["dmReached", "DM reached"], ["pitched", "Pitched"], ["resonated", "Resonated"], ["booked", "Booked"]]
      .map(([key, label], index, all) => ({ key, label, value: summary[key as keyof typeof summary], fromCalls: percentage(summary[key as keyof typeof summary], summary.totalCalls),
        fromPrevious: percentage(summary[key as keyof typeof summary], index ? summary[all[index - 1][0] as keyof typeof summary] : summary.totalCalls) })),
    groups: [],
    breakdowns: { setters: grouped("setter_user_id"), campaigns: grouped("campaign_id"), days: trend.map((row) => ({ ...row, name: row.label, dmReached: 0, pitched: 0, booked: 0 })), sheets: [], categories: [], outcomes: outcomeRows },
    quality,
  };
}

function csvCell(value: unknown): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function csvResponse(filename: string, columns: string[], rows: unknown[][]): Response {
  const body = [columns, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  return new Response(body, { headers: {
    "Cache-Control": "no-store", "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`,
    "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "X-VoiceCake-Worker": "1",
  } });
}

export async function exports(env: Env, user: SessionUser, url: URL): Promise<Response> {
  const path = url.pathname;
  // Real Excel workbooks (see exports.ts). CSV and JSON downloads below are unchanged.
  if (path === "/api/export/updated.xlsx") return leadListsWorkbook(env);
  if (path === "/api/export/console" && url.searchParams.get("format") === "xlsx") return consoleWorkbook(env, user, url);
  if (path === "/api/export/leads.csv") {
    const campaigns = await listCampaigns(env, user);
    const rows = await Promise.all(campaigns.map((campaign) => campaignLeadRows(env, text(campaign.id))));
    return csvResponse("voicecake-leads.csv", ["campaign_id", "lead_id", "business_name", "phone", "attempts", "last_outcome"],
      rows.flat().map((row) => [row.campaign_id, row.lead_id, row.business_name, row.phone, row.attempts, row.last_outcome]));
  }
  const logs = (await listLogs(env, user, 10_000)).map(logPayload);
  return csvResponse("voicecake-logs.csv",
    ["id", "created_at", "campaign_id", "lead_id", "setter_user_id", "outcome", "duration_sec", "qa_status", "notes"],
    logs.map((log) => [log.id, log.createdAt, log.campaignId, log.leadId, log.setterUserId, log.outcome, log.durationSec, log.qaStatus, log.notes]));
}
