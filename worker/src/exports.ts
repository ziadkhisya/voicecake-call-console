/**
 * Downloads modelled on the old desktop app (git tag desktop-final, app.py):
 * - Console export panel: the chosen data (logs, performance, transcriptions, call analysis pack,
 *   everything) for the chosen period, as Excel (one worksheet per table), CSV or JSON.
 * - "Export XLSX" (Leads and Logs pages): every imported lead list as its own worksheet with
 *   the original columns plus the latest call status.
 * - "Export CSV" (Leads page): the selected lead list, or all lists, in the same shape.
 */
import { CALLBACK_OUTCOMES, MEETING_OUTCOMES as BOOKED_OUTCOMES, OUTCOME_LABELS } from "../../shared/outcomes";
import { csvCell, kpiPayload, listLogs, logPayload } from "./calls";
import { Env, SessionUser, WorkflowRow } from "./types";
import { count, day, jsonArray, jsonResponse, text } from "./util";
import { XlsxCell, XlsxSheet, xlsxResponse } from "./xlsx";

type Row = Record<string, unknown>;

const EXPORT_LOG_FIELDS = [
  "createdAt", "leadId", "sheetName", "rowNumber", "businessName", "decisionMakerName", "decisionMakerRole", "category",
  "address", "phone", "website", "googleRating", "googleMapsUrl", "outcome", "outcomeLabel", "notes", "callbackAt",
  "callbackTimezone", "meetingAt", "durationSec", "recordingFile", "campaignId",
];

const ANALYSIS_PACK_FIELDS = [
  "selectedReason", "createdAt", "leadId", "logId", "sheetName", "rowNumber", "campaignId", "businessName", "decisionMakerName",
  "decisionMakerRole", "category", "address", "phone", "website", "googleRating", "googleMapsUrl", "outcome", "outcomeLabel",
  "notes", "callbackAt", "callbackTimezone", "meetingAt", "durationSec", "recordingFile", "transcriptStatus", "transcriptText",
  "transcriptPath", "transcriptJsonPath",
];

// Call analysis pack selection, from the desktop app's KPI outcome groups.
const RESONATED_OUTCOMES = new Set(["resonated_not_booked", "interested", "callback", "booked", "demo_discovery_booked"]);
const PITCHED_OUTCOMES = new Set([
  "dm_reached_wants_email_info", "dm_reached_internal_review", "dm_reached_already_has_solution", "dm_reached_already_has_good_ai",
  "dm_reached_not_interested", "dm_reached_ai_skeptical", "dm_reached_bad_fit", "not_interested_after_pitch", ...RESONATED_OUTCOMES, "not_interested",
]);
const DM_REACHED_OUTCOMES = new Set(["dm_reached_no_pitch", "dm_reached_busy_callback", "not_interested_before_pitch", ...PITCHED_OUTCOMES]);
const GATEKEEPER_CONVERSATION_OUTCOMES = new Set([
  "gatekeeper_took_message", "gatekeeper_requested_email", "gatekeeper_callback_time_given", "gatekeeper_email_given", "gatekeeper_message_taken",
]);
const MIN_GATEKEEPER_SECONDS = 60;
const EXPORT_TYPES = new Set(["logs", "performance", "transcriptions", "analysis_pack", "everything"]);
const MAX_EXPORT_LOGS = 10_000;

/** Preferred columns first (when present), then any other keys in first-seen order. */
function sheet(name: string, rows: Row[], preferred: string[] = []): XlsxSheet {
  const headers = preferred.filter((key) => rows.some((row) => key in row));
  for (const row of rows) for (const key of Object.keys(row)) if (!headers.includes(key)) headers.push(key);
  const cell = (value: unknown): XlsxCell =>
    value !== null && typeof value === "object" ? JSON.stringify(value) : value as XlsxCell;
  return { name, headers, rows: rows.map((row) => headers.map((key) => cell(row[key]))) };
}

function stamp(): string {
  return new Date().toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "-");
}

function addDays(isoDay: string, days: number): string {
  const date = new Date(`${isoDay}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Same periods as the desktop app; weeks start on Monday. */
function exportPeriod(url: URL): { from: string; to: string; label: string } {
  const today = day();
  const range = (url.searchParams.get("range") || "today").trim().toLowerCase();
  const isDay = (value: string | null) => /^\d{4}-\d{2}-\d{2}$/.test(value || "");
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  if (range === "all" || range === "all_time") return { from: "0000-01-01", to: "9999-12-31", label: "all-time" };
  if (range === "yesterday") { const value = addDays(today, -1); return { from: value, to: value, label: range }; }
  if (range === "this_week") return { from: monday, to: today, label: "this-week" };
  if (range === "last_week") return { from: addDays(monday, -7), to: addDays(monday, -1), label: "last-week" };
  if (range === "custom") {
    const from = isDay(url.searchParams.get("from")) ? url.searchParams.get("from") as string : today;
    const to = isDay(url.searchParams.get("to")) ? url.searchParams.get("to") as string : from;
    return from <= to ? { from, to, label: "custom" } : { from: to, to: from, label: "custom" };
  }
  return { from: today, to: today, label: "today" };
}

async function transcriptionRows(env: Env, logs: Row[]): Promise<Row[]> {
  const byId = new Map(logs.map((log) => [text(log.id), log]));
  const ids = [...byId.keys()].filter(Boolean);
  const jobs: WorkflowRow[] = [];
  for (let index = 0; index < ids.length; index += 90) {
    const chunk = ids.slice(index, index + 90);
    const result = await env.DB.prepare(`SELECT * FROM transcription_jobs WHERE log_id IN (${chunk.map(() => "?").join(",")})`)
      .bind(...chunk).all<WorkflowRow>();
    jobs.push(...(result.results || []));
  }
  jobs.sort((a, b) => text(a.created_at).localeCompare(text(b.created_at)));
  return jobs.map((job) => {
    const log = byId.get(text(job.log_id)) || {};
    return {
      createdAt: text(job.created_at) || text(log.createdAt), completedAt: text(job.completed_at), status: text(job.status),
      businessName: text(log.businessName), leadId: text(job.lead_id) || text(log.leadId), logId: text(job.log_id),
      sheetName: text(log.sheetName), outcome: text(job.outcome) || text(log.outcome), outcomeLabel: text(job.outcome_label) || text(log.outcomeLabel),
      recordingFile: text(log.recordingFile), provider: text(job.provider), model: text(job.model),
      durationSec: job.duration_sec === null || job.duration_sec === undefined ? "" : count(job.duration_sec),
      skipReason: text(job.skip_reason), error: text(job.error), transcriptText: text(job.transcript_text),
      transcriptPath: text(job.transcript_path), jsonPath: text(job.json_path), srtPath: text(job.srt_path), vttPath: text(job.vtt_path),
    };
  });
}

function analysisReason(log: Row): string {
  const outcome = text(log.outcome);
  const seconds = count(log.durationSec);
  if (BOOKED_OUTCOMES.has(outcome)) return "Booked meeting";
  if (RESONATED_OUTCOMES.has(outcome)) return "Resonated with pitch";
  if (PITCHED_OUTCOMES.has(outcome)) return "Decision maker pitched";
  if (DM_REACHED_OUTCOMES.has(outcome)) return "Decision maker reached";
  if (CALLBACK_OUTCOMES.has(outcome)) return "Follow-up or callback";
  if (GATEKEEPER_CONVERSATION_OUTCOMES.has(outcome) && seconds >= MIN_GATEKEEPER_SECONDS) return `Gatekeeper conversation ${seconds}s+`;
  return "";
}

function analysisPackRows(logs: Row[], transcriptions: Row[]): Row[] {
  const transcriptByLog = new Map(transcriptions.map((row) => [text(row.logId), row]));
  return logs.flatMap((log) => {
    const selectedReason = analysisReason(log);
    if (!selectedReason) return [];
    const transcript = transcriptByLog.get(text(log.id));
    const row: Row = { selectedReason, logId: log.id };
    for (const key of ANALYSIS_PACK_FIELDS) if (!(key in row) && key in log) row[key] = log[key];
    return [{ ...row, transcriptStatus: transcript ? transcript.status : "missing", transcriptText: transcript?.transcriptText || "",
      transcriptPath: transcript?.transcriptPath || "", transcriptJsonPath: transcript?.jsonPath || "" }];
  });
}

function safeName(value: string, fallback: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9+._ -]+/g, "").trim().replace(/\s+/g, "_").replace(/^[._\- ]+|[._\- ]+$/g, "");
  return cleaned.slice(0, 70) || fallback;
}

function download(body: string, filename: string, contentType: string): Response {
  return new Response(body, { headers: {
    "Cache-Control": "no-store", "Content-Type": contentType, "Content-Disposition": `attachment; filename="${filename}"`,
    "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "X-VoiceCake-Worker": "1",
  } });
}

/** CSV with a byte order mark so Excel reads accents correctly, like the desktop app's utf-8-sig files. */
function csvDownload(filename: string, headers: string[], rows: unknown[][]): Response {
  const lines = headers.length ? [headers, ...rows] : [["No data"]];
  return download(`﻿${lines.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`, filename, "text/csv; charset=utf-8");
}

type Performance = Awaited<ReturnType<typeof kpiPayload>>;

/** Performance as one flat table (desktop export_performance_csv_rows). */
function performanceRows(performance: Performance, period: { from: string; to: string }): Row[] {
  const range = `${period.from} to ${period.to}`;
  const rows: Row[] = Object.entries(performance.summary).map(([metric, value]) => ({ section: "summary", range, metric, value }));
  for (const card of performance.cards as Row[]) {
    rows.push({ section: "headline", range, metric: card.key ?? "", label: card.label ?? "", value: card.value ?? "", suffix: card.suffix ?? "",
      helper: card.helper ?? "", delta: (card.delta as Row | undefined)?.label ?? "" });
  }
  for (const item of performance.funnel) {
    rows.push({ section: "funnel", range, metric: item.key, label: item.label, value: item.value, fromPrevious: item.fromPrevious, fromCalls: item.fromCalls });
  }
  for (const group of performance.groups as { title?: string; items?: Row[] }[]) {
    for (const item of group.items || []) {
      rows.push({ section: "diagnostic", group: group.title ?? "", range, label: item.label ?? "", value: item.value ?? "", suffix: item.suffix ?? "", helper: item.helper ?? "" });
    }
  }
  for (const item of performance.trend) rows.push({ section: "trend", range, ...item });
  for (const [section, items] of Object.entries(performance.breakdowns)) for (const item of items as Row[]) rows.push({ section, range, ...item });
  return rows;
}

/**
 * GET /api/export/console?type=…&format=xlsx|csv|json&range=…[&from=…&to=…]
 * The Console export panel: the chosen data for the chosen period (desktop export_console_bundle).
 */
export async function consoleExport(env: Env, user: SessionUser, url: URL): Promise<Response> {
  const type = (url.searchParams.get("type") || "logs").trim().toLowerCase();
  const format = (url.searchParams.get("format") || "xlsx").trim().toLowerCase();
  if (!EXPORT_TYPES.has(type)) return jsonResponse({ error: "Unsupported export type.", code: "invalid_request" }, 400);
  if (!["xlsx", "csv", "json"].includes(format)) return jsonResponse({ error: "Unsupported export format.", code: "invalid_request" }, 400);
  if (format === "csv" && type === "everything") {
    return jsonResponse({ error: "CSV export is available for performance, logs, transcriptions, or call analysis packs.", code: "invalid_request" }, 400);
  }
  const period = exportPeriod(url);
  const wants = (...types: string[]) => types.includes(type) || type === "everything";
  const logs: Row[] = (await listLogs(env, user, MAX_EXPORT_LOGS)).map(logPayload)
    .filter((log) => { const date = text(log.createdAt).slice(0, 10); return date >= period.from && date <= period.to; })
    .reverse(); // Oldest first, like the desktop export.
  const performance = wants("performance") ? await kpiPayload(env, user, new URL(`https://export.local/?from=${period.from}&to=${period.to}`)) : null;
  const transcriptions = wants("transcriptions", "analysis_pack") ? await transcriptionRows(env, logs) : [];
  const analysisPack = wants("analysis_pack") ? analysisPackRows(logs, transcriptions) : [];
  const name = `voicecake_${type}_${period.label}_${stamp()}`;

  if (format === "json") {
    const payload: Row = { exportedAt: new Date().toISOString(), range: period.label, filters: { from: period.from, to: period.to } };
    if (wants("logs")) payload.logs = logs;
    if (performance) payload.performance = performance;
    if (wants("transcriptions")) payload.transcriptions = transcriptions;
    if (wants("analysis_pack")) payload.analysisPack = analysisPack;
    return download(JSON.stringify(payload, null, 2), `${name}.json`, "application/json; charset=utf-8");
  }
  if (format === "csv") {
    const table = type === "logs" ? sheet("", logs, EXPORT_LOG_FIELDS)
      : type === "performance" && performance ? sheet("", performanceRows(performance, period))
        : type === "transcriptions" ? sheet("", transcriptions)
          : sheet("", analysisPack, ANALYSIS_PACK_FIELDS);
    return csvDownload(`${name}.csv`, table.headers, table.rows);
  }
  const sheets: XlsxSheet[] = [];
  if (wants("logs")) sheets.push(sheet("Logs", logs, EXPORT_LOG_FIELDS));
  if (performance) {
    sheets.push(
      sheet("Performance Summary", Object.entries(performance.summary).map(([metric, value]) => ({ metric, value }))),
      sheet("Performance Trend", performance.trend),
      sheet("Campaigns", performance.breakdowns.campaigns),
      sheet("Sheets", performance.breakdowns.sheets),
      sheet("Categories", performance.breakdowns.categories),
      sheet("Outcomes", performance.breakdowns.outcomes),
    );
  }
  if (wants("transcriptions")) sheets.push(sheet("Transcriptions", transcriptions));
  if (wants("analysis_pack")) sheets.push(sheet("Call Analysis Pack", analysisPack, ANALYSIS_PACK_FIELDS));
  return xlsxResponse(`${name}.xlsx`, sheets);
}

const STATUS_HEADERS = ["VC Last Outcome", "VC Attempts", "VC Last Called At", "VC Callback At", "VC Callback Timezone", "VC Meeting At", "VC Notes"];

type LeadList = { name: string; columns: string[]; rows: { fields: Map<string, XlsxCell>; status: XlsxCell[] }[] };

/** Imported lead lists with their original columns (from each row's raw fields) and the latest call status. */
async function leadLists(env: Env, sheetName = ""): Promise<LeadList[]> {
  const result = await env.DB.prepare(
    `SELECT l.sheet_name, l.raw_json, ls.attempts, ls.last_outcome, ls.last_called_at, ls.callback_at, ls.callback_timezone,
            ls.meeting_at, ls.notes AS status_notes
     FROM leads l LEFT JOIN lead_status ls ON ls.lead_id = l.lead_id
     ${sheetName ? "WHERE l.sheet_name = ?" : ""} ORDER BY l.sheet_name, l.row_number`,
  ).bind(...(sheetName ? [sheetName] : [])).all<WorkflowRow>();
  const lists: LeadList[] = [];
  for (const row of result.results || []) {
    const name = text(row.sheet_name);
    if (lists[lists.length - 1]?.name !== name) lists.push({ name, columns: [], rows: [] });
    const list = lists[lists.length - 1];
    const fields = new Map((jsonArray(row.raw_json) as { label?: unknown; value?: unknown }[])
      .map((field) => [text(field?.label), field?.value as XlsxCell]));
    for (const label of fields.keys()) if (label && !list.columns.includes(label)) list.columns.push(label);
    const outcome = text(row.last_outcome);
    list.rows.push({ fields, status: [
      OUTCOME_LABELS[outcome] || outcome, row.attempts === null || row.attempts === undefined ? "" : count(row.attempts),
      text(row.last_called_at), text(row.callback_at), text(row.callback_timezone), text(row.meeting_at), text(row.status_notes),
    ] });
  }
  return lists;
}

/** GET /api/export/updated.xlsx: each imported lead list as its own worksheet (desktop export_updated_xlsx). */
export async function leadListsWorkbook(env: Env): Promise<Response> {
  const sheets = (await leadLists(env)).map((list): XlsxSheet => ({
    name: list.name,
    headers: [...list.columns, ...STATUS_HEADERS],
    rows: list.rows.map((row) => [...list.columns.map((label) => row.fields.get(label) ?? ""), ...row.status]),
  }));
  return xlsxResponse(`voicecake_leads_updated_${stamp()}.xlsx`, sheets.length ? sheets : [{ name: "Leads", headers: ["No leads found"], rows: [] }]);
}

/**
 * GET /api/export/leads.csv[?sheet=…]: the selected lead list (or all lists) with its original columns,
 * a "VC Sheet" column and the latest call status (desktop export_leads_csv). Columns from all exported
 * lists are combined so every row lines up under the right header.
 */
export async function leadListsCsv(env: Env, url: URL): Promise<Response> {
  const sheetName = text(url.searchParams.get("sheet"), 31);
  const lists = await leadLists(env, sheetName);
  if (sheetName && !lists.length) return jsonResponse({ error: `Sheet was not found: ${sheetName}`, code: "not_found" }, 404);
  const filename = `voicecake_${safeName(sheetName || "all_leads", "leads")}_updated_${stamp()}.csv`;
  if (!lists.length) return csvDownload(filename, ["No leads found"], []);
  const columns: string[] = [];
  for (const list of lists) for (const label of list.columns) if (!columns.includes(label)) columns.push(label);
  const rows = lists.flatMap((list) => list.rows.map((row) => [list.name, ...columns.map((label) => row.fields.get(label) ?? ""), ...row.status]));
  return csvDownload(filename, ["VC Sheet", ...columns, ...STATUS_HEADERS], rows);
}
